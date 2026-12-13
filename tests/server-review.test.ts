import {spawnSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {afterEach,beforeEach,it,expect} from 'vitest';
import {createHash,randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtempSync,linkSync,rmSync,readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import sharp from 'sharp';
import {createApp} from '../apps/server/src/app.js';
import {Store,InputError,ConflictError} from '../apps/server/src/store.js';
import {claimReceipt,processReceipt,receiptPage,resetInterruptedReceipts} from '../apps/server/src/receipt.js';
const owner={id:'owner',admin:true,name:'Owner',email:'owner@example.invalid'};
const guest={id:'guest',admin:false,name:'Guest',email:'guest@example.invalid'};
const cookie='splitfairy_session=synthetic';
let dataDir:string,store:Store,id:string;
const get=()=>store.getTrip(owner,id);
const config=()=>({store,dataDir,adminEmail:owner.email,secret:'synthetic test configuration for link generation',startWorker:false,sendMail:async()=>{}});
beforeEach(()=>{
 dataDir=mkdtempSync(join(tmpdir(),'sf-server-'));
 store=new Store(new DatabaseSync(':memory:'));store.addUser(owner);store.addUser(guest);
 store.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(createHash('sha256').update('synthetic').digest('hex'),owner.id,Date.now()+60_000);
 id=store.createTrip(owner,'Trip','2026-03-01','2026-03-03').id;
});
afterEach(()=>{store.db.close();rmSync(dataDir,{recursive:true});});
it('A13 pins invitations and sign-in links to one HTTPS origin',async()=>{
 const publicUrl='https://trips.example.invalid';
 const mail:string[]=[];
 const app=await createApp({...config(),secureCookies:true,publicUrl,sendMail:async(_,__,text)=>{mail.push(text);}});
 const headers={cookie,host:'other.invalid','x-forwarded-host':'other.invalid','x-forwarded-proto':'http'};
 const issue=await app.inject({method:'POST',url:'/api/v1/admin/magic-links',headers,payload:{email:owner.email}});
 expect(issue.json().url).toMatch(/^https:\/\/trips\.example\.invalid\/login#/);
 await app.inject({method:'POST',url:'/api/v1/trips/'+id+'/invites',headers,payload:{email:guest.email}});
 expect(mail[0]).toContain(publicUrl);expect(mail[0]).not.toContain('other.invalid');
 await app.close();
 for(const url of ['http://a.invalid','https://a.invalid/path','https://a.invalid?x','https://a.invalid#link','https://u@a.invalid']){
  await expect(createApp({...config(),secureCookies:true,publicUrl:url})).rejects.toThrow(/PUBLIC_URL/);
 }
});
it('A15 ignores forwarded clients from an untrusted peer',async()=>{
 const app=await createApp(config());
 for(let i=1;i<=6;i++){
  const result=await app.inject({method:'POST',url:'/api/v1/auth/request',headers:{'cf-connecting-ip':'192.0.2.'+i,'x-forwarded-for':'192.0.2.'+i},payload:{email:owner.email}});
  expect(result.statusCode).toBe(i===6?429:200);
 }
 await app.close();
});
it('A14 invalidates affected credentials and preserves trip roles',async()=>{
 const tokens=[owner,guest].map(u=>store.createAccessToken(u,'test').token);
 store.db.prepare('INSERT INTO magic_links VALUES(?,?,?,?)').run('another@example.invalid','hash',Date.now()+60_000,owner.id);
 const app=await createApp({...config(),adminEmail:guest.email});
 expect((await app.inject({url:'/api/v1/me',headers:{cookie}})).json()).toBeNull();
 for(const token of tokens)expect(store.userByAccessToken(token)).toBeNull();
 expect(store.db.prepare('SELECT * FROM magic_links').all()).toHaveLength(0);
 expect(store.role(owner,id)).toBe('organizer');expect(store.hasMembership(guest.email,id)).toBe(false);
 expect(store.db.prepare('SELECT * FROM admin_audit').all()).toHaveLength(2);
 await app.close();
});
it('E09 accepts 366 calendar days, rejects longer ranges and invalid edits',()=>{
 expect(store.createTrip(owner,'Year','2024-01-01','2024-12-31')).toBeTruthy();
 expect(()=>store.createTrip(owner,'Year','2024-01-01','2025-01-01')).toThrow(InputError);
 for(const end of ['2026-04-31','2027-03-02'])expect(()=>store.mutate(owner,id,{entity:'trip',action:'save',mutationId:'extend',value:{end},expectedVersion:0})).toThrow(InputError);
});
const photo=async(background:string)=> (await sharp({create:{width:100,height:100,channels:3,background}}).png().toBuffer()).toString('base64');
const page=(rid:string,n=1)=>receiptPage(dataDir,id,rid,n);
it('D10 preserves partial uploads, rejects stale merges and keeps provenance',async()=>{
 const app=await createApp(config());
 const url='/api/v1/trips/'+id+'/receipts',headers={cookie};
 const upload=(uploadId:string,image:string,more:string[]=[])=>app.inject({method:'POST',url,headers,payload:{uploadId,image,more}});
 const white=await photo('#fff'),red=await photo('#f00'),a=randomUUID(),b=randomUUID();
 mkdirSync(page(a,2),{recursive:true});
 expect((await upload(a,white,[red])).statusCode).toBeGreaterThanOrEqual(400);
 expect(existsSync(page(a))).toBe(false);
 rmSync(page(a,2),{recursive:true});
 expect((await upload(a,white,[red])).statusCode).toBe(201);
 const original=readFileSync(page(a));
 expect((await upload(a,white,[red])).statusCode).toBe(200);
 expect((await upload(a,red)).statusCode).toBe(409);
 expect(readFileSync(page(a))).toEqual(original);
 expect((await upload(b,red)).statusCode).toBe(201);
 const source=readFileSync(page(b)),ids=[a,b],plan=store.receiptsToMerge(owner,id,ids);
 claimReceipt(store);resetInterruptedReceipts(store);
 expect(()=>store.mergeReceipts(owner,id,plan,3)).toThrow(ConflictError);
 const merge=()=>app.inject({method:'POST',url:url+'/merge',headers,payload:{ids}});
 store.db.exec("CREATE TRIGGER stop_merge BEFORE INSERT ON receipt_sources BEGIN SELECT RAISE(ABORT,'test'); END");
 expect((await merge()).statusCode).toBe(500);
 expect(existsSync(page(a,3))).toBe(false);
 expect(readFileSync(page(b))).toEqual(source);
 expect(get().receipts).toHaveLength(2);
 store.db.exec('DROP TRIGGER stop_merge');
 const responses=await Promise.all([merge(),merge()]);
 expect(responses.filter(r=>r.statusCode===200)).toHaveLength(1);
 expect(readFileSync(page(a,3))).toEqual(source);
 expect((await upload(b,red)).statusCode).toBe(409);
 expect(store.db.prepare('SELECT source_id,target_id FROM receipt_sources').get()).toEqual({source_id:b,target_id:a});
 await app.close();
});
it.each([1000000.01,-1000000.01,1.001])('D08 rejects unsupported extracted prices %s even with corrupt neighbors',async amount=>{
 const app=await createApp(config());
 const rid=randomUUID();
 await app.inject({method:'POST',url:'/api/v1/trips/'+id+'/receipts',headers:{cookie},payload:{image:await photo('#fff'),uploadId:rid}});
 store.db.exec("INSERT INTO trips VALUES('broken','{')");
 resetInterruptedReceipts(store);
 const job=claimReceipt(store)!;
 await processReceipt(store,dataDir,'http://example.invalid','test',job,async()=>Response.json({message:{content:JSON.stringify({merchant:'Shop',date:'',items:[{label:'A',amount}],total:amount})}}));
 expect(get().receipts[0].status).toBe('failed');
 await app.close();
});
it('D10 restart cleans only uncommitted links and preserves earlier uploads',async()=>{
 const app=await createApp(config());
 const rid=randomUUID(),orphan=randomUUID(),other=randomUUID();
 const url='/api/v1/trips/'+id+'/receipts';
 const result=await app.inject({method:'POST',url,headers:{cookie},payload:{uploadId:rid,image:await photo('#fff')}});
 expect(result.statusCode).toBe(201);
 await app.close();
 const dir=mkdtempSync(join(dataDir,'.receipt-work',id+'.'));
 linkSync(page(rid),join(dir,rid+'.jpg'));
 for(const name of [orphan,other])writeFileSync(join(dir,name+'.jpg'),'pending');
 linkSync(join(dir,orphan+'.jpg'),page(orphan));
 writeFileSync(page(other),'earlier upload');
 const restarted=await createApp(config());
 expect(existsSync(page(orphan))).toBe(false);
 expect(existsSync(page(rid))).toBe(true);
 expect(readFileSync(page(other),'utf8')).toBe('earlier upload');
 expect(existsSync(dir)).toBe(false);
 await restarted.close();
});
it('D09 keeps concurrent edits, discards stale extraction and handles USD discounts, tax and tip',async()=>{
 const app=await createApp(config());
 await app.inject({method:'POST',url:'/api/v1/trips/'+id+'/receipts',headers:{cookie},payload:{image:await photo('#fff')}});
 const reading={merchant:'Cafe',date:'?',total:12,items:[{label:'Meal',amount:10},{label:'Discount',amount:-1},{label:'Tax',amount:1},{label:'Tip',amount:2}]};
 const ask=()=>Response.json({message:{content:JSON.stringify(reading)}});
 store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify({...get(),currency:'USD'}),id);
 await processReceipt(store,dataDir,'http://example.invalid','test',claimReceipt(store)!,async()=>{
  resetInterruptedReceipts(store);claimReceipt(store);return ask();
 });
 expect(get().receipts[0].status).toBe('processing');
 await processReceipt(store,dataDir,'http://example.invalid','test',{tripId:id,receiptId:get().receipts[0].id},async()=>{
  store.mutate(owner,id,{entity:'trip',action:'save',mutationId:'rename',expectedVersion:get().version,value:{name:'Renamed'}});return ask();
 });
 expect(get().name).toBe('Renamed');
 expect(get().receipts[0]).toMatchObject({status:'review',total:1200,date:'',items:reading.items.map(i=>({...i,amount:i.amount*100}))});
 await app.close();
});
it('B16 pruning preserves edited repayments and allows an independent new one',()=>{
 for(const fid of ['a','b'])store.mutate(owner,id,{entity:'family',action:'save',mutationId:'create-'+fid,expectedVersion:0,value:{id:fid,name:fid}});
 const pay=(mutationId:string,pid:string,amount:number,expectedVersion=0)=>store.mutate(owner,id,{entity:'payment',action:'save',mutationId,expectedVersion,value:{id:pid,amount,from:'a',to:'b',date:'2026-03-01'}});
 pay('original','p',123);pay('edited','p',124,1);
 store.prune(Date.now()+181*86400_000);
 const before=get();
 expect(pay('original','p',123)).toEqual(before);
 expect(pay('edited','p',124,1)).toEqual(before);
 expect(pay('independent','next',123).payments.map(p=>p.amount)).toEqual([124,123]);
});
it('A14 and A15 preview roles read-only and refuse production mail capture',{timeout:25_000},()=>{
 const path=join(dataDir,'splitfairy.sqlite');
 const db=new Store(new DatabaseSync(path));db.addUser(owner);db.addUser(guest);db.db.close();
 const run=(...args:string[])=>spawnSync(process.execPath,['--import','tsx','apps/server/src/index.ts',...args],{timeout:10_000,encoding:'utf8',env:{
  NODE_ENV:'production',ADMIN_EMAIL:guest.email,AUTH_SECRET:config().secret,DATA_DIR:dataDir,MAIL_CAPTURE_DIR:dataDir,PUBLIC_URL:'https://example.invalid',PORT:'0',
 }});
 const preview=run('--preview-admin');
 expect(preview.status,preview.stderr).toBe(0);
 expect(JSON.parse(preview.stdout)).toEqual({promotions:1,demotions:1,existingAccount:true});
 const refused=run();
 expect(refused.status).toBe(1);
 expect(refused.stderr).toContain('Production requires SMTP_HOST');
 const read=new DatabaseSync(path,{readOnly:true});
 expect(read.prepare('SELECT id FROM users WHERE admin=1').all()).toEqual([{id:owner.id}]);
 expect(read.prepare('SELECT * FROM admin_audit').all()).toHaveLength(0);read.close();
});
it('A15 separates clients only behind configured ingress and sets secure production cookies',async()=>{
 let code='';
 const app=await createApp({...config(),secureCookies:true,publicUrl:'https://trips.example.invalid',trustedProxies:['192.0.2.1'],
  sendMail:async(_to,_subject,text)=>{code=text.match(/\b\d{6}\b/)![0];}});
 for(let n=0;n<6;n++){
  const result=await app.inject({method:'POST',url:'/api/v1/auth/request',remoteAddress:'192.0.2.1',headers:{'x-forwarded-for':'198.51.100.'+n},payload:{email:owner.email}});
  expect(result.statusCode).toBe(200);
 }
 const signed=await app.inject({method:'POST',url:'/api/v1/auth/verify',payload:{email:owner.email,code}});
 expect(signed.cookies[0]).toMatchObject({secure:true,httpOnly:true});
 await app.close();
});
it('B14 blocks fresh repayments against an incomplete historical ledger',()=>{
 const trip=get();
 trip.families=['a','b'].map(id=>({id,name:id,version:1}));
 const damaged={...trip,expenses:[{id:'e',status:'posted',total:300,payers:[{familyId:'a',amount:300}],allocations:[]}]};
 store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(damaged),id);
 expect(()=>store.mutate(owner,id,{entity:'payment',action:'save',mutationId:'blocked',expectedVersion:0,value:{id:'p',amount:300,from:'b',to:'a',date:'2026-03-01'}})).toThrow(InputError);
 expect(get().payments).toEqual([]);
});
