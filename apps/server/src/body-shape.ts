import {CodedError} from '../../../packages/domain/src/errors.js';

const OBJECT=0x7b,ARRAY=0x5b,QUOTE=0x22,BACKSLASH=0x5c;
/** Nothing the app sends is nested deeper than 10. */
const DEPTH=32;
/** Refuses JSON with more parts than its route can need, without parsing it. A few bytes of text can become an
 *  object many times their size, so the length of a body says little about the memory it takes.
 *  Counted are brackets, commas and colons outside strings: at least one for each object, list, key and value. */
export function checkShape(body:Buffer,limit:number){
 let parts=0,depth=0;
 for(let at=0;at<body.length;at++){
  const byte=body[at];
  if(byte===QUOTE){
   // To the end of the string: the next quote behind an even number of backslashes.
   for(let escaped=true;escaped;){
    at=body.indexOf(QUOTE,at+1);if(at<0)return;
    let before=at;while(body[before-1]===BACKSLASH)before--;
    escaped=(at-before)%2===1;
   }
  }else if(byte===OBJECT||byte===ARRAY||byte===0x2c||byte===0x3a){
   parts++;if(byte>0x3a)depth++;
   if(parts>limit||depth>DEPTH)throw Object.assign(new CodedError('TOO_MANY_PARTS'),{statusCode:413});
  }else if(byte===0x7d||byte===0x5d)depth--;
 }
}
