/** The IDs of files whose upload has not been confirmed as a whole. */
const unconfirmed=new Map<string,string>();
/**
 * One upload ID per file and place, kept until every file of a choice has arrived. If an answer is lost, choosing the
 * files again does not add those a second time that did arrive. Files are told apart by content: a phone may name the
 * same photo differently each time.
 */
export async function uploadIds(place:string,files:File[]){
 const keys:string[]=[];
 for(const file of files){
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()));
  const key=[place,file.type,Array.from(digest,byte=>byte.toString(16).padStart(2,'0')).join('')].join(' ');
  // The same file twice in one choice is two files.
  keys.push(`${key} ${keys.filter(k=>k.startsWith(key)).length}`);
 }
 const ids=keys.map(key=>{const id=unconfirmed.get(key)??crypto.randomUUID();unconfirmed.set(key,id);return id;});
 return {ids,arrived:()=>{for(const key of keys)unconfirmed.delete(key);}};
}
