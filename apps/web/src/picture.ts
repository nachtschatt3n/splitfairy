import {REPORT_LIMITS} from '../../../packages/domain/src/reports.js';
import {fixedErrors} from './i18n/errors.js';
import {fixedTexts} from './i18n/messages.js';
import {getLanguage} from './language.js';

/*
 * The picture of a report (docs/architecture/decisions/018-feedback-and-monitoring.md), made from the page itself: a masked
 * copy in an SVG image, drawn on a canvas. Nothing private may be in the COPY, so everything is left out unless it is
 * allowed here: a new text, attribute, class or style is hidden until somebody adds it.
 */
const HTML='http://www.w3.org/1999/xhtml',SVG='http://www.w3.org/2000/svg';
/** Nobody may tell from a picture that somebody links to Wise (decision 014). The form is inside its card. */
const WISE='.wise-card,.wise-sheet,.wise-mark',REMOVED=`script,style,link,noscript,template,${WISE}`;
/** Photos, and shapes that show data: shares of the spending, packing progress, an airline's colours. */
const BOXES='img,picture,video,canvas,iframe,object,embed,.spend-bar,.progress,.airline-badge';
/** Classes that tell the sign of an amount. */
const TELLING=new Set(['positive','negative','refund']);
const ATTRIBUTES=new Set(['type','checked','disabled','open','hidden','rows','colspan','rowspan','scope','aria-pressed','data-trip-theme']);
const SHAPES=new Set(['viewBox','width','height','d','points','x','y','x1','y1','x2','y2','cx','cy','r','rx','ry','fill','stroke','stroke-width','stroke-linecap','stroke-linejoin','transform']);
/** Of the written styles only places in a grid stay. */
const LAYOUT=['grid-template-columns','grid-column-start','grid-column-end','grid-row-start','grid-row-end'];
const GREY='#9a9f9c',STEP=48;
/** Beyond this distance below the window nothing is copied; bars can make a page a little shorter. */
const SPARE=400;

/** The class names of the style file: any other could carry data. */
function styledClasses(){
 const names=new Set<string>();
 const read=(rules:CSSRuleList)=>{for(const rule of rules){
  for(const [,name] of ((rule as CSSStyleRule).selectorText??'').matchAll(/\.([\w-]+)/g))names.add(name);
  if('cssRules' in rule)read((rule as CSSGroupingRule).cssRules);
 }};
 for(const sheet of document.styleSheets)try{read(sheet.cssRules);}catch{/* not ours */}
 return names;
}
const set=(element:Element,styles:Record<string,string>)=>{for(const [name,value] of Object.entries(styles))(element as HTMLElement).style.setProperty(name,value);};
const px=(n:number)=>`${Math.round(n*10)/10}px`;
/** How wide a text was, only roughly. */
const wide=(n:number)=>px(Math.max(1,Math.ceil(n/STEP))*STEP);

/**
 * Reads the page as if nothing about Wise were on it: how far a page is scrolled, and how high a form is, would tell of a link
 * that was only left out of the copy. It is all put back before the browser paints.
 */
function withoutWise<T>(read:()=>T):T{
 const hidden=[...document.querySelectorAll<HTMLElement>(WISE)],focused=document.activeElement;
 const styles=hidden.map(element=>element.getAttribute('style')),scrolled=new Map<Element,[number,number]>();
 for(const element of hidden)for(let at:Element|null=element;at;at=at.parentElement)if(at.scrollTop||at.scrollLeft)scrolled.set(at,[at.scrollTop,at.scrollLeft]);
 // The card holds its own form. While that is open, the card only stops taking room, so that the form keeps its focus.
 for(const element of hidden)if(element.querySelector('[role="dialog"]'))element.style.setProperty('position','fixed','important');else element.style.setProperty('display','none','important');
 try{return read();}
 finally{
  hidden.forEach((element,i)=>{const style=styles[i];element.setAttribute('style',style??'');if(style===null)element.removeAttribute('style');});
  for(const [element,[top,left]] of scrolled)element.scrollTo({top,left,behavior:'instant'});
  if(document.activeElement!==focused&&focused instanceof HTMLElement)focused.focus({preventScroll:true});
 }
}

/**
 * The page as a report may show it: the visible part, in an SVG that still needs its styles (see `takePicture`). Reads the
 * page at once, before a form can open above it. Exported for the tests.
 */
