import {it,expect} from 'vitest';
import {DatabaseSync} from 'node:sqlite';
import {mkdtemp, mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../apps/server/src/store.js';
import {claimReceipt,processReceipt} from '../apps/server/src/receipt.js';
it('keeps extracted items in review and never posts an expense',async()=>{
 const store=new Store(new DatabaseSync(':memory:'));
 const user={id:'u',email:'a@example.com',name:'A',admin:true};store.addUser(user);
 const trip=store.createTrip(user,'Italy','2026-10-01','2026-10-03');trip.receipts.push({id:'r',status:'queued',items:[],total:null,merchant:'',date:'',error:null,version:1,authorId:'u'});
 store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(trip),trip.id);
 const dir=await mkdtemp(join(tmpdir(),'splitfairy-receipt-'));await mkdir(join(dir,'receipts',trip.id),{recursive:true});await writeFile(join(dir,'receipts',trip.id,'r.jpg'),Buffer.from([1,2,3]));
 const job=claimReceipt(store)!;
 await processReceipt(store,dir,'http://ollama.local:11434','gemma4:26b-mlx',job,async(_url,init)=>{
  const payload=JSON.parse(String(init?.body));expect(payload.messages[0].images).toHaveLength(1);expect(payload.model).toBe('gemma4:26b-mlx');
  expect(payload.messages[0].content).toContain('Copy the printed numeric purchase date exactly');
  return new Response(JSON.stringify({message:{content:JSON.stringify({merchant:'Shop',date:'01/10/26',total:10.5,items:[{label:'Eggs',amount:10.5}]})}}),{status:200});
 });
 const result=store.getTrip(user,trip.id);
 expect(result.receipts[0]).toMatchObject({status:'review',merchant:'Shop',date:'2026-10-01',total:1050,items:[{label:'Eggs',amount:1050}]});
 expect(result.expenses).toHaveLength(0);
});
it('normalizes printed receipt dates to ISO and drops impossible ones',async()=>{
 const {normalizeReceiptDate}=await import('../apps/server/src/receipt.js');
 expect(normalizeReceiptDate('10/02/2026','USD')).toBe('2026-10-02');
 expect(normalizeReceiptDate('12/31/26','USD')).toBe('2026-12-31');
 expect(normalizeReceiptDate('02.10.2026')).toBe('2026-10-02');
 expect(normalizeReceiptDate('2/10/26 18:42')).toBe('2026-10-02');
 expect(normalizeReceiptDate('2026-10-02')).toBe('2026-10-02');
 expect(normalizeReceiptDate('2026/10/02 22:51')).toBe('2026-10-02');
 expect(normalizeReceiptDate('2026.10.02','USD')).toBe('2026-10-02');
 expect(normalizeReceiptDate('2026-10-023')).toBe('');
 expect(normalizeReceiptDate('31.02.2026')).toBe('');
 expect(normalizeReceiptDate('')).toBe('');
});
it('asks once more when the items do not add up, and keeps the reading that does',async()=>{
 const sharp=(await import('sharp')).default;
 const store=new Store(new DatabaseSync(':memory:'));
 const user={id:'u',email:'a@example.com',name:'A',admin:true};store.addUser(user);
 const trip=store.createTrip(user,'Munich','2026-10-01','2026-10-03');trip.receipts.push({id:'r',status:'queued',items:[],total:null,merchant:'',date:'',error:null,version:1,authorId:'u'});
 store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(trip),trip.id);
 const dir=await mkdtemp(join(tmpdir(),'splitfairy-receipt-'));await mkdir(join(dir,'receipts',trip.id),{recursive:true});
 await writeFile(join(dir,'receipts',trip.id,'r.jpg'),await sharp({create:{width:300,height:400,channels:3,background:'#fff'}}).jpeg().toBuffer());
 const readings=[{merchant:'REWE',date:'2026-10-03',total:1.37,items:[{label:'Weissbier',amount:1.29},{label:'Pfand',amount:-0.08}]},{merchant:'REWE',date:'2026-10-03',total:1.37,items:[{label:'Weissbier',amount:1.29},{label:'Pfand',amount:0.08}]}];
 const asked:any[]=[];
 await processReceipt(store,dir,'http://ollama.local:11434','gemma4:26b-mlx',claimReceipt(store)!,async(_url,init)=>{const body=JSON.parse(String(init!.body));asked.push(body);return new Response(JSON.stringify({message:{content:JSON.stringify(readings[asked.length-1])}}));});
 expect(asked).toHaveLength(2);
 expect(asked[1].messages[2].content).toContain('add up to 1.21 but the total is 1.37');
 expect(store.getTrip(user,trip.id).receipts[0].items).toEqual([{label:'Weissbier',amount:129},{label:'Pfand',amount:8}]);
});
it('reads a receipt in several photos as one, top to bottom',async()=>{
 const store=new Store(new DatabaseSync(':memory:'));
 const user={id:'u',email:'a@example.com',name:'A',admin:true};store.addUser(user);
 const trip=store.createTrip(user,'Italy','2026-10-01','2026-10-03');trip.receipts.push({id:'r',status:'queued',items:[],total:null,merchant:'',date:'',error:null,version:1,authorId:'u',pages:3});
 store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(trip),trip.id);
 const dir=await mkdtemp(join(tmpdir(),'splitfairy-receipt-'));await mkdir(join(dir,'receipts',trip.id),{recursive:true});
 for(const name of ['r.jpg','r.p2.jpg','r.p3.jpg'])await writeFile(join(dir,'receipts',trip.id,name),Buffer.from([1,2,3]));
 await processReceipt(store,dir,'http://ollama.local:11434','gemma4:26b-mlx',claimReceipt(store)!,async(_url,init)=>{
  const payload=JSON.parse(String(init?.body));expect(payload.messages[0].images).toHaveLength(3);expect(payload.messages[0].content).toMatch(/3 parts/);
  expect(payload.messages[0].content).toContain('Copy the printed numeric purchase date exactly');
  return new Response(JSON.stringify({message:{content:JSON.stringify({merchant:'Shop',date:'01/10/26',total:3,items:[{label:'A',amount:1},{label:'B',amount:2}]})}}),{status:200});
 });
 expect(store.getTrip(user,trip.id).receipts[0]).toMatchObject({status:'review',total:300});
});
