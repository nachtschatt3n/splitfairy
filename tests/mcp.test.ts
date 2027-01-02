import {randomUUID} from 'node:crypto';
import {describe,it,expect,beforeAll,afterAll} from 'vitest';
import {DatabaseSync} from 'node:sqlite';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {Store} from '../apps/server/src/store.js';
import {createApp} from '../apps/server/src/app.js';

let app:Awaited<ReturnType<typeof createApp>>,base='',cookie='',token='';const mails:{to:string;body:string}[]=[];
beforeAll(async()=>{
 app=await createApp({store:new Store(new DatabaseSync(':memory:')),adminEmail:'admin@example.com',secret:'a very long integration test secret',sendMail:async(to,_s,body)=>{mails.push({to,body});},dataDir:'/tmp/splitfairy-mcp-tests',startWorker:false});
 base=await app.listen({port:0,host:'127.0.0.1'});
 await app.inject({method:'POST',url:'/api/v1/auth/request',payload:{email:'admin@example.com'}});
 const code=mails.at(-1)!.body.match(/\b\d{6}\b/)![0];
 cookie=`splitfairy_session=${(await app.inject({method:'POST',url:'/api/v1/auth/verify',payload:{email:'admin@example.com',code,name:'Ana'}})).cookies.find(c=>c.name==='splitfairy_session')!.value}`;
 const created=await app.inject({method:'POST',url:'/api/v1/me/tokens',headers:{cookie},payload:{name:'Claude'}});
 expect(created.statusCode).toBe(201);token=created.json().token;
});
afterAll(()=>app.close());
const connect=async(auth=`Bearer ${token}`)=>{const client=new Client({name:'test',version:'1'});await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`),{requestInit:{headers:{Authorization:auth}}}));return client;};
const call=async(client:Client,name:string,args:Record<string,unknown>)=>{const r=await client.callTool({name,arguments:args}) as any;const body=r.content[0].text;if(r.isError)throw new Error(body);return JSON.parse(body);};
/** The text exactly as a client receives it: order and size are the defect, and parsing hides both. */
const raw=async(client:Client,name:string,args:Record<string,unknown>)=>{const r=await client.callTool({name,arguments:args}) as any;if(r.isError)throw new Error(r.content[0].text);return r.content[0].text as string;};

describe('personal access tokens',()=>{
 it('are shown once, listed without the secret, work as a bearer token, and cannot manage tokens',async()=>{
  expect(token).toMatch(/^sfp_[A-Za-z0-9_-]{43}$/);
  const list=(await app.inject({method:'GET',url:'/api/v1/me/tokens',headers:{cookie}})).json();
  expect(list).toHaveLength(1);expect(list[0]).toMatchObject({name:'Claude',prefix:token.slice(0,8)});expect(JSON.stringify(list)).not.toContain(token);
  expect((await app.inject({method:'GET',url:'/api/v1/me',headers:{authorization:`Bearer ${token}`}})).json().email).toBe('admin@example.com');
  expect((await app.inject({method:'GET',url:'/api/v1/trips',headers:{authorization:'Bearer sfp_wrong'}})).statusCode).toBe(401);
  expect((await app.inject({method:'POST',url:'/api/v1/me/tokens',headers:{authorization:`Bearer ${token}`},payload:{name:'more'}})).statusCode).toBe(401);
  const other=(await app.inject({method:'POST',url:'/api/v1/me/tokens',headers:{cookie},payload:{name:'Temp'}})).json();
  expect((await app.inject({method:'DELETE',url:`/api/v1/me/tokens/${other.id}`,headers:{cookie}})).statusCode).toBe(200);
  expect((await app.inject({method:'GET',url:'/api/v1/trips',headers:{authorization:`Bearer ${other.token}`}})).statusCode).toBe(401);
  expect((await app.inject({method:'GET',url:'/api/v1/me/tokens',headers:{cookie}})).json()[0].lastUsedAt).toBeTruthy();
 });
});

describe('MCP',()=>{
 it('refuses missing or revoked tokens',async()=>{
  await expect(connect('Bearer sfp_notarealtokennotarealtokennotarealtoken12')).rejects.toThrow();
  const r=await fetch(`${base}/mcp`,{method:'POST',headers:{'content-type':'application/json',accept:'application/json, text/event-stream'},body:'{}'});
  expect(r.status).toBe(401);expect(r.headers.get('www-authenticate')).toContain('Bearer');
 });
 it('respects USD trips and refuses explicitly mismatched expense units',async()=>{
  const client=await connect();
  try{
   const trip=await call(client,'create_trip',{name:'Boston',currency:'USD',start:'2026-10-01',end:'2026-10-08'});
   expect(trip.currency).toBe('USD');
   for(const name of ['East','West'])await call(client,'save_item',{trip_id:trip.id,entity:'family',item:{name}});
   const expense={trip_id:trip.id,title:'Taxi',paid_by:'East'};
   await expect(call(client,'add_expense',{...expense,amount_eur:10})).rejects.toThrow(/USD/);
   expect((await call(client,'add_expense',{...expense,amount_usd:10})).owes_usd).toEqual({East:5,West:5});
   expect((await call(client,'get_balances',{trip_id:trip.id})).balances_usd).toEqual({East:5,West:-5});
  }finally{await client.close();}
 });
 it('uses the normal split of the trip when none is named',async()=>{
  const client=await connect();
  try{
   const trip=await call(client,'create_trip',{name:'Coast',currency:'EUR',start:'2026-03-02',end:'2026-03-09'}),item=(entity:string,value:object)=>call(client,'save_item',{trip_id:trip.id,entity,item:value});
   for(const name of ['Avery','Baxter'])await item('family',{name});
   const {families}=(await call(client,'get_trip',{trip_id:trip.id})).trip;
   for(const [name,i] of [['Ana',0],['Leo',0],['Ben',1]] as const)await item('person',{name,familyId:families[i].id,weight:1});
   const expense={trip_id:trip.id,title:'Taxi',paid_by:'Avery',amount_eur:30};
   expect((await call(client,'add_expense',expense)).owes_eur).toEqual({Avery:15,Baxter:15});
   expect(await call(client,'update_trip',{trip_id:trip.id,normal_split:'equal'})).toMatchObject({normal_split:'equal'});
   expect(await call(client,'add_expense',{...expense,title:'Boat'})).toMatchObject({owes_eur:{Avery:20,Baxter:10},split_mode:'equal',split_from:'normal split of the trip'});
   expect((await call(client,'add_expense',{...expense,title:'Ferry',split:{people:['Ben']}})).owes_eur).toEqual({Baxter:30});
   expect((await call(client,'add_expense',{...expense,title:'Bus',split:{families:['Baxter']}})).owes_eur).toEqual({Baxter:30});
   await expect(call(client,'add_expense',{...expense,title:'Tram',split:{values:{Ana:1}}})).rejects.toThrow(/Name the split mode/);
   const empty=await call(client,'create_trip',{name:'Empty',currency:'EUR',start:'2026-03-02',end:'2026-03-09'});await call(client,'save_item',{trip_id:empty.id,entity:'family',item:{name:'Avery'}});
   await call(client,'update_trip',{trip_id:empty.id,normal_split:'shares'});await expect(call(client,'add_expense',{...expense,trip_id:empty.id})).rejects.toThrow(/Add people first/);
   expect((await call(client,'add_expense',{...expense,title:'Train',split:{mode:'families'}})).owes_eur).toEqual({Avery:15,Baxter:15});
  }finally{await client.close();}
 });
 it('records the other currency once the organizer has set a trip rate',async()=>{
  const client=await connect();
  try{
   const trip=await call(client,'create_trip',{name:'Winter road trip',currency:'EUR',start:'2026-03-02',end:'2026-03-09'});
   for(const name of ['Avery','Baxter'])await call(client,'save_item',{trip_id:trip.id,entity:'family',item:{name}});
   const expense={trip_id:trip.id,title:'Airport hotel',paid_by:'Avery'};
   // Without a trip rate there is nothing to convert with, so the other currency is refused outright.
   await expect(call(client,'add_expense',{...expense,amount_usd:79.5})).rejects.toThrow(/rate/i);
   await call(client,'update_trip',{trip_id:trip.id,foreign_rate:.92});
   const saved=await call(client,'add_expense',{...expense,amount_usd:79.5});
   expect(saved.paid_usd).toBe(79.5);
   expect(saved.rate).toBe(.92);
   expect(saved.total_eur).toBe(73.14);
   // The ledger and every balance stay in the trip currency.
   expect((await call(client,'get_balances',{trip_id:trip.id})).balances_eur).toEqual({Avery:36.57,Baxter:-36.57});
   await expect(call(client,'add_expense',{...expense,amount_usd:10,amount_eur:10})).rejects.toThrow(/one currency/i);
  }finally{await client.close();}
 });
 it('runs a trip end to end with the tools',async()=>{
  const client=await connect();
  const names=(await client.listTools()).tools.map(t=>t.name).sort();
  expect(names).toEqual(['add_expense','create_trip','delete_item','delete_trip','get_balances','get_trip','invite_member','list_trips','save_item','update_trip']);
  const trip=await call(client,'create_trip',{name:'Algarve',start:'2026-10-01',end:'2026-10-08',theme:'coast'});
  expect(trip.url).toMatch(/\/trips\/[\w-]+$/);
  const linden=await call(client,'save_item',{trip_id:trip.id,entity:'family',item:{name:'Linden',solo:false}});
  await call(client,'save_item',{trip_id:trip.id,entity:'family',item:{name:'Rowan',solo:false}});
  for(const [name,family,weight] of [['Jonas','Linden',1],['Clara','Linden',1],['Theo','Rowan',1]] as const){
   const t=(await call(client,'get_trip',{trip_id:trip.id})).trip;
   await call(client,'save_item',{trip_id:trip.id,entity:'person',item:{name,familyId:t.families.find((f:any)=>f.name===family).id,weight}});
  }
  // Partial update keeps the other fields.
  const renamed=await call(client,'save_item',{trip_id:trip.id,entity:'family',item:{id:linden.id,name:'Linden family'}});
  expect(renamed).toMatchObject({id:linden.id,name:'Linden family',solo:false,version:2});

  const taxi=await call(client,'add_expense',{trip_id:trip.id,title:'Taxi',amount_eur:30,paid_by:'Rowan'});
  expect(taxi.owes_eur).toEqual({'Linden family':15,Rowan:15});
  const boat=await call(client,'add_expense',{trip_id:trip.id,title:'Boat',amount_eur:100,paid_by:'linden family',split:{mode:'percent',values:{Jonas:50,Clara:20,Theo:30}}});
  expect(boat.owes_eur).toEqual({'Linden family':70,Rowan:30});
  const ice=await call(client,'add_expense',{trip_id:trip.id,title:'Ice cream',amount_eur:10,paid_by:'Linden family',split:{mode:'exact',values:{Theo:10}}});
  expect(ice.owes_eur).toEqual({Rowan:10});
  await expect(call(client,'add_expense',{trip_id:trip.id,title:'Bad',amount_eur:10,paid_by:'Nobody'})).rejects.toThrow(/Unknown family "Nobody"/);

  const balances=await call(client,'get_balances',{trip_id:trip.id});
  expect(balances.balances_eur).toEqual({'Linden family':25,Rowan:-25});
  expect(balances.transfers).toEqual([{from:'Rowan',to:'Linden family',amount_eur:25}]);

  const voided=await call(client,'delete_item',{trip_id:trip.id,entity:'expense',id:ice.id});expect(voided).toEqual({voided:ice.id});
  expect((await call(client,'get_balances',{trip_id:trip.id})).balances_eur).toEqual({'Linden family':15,Rowan:-15});

  const dinner=await call(client,'save_item',{trip_id:trip.id,entity:'event',item:{title:'Tasca do Chico',date:'2026-10-02',kind:'restaurant',address:'Rua do Diário de Notícias 39',participants:[]}});
  expect(dinner.kind).toBe('restaurant');
  expect(await call(client,'delete_item',{trip_id:trip.id,entity:'event',id:dinner.id})).toEqual({deleted:dinner.id});
  expect(await call(client,'update_trip',{trip_id:trip.id,name:'Algarve 2026',archived:false})).toMatchObject({name:'Algarve 2026',theme:'coast'});
  expect((await call(client,'list_trips',{})).map((t:any)=>t.name)).toContain('Algarve 2026');
  await client.close();
 });
});

describe('review regression G03',()=>{
 it('limits a real viewer token to the accepted trip and enforces removal on a connected client',async()=>{
  const email='viewer-review@example.invalid';
  const admin={cookie};
  const create=async(name:string)=>{
   const response=await app.inject({method:'POST',url:'/api/v1/trips',headers:admin,payload:{name,start:'2026-10-01',end:'2026-10-02'}});
   expect(response.statusCode).toBe(201);
   return response.json().id as string;
  };
  const friends=await create('Friends weekend'),family=await create('Family weekend');
  expect((await app.inject({method:'POST',url:`/api/v1/trips/${friends}/invites`,headers:admin,payload:{email,role:'viewer'}})).statusCode).toBe(200);
  await app.inject({method:'POST',url:'/api/v1/auth/request',payload:{email}});
  const code=[...mails].reverse().find(mail=>mail.to===email)!.body.match(/\b\d{6}\b/)![0];
  const session=await app.inject({method:'POST',url:'/api/v1/auth/verify',payload:{email,code,name:'Visitor'}});
  const headers={cookie:'splitfairy_session='+session.cookies.find(c=>c.name==='splitfairy_session')!.value};
  const issued=(await app.inject({method:'POST',url:'/api/v1/me/tokens',headers,payload:{name:'Viewer test'}})).json();
  const client=await connect('Bearer '+issued.token);
  try{
   expect(await call(client,'list_trips',{})).toEqual([]);
   const [pending]=(await app.inject({method:'GET',url:'/api/v1/invites',headers})).json();
   expect((await app.inject({method:'POST',url:`/api/v1/invites/${pending.id}/accept`,headers})).statusCode).toBe(200);
   expect(await call(client,'list_trips',{})).toMatchObject([{id:friends}]);
   expect(await call(client,'get_trip',{trip_id:friends})).toMatchObject({role:'viewer',trip:{id:friends}});
   await expect(call(client,'get_trip',{trip_id:family})).rejects.toThrow(/access denied/i);
   await expect(call(client,'save_item',{trip_id:friends,entity:'shopping',item:{text:'Coffee'}})).rejects.toThrow(/access denied/i);
   expect((await app.inject({method:'POST',url:`/api/v1/trips/${family}/receipts/missing/manual`,headers,payload:{}})).statusCode).toBe(403);
   expect((await app.inject({method:'DELETE',url:`/api/v1/trips/${friends}/members/${encodeURIComponent(email)}`,headers:admin})).statusCode).toBe(200);
   await expect(call(client,'get_trip',{trip_id:friends})).rejects.toThrow(/access denied/i);
   expect(await call(client,'list_trips',{})).toEqual([]);
   expect((await app.inject({method:'DELETE',url:`/api/v1/me/tokens/${issued.id}`,headers})).statusCode).toBe(200);
   await expect(call(client,'list_trips',{})).rejects.toThrow();
   await expect(connect('Bearer '+issued.token)).rejects.toThrow();
  }finally{await client.close();}
 });
});

describe('get_trip survives a client that truncates',()=>{
 // A truncating client loses the END of a result, so key order decides what reaches the model. When
 // `expenses` sat behind the itinerary, an agent read a cut copy, saw no `expenses` key, and told the
 // family the trip had none when it had four. A missing key reads as an answer, which is why this is
 // about order and size rather than about an error path.
 let id='';
 beforeAll(async()=>{
  const client=await connect();
  try{
   const trip=await call(client,'create_trip',{name:'Truncation',start:'2026-07-01',end:'2026-07-20'});
   id=trip.id;
   await call(client,'save_item',{trip_id:id,entity:'family',item:{name:'Alpha',solo:false}});
   const t=(await call(client,'get_trip',{trip_id:id})).trip;
   await call(client,'save_item',{trip_id:id,entity:'person',item:{name:'Ana',familyId:t.families[0].id,weight:1}});
   // Enough itinerary that the money would be past the halfway mark under the old ordering.
   for(let day=1;day<=9;day++){
    await call(client,'save_item',{trip_id:id,entity:'event',item:{title:'Dinner at the long-named harbour restaurant '+day,date:'2026-07-0'+day,kind:'dinner',address:'A deliberately long address to spend bytes, number '+day,participants:[]}});
    await call(client,'save_item',{trip_id:id,entity:'stay',item:{name:'A guest house with a long name '+day,address:'Another long address to spend bytes '+day,from:'2026-07-0'+day,to:'2026-07-1'+day}});
   }
   await call(client,'add_expense',{trip_id:id,title:'Harbour dinner',amount_eur:40,paid_by:'Alpha'});
   await call(client,'add_expense',{trip_id:id,title:'Boat trip',amount_eur:60,paid_by:'Alpha'});
  }finally{await client.close();}
 });

 it('puts the money before the itinerary and leads with a summary',async()=>{
  const client=await connect();
  try{
   const body=await raw(client,'get_trip',{trip_id:id});
   // Search INSIDE "trip", and match the array bracket. Searching the whole body finds
   // summary.expenses and summary.counts.events instead, so the comparison happens entirely within
   // the summary and the ordering of `trip` is never examined — a test that passes with `expenses`
   // moved to the very end of SECTIONS. The first version of this test did exactly that.
   const tripAt=body.indexOf('"trip":');
   expect(tripAt).toBeGreaterThan(0);
   const inTrip=body.slice(tripAt);
   const expensesAt=inTrip.indexOf('"expenses":[');
   expect(expensesAt).toBeGreaterThanOrEqual(0);
   for(const later of ['"events":[','"transport":[','"stays":[','"legs":[','"shopping":[','"gear":['])
    expect(expensesAt,later).toBeLessThan(inTrip.indexOf(later));
   // summary, role and url all land before trip, so a cut keeps them. Each needs a lower bound as
   // well: indexOf returns -1 for a key that is GONE, and -1 is less than tripAt, so the upper bound
   // alone passes when the key is removed entirely.
   for(const key of ['"summary"','"role"','"url"']){
    const at=body.indexOf(key);
    expect(at,key).toBeGreaterThanOrEqual(0);
    expect(at,key).toBeLessThan(tripAt);
   }
   expect(body.indexOf('"summary"')).toBeLessThan(20);
   // Truncating to the first 400 characters still answers "does this trip have expenses?".
   expect(body.slice(0,400)).toContain('"posted":2');
  }finally{await client.close();}
 });

 it('is compact, not pretty-printed',async()=>{
  const client=await connect();
  try{
   const body=await raw(client,'get_trip',{trip_id:id});
   expect(body).not.toContain('\n');
   expect(JSON.parse(body).summary.counts.expenses).toBe(2);
  }finally{await client.close();}
 });

 it('counts every section even when it returns only some, and names what it left out',async()=>{
  const client=await connect();
  try{
   const few=await call(client,'get_trip',{trip_id:id,sections:['expenses','families','people']});
   expect(few.trip.expenses).toHaveLength(2);
   expect(few.trip.families).toHaveLength(1);
   expect(few.trip.stays).toBeUndefined();
   expect(few.trip.events).toBeUndefined();
   // The guard against reading a filtered result as an empty trip: counts tell the truth about the
   // sections that were NOT returned, and `omitted` names them.
   expect(few.summary.counts.stays).toBe(9);
   expect(few.summary.counts.events).toBe(9);
   expect(few.summary.omitted).toContain('stays');
   expect(few.summary.omitted).toContain('activity');
   expect(JSON.stringify(few).length).toBeLessThan((await raw(client,'get_trip',{trip_id:id})).length/2);
  }finally{await client.close();}
 });

 it('omits the activity log until it is asked for',async()=>{
  const client=await connect();
  try{
   const all=await call(client,'get_trip',{trip_id:id});
   expect(all.trip.activity).toBeUndefined();
   expect(all.summary.omitted).toEqual(['activity']);
   expect(all.summary.counts.activity).toBeGreaterThan(0);
   const withLog=await call(client,'get_trip',{trip_id:id,sections:['activity']});
   expect(withLog.trip.activity.length).toBe(all.summary.counts.activity);
  }finally{await client.close();}
 });

 it('normalises sections: deduplicated, in canonical order, and capped',async()=>{
  const client=await connect();
  try{
   // Duplicates collapse and the caller's order does not leak into the payload: sections are emitted
   // in SECTIONS order, so a money-first guarantee cannot be undone by asking in another order.
   const dup=await call(client,'get_trip',{trip_id:id,sections:['expenses','expenses','families','expenses']});
   expect(dup.summary.sectionsIncluded).toEqual(['families','expenses']);
   expect(Object.keys(dup.trip).filter(k=>['families','expenses'].includes(k))).toEqual(['families','expenses']);
   // Thirteen sections that are NOT the default set must not be mistaken for it by counting them:
   // this swaps activity in and expenses out, so a length-only check would call it the default.
   const all=['families','people','expenses','payments','receipts','events','transport','stays','legs','shopping','gear','photos','files','activity'];
   const swapped=all.filter(name=>name!=='expenses');
   const odd=await call(client,'get_trip',{trip_id:id,sections:swapped});
   expect(odd.summary.sectionsIncluded).toEqual(swapped);
   expect(odd.summary.omitted).toEqual(['expenses']);
   expect(odd.trip.expenses).toBeUndefined();
   // And the default set reports no sectionsIncluded at all.
   expect((await call(client,'get_trip',{trip_id:id})).summary.sectionsIncluded).toBeUndefined();
   // Over the cap, Zod refuses before the handler runs.
   await expect(call(client,'get_trip',{trip_id:id,sections:[...all,'expenses']})).rejects.toThrow();
  }finally{await client.close();}
 });

 it('accepts id as an alias and says which argument it wants when neither is given',async()=>{
  const client=await connect();
  try{
   expect((await call(client,'get_trip',{id})).summary.name).toBe('Truncation');
   await expect(call(client,'get_trip',{})).rejects.toThrow(/trip_id/);
  }finally{await client.close();}
 });

 it('counts expenses by status and never by subtraction, and totals only the posted ones',async()=>{
  const client=await connect();
  try{
   // A trip with one of each status plus a foreign one. Without all four present, removing the status
   // filter or hardcoding a zero still passes, which is how `voided: expenses.length - posted.length`
   // shipped: it reports a DRAFT as voided, a false statement about money in the one field an agent is
   // told to trust when the payload is cut.
   const trip=await call(client,'create_trip',{name:'Statuses',start:'2026-08-01',end:'2026-08-05'});
   await call(client,'save_item',{trip_id:trip.id,entity:'family',item:{name:'Solo',solo:true}});
   const t=(await call(client,'get_trip',{trip_id:trip.id})).trip;
   await call(client,'save_item',{trip_id:trip.id,entity:'person',item:{name:'Sol',familyId:t.families[0].id,weight:1}});
   await call(client,'update_trip',{trip_id:trip.id,foreign_rate:0.9});
   const keep=await call(client,'add_expense',{trip_id:trip.id,title:'Kept',amount_eur:40,paid_by:'Solo'});
   const drop=await call(client,'add_expense',{trip_id:trip.id,title:'Dropped',amount_eur:25,paid_by:'Solo'});
   const usd=await call(client,'add_expense',{trip_id:trip.id,title:'Dollars',amount_usd:10,paid_by:'Solo'});
   await call(client,'save_item',{trip_id:trip.id,entity:'expense',item:{id:drop.id,status:'void'}});
   // A draft has to be CREATED as one: the store refuses to demote a posted or void expense back to
   // draft ("Posted and void expenses cannot return to draft"), so this goes in over REST as a new item.
   const shape=(await call(client,'get_trip',{trip_id:trip.id})).trip.expenses.find((e:any)=>e.id===usd.id);
   const draft={...shape,id:randomUUID(),title:'A draft',status:'draft',version:0,
    lines:shape.lines.map((l:any)=>({...l,id:randomUUID()}))};
   delete draft.allocations;delete draft.authorId;
   const made=await app.inject({method:'POST',url:`/api/v1/trips/${trip.id}/commands`,
    headers:{authorization:`Bearer ${token}`},
    payload:{mutationId:randomUUID(),entity:'expense',action:'save',expectedVersion:0,value:draft}});
   expect(made.statusCode,made.body).toBe(200);
   const summary=(await call(client,'get_trip',{trip_id:trip.id})).summary;
   // Kept posted, Dropped void, Dollars posted and foreign, A draft draft.
   expect(summary.expenses).toMatchObject({posted:2,voided:1,draft:1,inOtherCurrency:1});
   // Only the posted ones are in the total: 40 EUR plus 10 USD at 0.9, not the void 25 nor the draft.
   expect(summary.expenses.total).toBe(4000+900);
   expect(keep.owes_eur).toBeDefined();
   expect(summary.counts.expenses).toBe(4);
   // And the original fixture, where all expenses are posted.
   const all=await call(client,'get_trip',{trip_id:id});
   expect(all.summary.expenses).toMatchObject({posted:2,voided:0,draft:0,inOtherCurrency:0,total:10000});
   expect(all.summary.expenses.total).toBe(all.trip.expenses.filter((e:any)=>e.status==='posted')
    .reduce((sum:number,e:any)=>sum+e.total,0));
  }finally{await client.close();}
 });
});

describe('an expense that may be entered twice',()=>{
 const start=async()=>{
  const client=await connect(),{id}=await call(client,'create_trip',{name:'Twice',start:'2026-07-01',end:'2026-07-20'});
  for(const name of ['Alpha','Beta'])await call(client,'save_item',{trip_id:id,entity:'family',item:{name}});
  const add=(title:string,over={})=>call(client,'add_expense',{trip_id:id,title,amount_eur:40,paid_by:'Alpha',date:'2026-07-02',...over});
  return {client,id,add,edit:(item:object,over={})=>call(client,'save_item',{trip_id:id,entity:'expense',item,...over}),stored:async()=>(await app.inject({method:'GET',url:`/api/v1/trips/${id}`,headers:{cookie}})).json().trip};
 };
 it('is saved, and names the others for the user to decide',async()=>{
  const {client,id,add,edit,stored}=await start();
  await call(client,'update_trip',{trip_id:id,rates:{GBP:1.17}});
  const first=await add('Dinner');
  // As before v0.24.0 when there is nothing to ask.
  expect(Object.keys(first)).toEqual(['id','title','currency','total_eur','paid_by','owes_eur','url']);
  const second=await add('Pizzeria',{paid_by:'Beta'});
  expect(second.possible_duplicates).toEqual([{id:first.id,title:'Dinner',date:'2026-07-02',total_eur:40,paid_by:'Alpha'}]);
  expect(second.possible_duplicates_note).toMatch(/Ask the user/);
  expect(await edit({id:first.id,title:'Supper'})).toMatchObject({title:'Supper',version:2,total:4000,possible_duplicates:[{id:second.id,title:'Pizzeria',paid_by:'Beta'}]});
  expect(Object.keys(await edit({id:first.id,date:'2026-07-09'})).filter(k=>k.startsWith('possible'))).toEqual([]);
  const pounds=await add('Ferry',{amount_eur:undefined,amount_gbp:10,category:'transport'});
  expect((await add('Boat',{amount_eur:undefined,amount_gbp:10,category:'transport'})).possible_duplicates).toEqual([{id:pounds.id,title:'Ferry',date:'2026-07-02',total_eur:11.7,paid_gbp:10,paid_by:'Alpha'}]);
  for(let i=0;i<6;i++)await add(`Dinner ${i}`,{amount_eur:7});
  expect((await add('Dinner',{amount_eur:7})).possible_duplicates).toHaveLength(5);
  expect((await stored()).expenses.every((e:any)=>e.status==='posted')).toBe(true);await client.close();
 });
 it('is remembered as another payment when the user says so',async()=>{
  const {client,id,add,edit,stored}=await start(),first=await add('Coffee');
  const before=JSON.parse(await raw(client,'get_trip',{trip_id:id}));
  const second=await add('Coffee',{not_duplicate_of:[first.id,'unknown']});expect(second.possible_duplicates).toBeUndefined();
  const third=await add('Coffee',{not_duplicate_of:['unknown']});expect(third.possible_duplicates).toHaveLength(2);
  expect((await edit({id:third.id},{not_duplicate_of:[first.id]})).possible_duplicates).toMatchObject([{id:second.id}]);
  expect((await stored()).notDuplicates).toHaveLength(2);
  const after=await raw(client,'get_trip',{trip_id:id});expect(after).not.toMatch(/notDuplicates|2026-07-02 4000/);expect(Object.keys(JSON.parse(after).trip)).toEqual(Object.keys(before.trip));
  await expect(call(client,'save_item',{trip_id:id,entity:'event',item:{title:'Walk',date:'2026-07-03',kind:'activity',participants:[]},not_duplicate_of:[first.id]})).rejects.toThrow(/expenses only/);
  await client.close();
 });
});
