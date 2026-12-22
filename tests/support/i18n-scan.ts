import {parseSync} from 'vite';

type Node={type:string;start:number;[key:string]:any};
/** Attributes and props whose value people see or hear. */
const VISIBLE=/^(aria-(label|description|valuetext|roledescription|placeholder)|title|placeholder|alt|label|heading|body|eyebrow|legend|deleteLabel|name)$/;
/** Attributes that never hold text, whatever they look like. */
const TECHNICAL=/^(className|style|id|key|type|kind|role|href|src|rel|target|autoComplete|autoCapitalize|inputMode|accept|capture|viewBox|d|fill|lang|htmlFor|data-.*|aria-(hidden|live|modal|labelledby|describedby|controls|pressed|current))$/;
/** The name, and codes that are the same in every language. */
const BRAND=/\b(Splitfairy|EUR|USD)\b|^(split|fairy)$/g;
const letters=(text:string)=>/\p{L}{2,}/u.test(text.replace(BRAND,''));
/** Wherever it stands, this reads like something for people: a capitalised word, or several words. */
const prose=(text:string)=>{if(text.startsWith('('))return false;const rest=text.replace(BRAND,'');return /^\s*\p{Lu}\p{Ll}+/u.test(rest)&&!/^\S+-\S+$/.test(rest)||/\p{L}{2,}[,.:!?]? \p{L}{2,}/u.test(rest);};
const TYPES=/^(TS(Type|Interface|Literal|Union|Array|Function|Tuple|Indexed|Mapped|Conditional|Intersection|Import)|Import|ExportAll)/;
const TYPE_KEYS=new Set(['typeAnnotation','typeArguments','typeParameters','returnType','superTypeArguments']);
const FORMATS=/^(toLocaleString|toLocaleDateString|toLocaleTimeString|toFixed)$/;

/** Text and formats in a source file that would stay English, as "line: what". `// i18n-ignore: why` excuses its line. */
export function untranslated(file:string,source:string):string[]{
 const {program,errors}=parseSync(file,source) as unknown as {program:Node;errors:unknown[]};
 if(errors.length)throw new Error(`${file} does not parse`);
 const lines=source.split('\n'),found=new Set<string>(),catalogues=new Set<string>();
 const lineOf=(at:number)=>source.slice(0,at).split('\n').length;
 const report=(node:Node,what:string)=>{const line=lineOf(node.start);if(!/i18n-ignore: \S/.test(lines[line-1]))found.add(`${line}: ${what.replace(/\s+/g,' ').trim().slice(0,90)}`);};
 for(const node of program.body as Node[])if(node.type==='ImportDeclaration'&&/\/i18n\/(?!errors|messages)/.test(node.source.value))for(const s of node.specifiers)if(s.imported?.name==='t')catalogues.add(s.local.name);
 const fromCatalogue=(node:Node):boolean=>node?.type==='Identifier'?catalogues.has(node.name):node?.type==='MemberExpression'?fromCatalogue(node.object):node?.type==='CallExpression'?fromCatalogue(node.callee):false;
 /** `shown`: the value ends up on screen, so any word counts. `inside`: within a function, so read anew each time. */
 const visit=(node:Node|null|undefined,shown:boolean,inside:boolean):void=>{
  if(!node||typeof node.type!=='string'||TYPES.test(node.type))return;
  const text=(value:string,at=node)=>{if(shown?letters(value):prose(value))report(at,`text "${value}"`);};
  switch(node.type){
   case 'JSXText':if(letters(node.value))report({...node,start:node.start+node.value.search(/\S/)},`text "${node.value}"`);return;
   case 'Literal':if(typeof node.value==='string')text(node.value);return;
   case 'TemplateLiteral':{const words=node.quasis.map((q:Node)=>q.value.cooked??'');if(words.some(shown?letters:prose)||!shown&&prose(words.join(' x ')))report(node,`text \`${words.join('…')}\``);
    for(const e of node.expressions)visit(e,shown,inside);return;}
   case 'JSXElement':if(['style','script'].includes(node.openingElement.name.name))return;break;
   case 'JSXAttribute':{
    const name=node.name.type==='JSXNamespacedName'?`${node.name.namespace.name}:${node.name.name.name}`:node.name.name;
    if(TECHNICAL.test(name))return;
    if(name==='name'&&node.value?.type==='Literal'&&/^[a-z-]+$/.test(node.value.value))return;
    visit(node.value?.type==='JSXExpressionContainer'?node.value.expression:node.value,VISIBLE.test(name)&&name!=='name',inside);return;}
   case 'JSXExpressionContainer':visit(node.expression,true,inside);return;
   case 'ConditionalExpression':visit(node.test,false,inside);visit(node.consequent,shown,inside);visit(node.alternate,shown,inside);return;
   case 'LogicalExpression':visit(node.left,node.operator==='&&'?false:shown,inside);visit(node.right,shown,inside);return;
   case 'BinaryExpression':if(/^[!=]==?$/.test(node.operator)||node.operator==='in'){for(const side of [node.left,node.right])if(side.type!=='Literal')visit(side,false,inside);return;}
    visit(node.left,shown,inside);visit(node.right,shown,inside);return;
   case 'SwitchCase':for(const s of node.consequent)visit(s,false,inside);return;
   case 'Property':if(node.computed)visit(node.key,false,inside);visit(node.value,false,inside);return;
   case 'MemberExpression':
    if(!inside&&fromCatalogue(node))report(node,'catalogue read at the top of the file: it would keep the language of the start');
    if(node.object.type==='Identifier'&&node.object.name==='Intl'&&!node.computed)report(node,`Intl.${node.property.name}: use format.ts`);
    if(!node.computed&&node.property.name==='message'&&/^(e|err|error|reason)$/.test(node.object.name??''))report(node,'an error\'s own text: use errorText');
    visit(node.object,false,inside);if(node.computed)visit(node.property,false,inside);return;
   case 'CallExpression':{
    const callee=node.callee,method=callee.type==='MemberExpression'&&!callee.computed?callee.property.name:'';
    if(FORMATS.test(method))report(node,`${method}: use format.ts`);
    if(/^to(Lower|Upper)Case$/.test(method)&&fromCatalogue(callee.object))report(node,`${method} on a translated text: German nouns keep their capital`);
    if(callee.type==='MemberExpression'&&callee.object.name==='console')return;
    visit(callee,false,inside);for(const a of node.arguments)visit(a,false,inside);return;}
   case 'VariableDeclarator':
    if(!inside&&node.init&&fromCatalogue(node.init))report(node,'catalogue read at the top of the file: it would keep the language of the start');break;
  }
  const deeper=inside||/Function/.test(node.type);
  for(const [key,value] of Object.entries(node)){
   if(TYPE_KEYS.has(key))continue;
   for(const child of Array.isArray(value)?value:[value])if(child&&typeof child==='object')visit(child,false,deeper);
  }
 };
 visit(program,false,false);
 return [...found].sort((a,b)=>parseInt(a)-parseInt(b));
}