export const maskedCopy=():SVGSVGElement=>withoutWise(readPage);
function readPage():SVGSVGElement{
 const root=document.documentElement,width=root.clientWidth,height=window.innerHeight,classes=styledClasses(),language=getLanguage();
 const fixed=new Set([...fixedTexts(language),...fixedErrors(language)].filter(text=>!/\bwise\b/i.test(text)));
 /** The name of a trip is marked where it is written: "Coast" is a name for one trip and a label elsewhere. */
 const shown=(node:Text)=>{if(node.parentElement?.closest('[data-private]'))return false;const text=node.data.replace(/\s+/g,' ').trim();
  return fixed.has(text)||/^[·–,.:()/]?$/.test(text)||['split','fairy'].includes(text)&&!!node.parentElement?.closest('.brand');};
 const bars=(node:Text)=>{
  const range=document.createRange(),mask=document.createElementNS(HTML,'x-mask');range.selectNodeContents(node);
  for(const line of range.getClientRects()){const bar=document.createElementNS(HTML,'x-bar');set(bar,{width:wide(line.width),height:px(line.height*.6)});mask.append(bar);}
  return mask;
 };
 /** Everything of an element but what is in it. */
 const shell=(from:Element,to:Element)=>{
  const names=[...from.classList].filter(name=>classes.has(name)&&!TELLING.has(name)),allowed=from.namespaceURI===SVG?SHAPES:ATTRIBUTES;
  if(names.length)to.setAttribute('class',names.join(' '));
  for(const {name,value} of from.attributes)if(allowed.has(name))to.setAttribute(name,value);
  const written=(from as HTMLElement).style;
  if(written?.length){
   for(const name of LAYOUT){const value=written.getPropertyValue(name);if(value)set(to,{[name]:value});}
   if(/^var\(--[\w-]+\)$/.test(written.background))set(to,{background:written.background});
   if(written.backgroundImage.includes('url('))set(to,{background:GREY});
  }
  return to;
 };
 /** `top` is where the visible part begins: the window, or a box that scrolls. */
 const copy=(node:Node,top:number):Node|null=>{
  if(node instanceof Text)return shown(node)?document.createTextNode(node.data):bars(node);
  if(!(node instanceof Element)||node.matches(REMOVED))return null;
  const styles=getComputedStyle(node),box=node.getBoundingClientRect(),inShape=node.namespaceURI===SVG;
  const to=shell(node,document.createElementNS(node.namespaceURI,node.localName));
  // Kept without content, because the style file counts children.
  if(styles.display==='none'){set(to,{display:'none'});return to;}
  if(node.matches(BOXES)){
   const plain=shell(node,document.createElementNS(HTML,node instanceof HTMLImageElement||!(node instanceof HTMLElement)?'div':node.localName));
   set(plain,{background:GREY,opacity:styles.opacity});
   if(!node.matches('.spend-bar,.progress'))set(plain,{display:styles.display==='inline'?'inline-block':styles.display,width:px(box.width),height:px(box.height),flex:'none'});
   if(styles.position==='absolute')set(plain,{position:'absolute',left:styles.left,top:styles.top});
   return plain;
  }
  if(node instanceof HTMLInputElement){to.toggleAttribute('checked',node.checked);if(node.checked)to.setAttribute('checked','checked');return to;}
  if(node instanceof HTMLTextAreaElement)return to;
  if(node instanceof HTMLSelectElement){set(to,{width:wide(box.width),'max-width':'100%'});return to;}
  if(!inShape&&/^(block|flex|grid|list-item)$/.test(styles.display)&&(box.bottom<top||box.top>height+SPARE)&&!node.querySelector('[role="dialog"]')){
   set(to,{width:px(box.width),height:px(box.height),'min-height':'0','max-height':'none',overflow:'hidden',flex:'none'});return to;
  }
  const scrolls=node!==document.body&&(node.scrollTop>0||node.scrollLeft>0);
  for(const child of node.childNodes){const made=copy(child,scrolls?Math.max(top,box.top):top);if(made)to.append(made);}
  // An image cannot scroll, so what is in the box moves instead.
  if(scrolls){const first=[...node.children].find(child=>!child.matches(REMOVED)),moved=to.firstElementChild;
   if(first&&moved){const own=getComputedStyle(first);set(moved,{...(node.scrollTop?{'margin-top':px(parseFloat(own.marginTop)-node.scrollTop)}:{}),...(node.scrollLeft?{'margin-left':px(parseFloat(own.marginLeft)-node.scrollLeft)}:{})});}}
  if(styles.position==='fixed')set(to,{position:'fixed',left:px(box.left),top:px(box.top),width:px(box.width),height:px(box.height),right:'auto',bottom:'auto',transform:'none',margin:'0'});
  else if(styles.position==='sticky'){
   // Where it is now, measured from where it would be without scrolling.
   const written=node.getAttribute('style');node.setAttribute('style',`${written??''};position:relative!important;top:0!important`);
   const natural=node.getBoundingClientRect().top;
   if(written===null)node.removeAttribute('style');else node.setAttribute('style',written);
   set(to,{position:'relative',top:px(box.top-natural)});
  }
  return to;
 };
 const svg=document.createElementNS(SVG,'svg'),frame=document.createElementNS(SVG,'foreignObject'),wrap=document.createElementNS(HTML,'div');
 const theme=root.getAttribute('data-trip-theme');if(theme)svg.setAttribute('data-trip-theme',theme);
 for(const [name,value] of [['width',width],['height',height]] as const){svg.setAttribute(name,String(value));frame.setAttribute(name,String(value));}
 set(wrap,{position:'relative',width:px(width),height:px(height),overflow:'hidden',background:getComputedStyle(root).backgroundColor});
 const page=copy(document.body,0) as HTMLElement;set(page,{margin:`${px(-window.scrollY)} 0 0`});
 wrap.append(page);frame.append(wrap);svg.append(frame);
 return svg;
}

