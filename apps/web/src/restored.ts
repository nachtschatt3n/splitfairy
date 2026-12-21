import type {Command} from '../../../packages/domain/src/model.js';

/**
 * The server starts every ID at version 1. An item that is added again after it was removed therefore gets a
 * new ID: under the old one, a stale change made against the first version 1 would match and win unseen.
 * The new ID keeps the old one in front, so such a change is still recognized as being about this item,
 * on every device, and is compared with it instead of adding it a second time.
 */
const MARK=/~[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const origin=(id:string)=>id.replace(MARK,'');
export function restoredId(id:string,fresh:string){
 const next=`${origin(id)}~${fresh}`;
 // The server takes IDs of up to 100 characters. A longer one is still new, only not recognized.
 return next.length<=100?next:fresh;
}
export const sameOrigin=(a:string,b:string)=>origin(a)===origin(b);

/** Where commands name another item, by the field and, inside a list of people, the list. */
const LINKS:Partial<Record<Command['entity'],string[]>>={
 family:['familyId','buyerId','boughtBy'],person:['personId','people','participants.id','guests.id','weights.id'],event:['eventId'],transport:['transportId','route'],
};
/** The same command, pointing at an item's new ID wherever it named the old one. */
export function relink(command:Command,entity:Command['entity'],from:string,to:string):Command{
 const fields=[...LINKS[entity]??[],...(entity==='family'&&command.entity==='payment'?['from','to']:[])];
 const walk=(node:unknown,path:string):unknown=>
  typeof node==='string'?node===from&&fields.includes(path)?to:node
  :Array.isArray(node)?node.map(item=>walk(item,path))
  :node&&typeof node==='object'?Object.fromEntries(Object.entries(node).map(([key,item])=>[key,walk(item,key==='id'?`${path}.id`:key)]))
  :node;
 return {...command,value:walk(command.value,'')};
}