const dataAddress=(blob:Blob)=>new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(reader.error);reader.readAsDataURL(blob);});
/** Firefox measures `vh` in an image differently, so shares of the window become pixels. */
const inPixels=(css:string)=>css.replace(/(\d*\.?\d+)[dsl]?v([hw])\b/g,(_,share,side)=>px(Number(share)*(side==='h'?window.innerHeight:window.innerWidth)/100));
/** An image loads nothing from outside, so the styles and the fonts in use are written into it. */
export async function styles(){
 const sheets=await Promise.all([...document.querySelectorAll<HTMLLinkElement|HTMLStyleElement>('link[rel=stylesheet],style')].map(async from=>
  from instanceof HTMLStyleElement?{css:from.textContent??'',base:location.href}:{css:await(await fetch(from.href)).text(),base:from.href}));
 const loaded=[...document.fonts],FACE=/@font-face\s*\{[^}]*\}/g,count=sheets.reduce((n,{css})=>n+(css.match(FACE)?.length??0),0);let at=0;
 const parts=await Promise.all(sheets.map(async({css,base})=>{
  const faces=await Promise.all((css.match(FACE)??[]).map(async face=>{
   // The browser lists the fonts in the order of the style file.
   const font=count===loaded.length?loaded[at++]:null,file=/url\(["']?([^"')]+\.woff2)["']?\)/.exec(face)?.[1];
   if(!file||font&&font.status!=='loaded')return '';
   try{
    const data=await dataAddress(await(await fetch(new URL(file,base))).blob());
    return face.replace(/src:[^;}]*;?/,()=>`src:url(${data}) format("woff2");`).replace(/font-display:[^;}]*/,'font-display:block');
   }catch{return '';/* another font is better than no picture */}
  }));
  return inPixels(css).replace(FACE,()=>faces.shift()??'');
 }));
 // Only some engines pass the theme of the page on to an image.
 const dark=matchMedia('(prefers-color-scheme:dark)').matches;
 return `${parts.join('\n').replace(/(@media\s*)\(\s*prefers-color-scheme:\s*dark\s*\)/g,`$1${dark?'':'not '}all`)}
svg{color-scheme:${dark?'dark':'light'}}*{animation:none!important;transition:none!important;scrollbar-width:none}
:where(*){min-width:0}x-bar{display:inline-block;max-width:100%;border-radius:3px;background:currentColor;opacity:.35;vertical-align:middle}`;
}
async function draw(svg:SVGSVGElement):Promise<Blob|null>{
 const style=document.createElementNS(SVG,'style');style.textContent=await styles();svg.prepend(style);
 const width=Number(svg.getAttribute('width')),height=Number(svg.getAttribute('height')),image=new Image();
 // Not a blob: address, with which Chromium and WebKit do not give the drawing out again.
 image.src=`data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
 await image.decode();
 const scale=Math.min(REPORT_LIMITS.pictureSide/Math.max(width,height),window.devicePixelRatio||1),canvas=document.createElement('canvas');
 canvas.width=Math.round(width*scale);canvas.height=Math.round(height*scale);
 canvas.getContext('2d')!.drawImage(image,0,0,canvas.width,canvas.height);
 const jpeg=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',.8));
 return jpeg?.type==='image/jpeg'&&jpeg.size<=REPORT_LIMITS.pictureBytes?jpeg:null;
}
/**
 * The picture for a report as a JPEG, or null when this browser cannot make it. How long to wait is decided in trace.ts. Call it before the form opens: the
 * page is read in the call itself, and only the drawing takes time. Not for the crash screen or the account page.
 */
export async function takePicture():Promise<Blob|null>{
 try{return await draw(maskedCopy());}catch{return null;}
}
