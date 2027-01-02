import {randomUUID} from 'node:crypto';
import {localDay} from './day.js';
import type {FastifyInstance,FastifyReply,FastifyRequest} from 'fastify';
import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {StreamableHTTPServerTransport} from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {z} from 'zod';
import {ORDINARY} from './rooms.js';
import {similarTo} from '../../../packages/domain/src/duplicates.js';
import {ERRORS,errorMessage} from '../../../packages/domain/src/errors.js';
import {payerCredit} from '../../../packages/domain/src/credits.js';
import {CURRENCIES,EXTRA_CURRENCIES,PAID_CURRENCIES,convertCents,currenciesInUse,entryOf,foreignEntryClosed,isExtra,normalSplit,NORMAL_SPLITS,rate,tripRate,type Expense,type PaidCurrency,type Trip} from '../../../packages/domain/src/model.js';

/**
 * MCP over Streamable HTTP at /mcp, authenticated with a personal access token.
 * Every tool calls the app's own REST API with the caller's token, so access rules,
 * validation and conflict checks are exactly the ones the app uses.
 */
const ENTITIES=['family','person','event','shopping','gear','transport','stay','leg','expense','payment'] as const;
type Entity=typeof ENTITIES[number];
const LISTS:Record<Entity,keyof Trip>={family:'families',person:'people',event:'events',shopping:'shopping',gear:'gear',transport:'transport',stay:'stays',leg:'legs',expense:'expenses',payment:'payments'};
const SPLIT_MODES=['families','equal','shares','exact','percent','adjust'] as const;

const ENTITY_GUIDE=`Entities (fields; ids are strings, dates YYYY-MM-DD, times HH:MM, money in cents):
- family {name, solo:boolean}
- person {name, familyId, weight (share: 1 adult, 0.5 child, 0 baby), email?}
- event {title, date, time?, kind: breakfast|lunch|dinner|restaurant|activity, address?, recipeUrl?, owner?, notes?, participants:[{id:personId, weight}]}
- shopping {text, eventId|null, buyerId|null (the family that buys it; null = anyone), done:boolean}
- gear {text, familyId|null, quantity, note?, packed:boolean, route:[transportId,…], visibility: everyone|family} (family = only that family sees it; only for your own family)
- transport {name, kind: car|plane|train|bus|other, familyId|null, note?}
- stay {name, address?, url? (booking link), from, to (check-out day), checkIn?, checkOut?, note?, guests:[{id:personId, weight}], schedule:[{id, familyId|null, personId|null, arriveDate?, arriveTime?, departDate?, departTime?}] (own arrival/departure per family or person; empty dates = the stay's), expenseId|null (an optional link to the expense that paid for it; null means no expense is linked, NOT that the stay is unpaid — the cost may be recorded as its own expense, so check the expenses list before saying anything about who paid)}
- leg {transportId, from, to, departDate, departTime?, arriveDate, arriveTime?, people:[personId], note?, flightNo?}
- expense: use add_expense to create; save_item for simple edits (title, date, category, notes, status: posted|void). "total", "payers", "lines" and "allocations" are ALWAYS in the trip currency. There is no "currency" field on an expense: one paid in another currency carries entryCurrency, entryTotal and entryRate, recording what was typed, and the trip converted it once on save. entryTotal IS IN INTEGER CENTS of entryCurrency, exactly like total — entryTotal 7950 with entryCurrency USD means 79.50 USD, NOT 7,950 USD. Divide by 100 before showing it to anyone. Never convert money yourself — set the trip's rate for that currency with update_trip (foreign_rate for EUR/USD, rates for all others) and pass the foreign amount to add_expense.
- payment {from:familyId, to:familyId, amount (cents), date} — a repayment between families`;

/**
 * Sections of a trip, money first.
 *
 * A caller that truncates a long tool result loses the END of it, so key order decides what survives.
 * `expenses` used to sit behind events, shopping, gear, transport and stays — half way through the
 * payload — and an agent reading a cut copy saw stays with `expenseId:null` and no `expenses` key at
 * all. It reported the trip had no expenses when it had four, which is worse than an error: a missing
 * key reads as an answer. Money now comes first, and the itinerary can be the part that gets cut.
 */
const SECTIONS=['families','people','expenses','payments','receipts','events','transport','stays','legs','shopping','gear','photos','files','activity'] as const;
type Section=typeof SECTIONS[number];
/** Audit trail, not trip data, and the second-largest section on a real trip. Ask for it explicitly. */
const BY_DEFAULT=SECTIONS.filter(name=>name!=='activity');

/** Agents see one spelling of a foreign amount, whichever field stores it; REST and the database keep both. */
function named({paid,...expense}:Expense){
 return paid?{...expense,entryCurrency:paid.currency,entryTotal:paid.total,entryRate:paid.rate}:expense;
}
/** The way back: the three names of a currency outside the EUR/USD pair become `paid`. */
function stored(expense:any){
 const {entryCurrency,entryTotal,entryRate,...value}=expense;
 return isExtra(entryCurrency)?{...value,paid:{currency:entryCurrency,total:entryTotal,rate:entryRate}}:expense;
}
/** The stored field itself would go past the check for a relabelled amount below. */
function refusePaid(item:object){
 if(Object.hasOwn(item,'paid'))throw new Error('Give what was paid as entryCurrency, entryTotal and entryRate');
}
/** An amount and rate left over from one currency would otherwise pass as another's. */
function refuseRelabel(base:any,item:any){
 if([base,item].some(e=>isExtra(e.entryCurrency))&&(item.entryCurrency??base.entryCurrency)!==base.entryCurrency
  &&(item.entryTotal===undefined||item.entryRate===undefined||(item.entryTotal===base.entryTotal&&item.entryRate===base.entryRate)))
  throw new Error('A new entryCurrency needs its own entryTotal and entryRate');
}
/** A credit for the payer belongs to whoever paid, so that cannot change under it. */
function refusePayer(trip:Trip,old:Expense|undefined,item:any){
 const id=old&&Object.hasOwn(item,'payers')?payerCredit(old,item.payers):undefined;
 if(id)throw new Error(errorMessage('PAYER_HAS_CREDIT',{family:trip.families.find(f=>f.id===id)?.name??id}));
}

function tripView(trip:Trip,requested:readonly Section[]){
 const {families,people,expenses,payments,receipts,events,transport,stays,legs,shopping,gear,photos,files,activity,/* Nothing an assistant can use. */notDuplicates:_,coverPhotoId:_picture,...rest}=trip;
 const all={families,people,expenses:expenses.map(named),payments,receipts,events,transport,stays,legs,shopping,gear,photos,files,activity};
 // Deduplicated, and compared by membership rather than by length: thirteen sections that are not the
 // default set is not the default set, and thirteen copies of one is not either.
 const sections=SECTIONS.filter(name=>requested.includes(name));
 const isDefault=sections.length===BY_DEFAULT.length&&BY_DEFAULT.every(name=>sections.includes(name));
 // Counted by status, never by subtraction. An expense is draft, posted or void (expenseSchema), so
 // `expenses.length - posted.length` reports a draft as voided — a false statement about money in the
 // one field an agent is told to trust when the rest of the payload is cut.
 const byStatus=(status:string)=>expenses.filter(expense=>expense.status===status);
 const posted=byStatus('posted');
 return {
  // Small enough to survive any truncation, so "are there expenses?" is answerable from the first line
  // even when the rest of the result is lost.
  summary:{
   name:trip.name,currency:trip.currency??'EUR',start:trip.start,end:trip.end,version:trip.version,
   expenses:{posted:posted.length,voided:byStatus('void').length,draft:byStatus('draft').length,
    /** Integer cents, like the rest of the ledger — not the major units add_expense and get_balances take. */
    total:posted.reduce((sum,expense)=>sum+expense.total,0),
    inOtherCurrency:posted.filter(entryOf).length},
   counts:Object.fromEntries(SECTIONS.map(name=>[name,all[name]?.length??0])),
   ...(isDefault?{}:{sectionsIncluded:sections}),
   omitted:SECTIONS.filter(name=>!sections.includes(name)),
  },
  trip:{...rest,...Object.fromEntries(sections.map(name=>[name,all[name]]).filter(([,value])=>value!==undefined))},
 };
}

/** What one request is answered with at most, all its calls together: more than any assistant can use, and far above a
 *  real trip. */
const RESULT_LIMIT=2_000_000;
type Api=(method:'GET'|'POST'|'PUT'|'DELETE',url:string,body?:unknown)=>Promise<any>;
// Compact, not pretty-printed. A client reads this, not a person, and indentation cost roughly 59% on
// top of a real trip — paid in the one budget that decides whether the caller sees the end of the
// answer at all. Measurements: docs/releases/v0.17.2/plan.md.
const text=(value:unknown)=>({content:[{type:'text' as const,text:typeof value==='string'?value:JSON.stringify(value)}]});
const fail=(message:string)=>({isError:true,content:[{type:'text' as const,text:message}]});

function exactCents(amount:number){
 const cents=Math.round(amount*100);
 if(!Number.isSafeInteger(cents)||amount!==cents/100)throw new Error('Use whole cents');
 return cents;
}
/** Each currency's own parameter of add_expense. */
type AmountKey=`amount_${Lowercase<PaidCurrency>}`;
const amountKey=(currency:PaidCurrency)=>`amount_${currency.toLowerCase()}` as AmountKey;
const AMOUNTS=Object.fromEntries(PAID_CURRENCIES.map(c=>[amountKey(c),z.number().optional().describe(`Amount in ${c}, negative for refunds`)])) as Record<AmountKey,z.ZodOptional<z.ZodNumber>>;
/**
 * The amount an agent sent, as trip-currency cents. Its currency is that of the parameter it arrived
 * in, never "the other one" picked by position. One in another currency than the trip's is converted
 * once, at the trip's rate, and recorded alongside the total; the ledger and every balance stay in
 * the trip currency.
 */
export function readAmount(trip:Pick<Trip,'currency'|'foreignRate'|'rates'>,input:{[K in AmountKey]?:number}):{total:number;entry?:{entryCurrency:PaidCurrency;entryTotal:number;entryRate:number}}{
 const own=trip.currency??'EUR';
 // A trip with the EUR/USD pair only is told about those two, whether or not the other one is open.
 const used=currenciesInUse(trip),more=used.some(isExtra),takes=[own,...(more?used:CURRENCIES).filter(c=>c!==own)].join(' or ');
 const sent=PAID_CURRENCIES.filter(currency=>input[amountKey(currency)]!==undefined);
 if(sent.length>1)throw new Error('Give the amount in one currency only');
 if(!sent.length)throw new Error('Provide the amount in '+takes);
 const [currency]=sent,foreign=currency!==own,entryRate=tripRate(trip,currency);
 if(foreign&&entryRate===undefined)throw new Error(`This trip settles in ${own}. ${foreignEntryClosed(currency)}${more?` It takes ${takes}.`:''}`);
 const cents=exactCents(input[amountKey(currency)]!);
 if(!Number.isSafeInteger(cents)||!cents)throw new Error('Give a non-zero amount');
 if(entryRate===undefined)return {total:cents};
 const total=convertCents(cents,entryRate);
 if(!Number.isSafeInteger(total)||!total)throw new Error('Give a non-zero amount');
 return {total,entry:{entryCurrency:currency,entryTotal:cents,entryRate}};
}
/** Other unknown keys are still ignored, but a dropped amount would be money nobody hears about. */
function refuseUnknownAmounts(input:object){
 const unknown=Object.keys(input).filter(key=>/^(amount|paid)_/.test(key)&&key!=='paid_by'&&!Object.hasOwn(AMOUNTS,key));
 if(unknown.length)throw new Error(`Unknown parameter ${unknown.join(', ')}. Give the amount as one of ${Object.keys(AMOUNTS).join(', ')}`);
}
/** For expenses only: what the user said is another payment, although it looks the same. */
const notDuplicateOf=z.array(z.string()).max(20).optional().describe('Expenses only: ids from possible_duplicates that the user says are separate payments, so nobody is asked about them again. Never decide this yourself');
/** Those expenses as they are in the trip just read. Unknown ids are ignored. */
const separate=(trip:Trip,ids:string[]=[])=>{
 const seen=trip.expenses.filter(e=>ids.includes(e.id)).map(({id,date,total})=>({id,date,total}));
 return seen.length?{notDuplicateOf:seen}:{};
};
/** Saved expenses that may be the same payment as this one; nothing at all if there are none. */
function possibleDuplicates(trip:Trip,expense:Expense){
 const found=similarTo(trip,expense).slice(0,5).map(e=>{
  const paid=entryOf(e),name=(id:string)=>trip.families.find(f=>f.id===id)?.name??id;
  return {id:e.id,title:e.title,date:e.date,['total_'+(trip.currency??'EUR').toLowerCase()]:e.total/100,...(paid?{['paid_'+paid.currency.toLowerCase()]:paid.total/100}:{}),paid_by:e.payers.filter(p=>p.amount).map(p=>name(p.familyId)).join(', ')};
 });
 return found.length?{possible_duplicates:found,possible_duplicates_note:'The expense was saved, but it may be the same payment as these. Ask the user whether it is one payment or two, and change nothing until they have decided.'}:{};
}
function tools(server:McpServer,api:Api,baseUrl:string){
 const trip=async(id:string):Promise<{trip:Trip;role:string}>=>api('GET',`/api/v1/trips/${encodeURIComponent(id)}`);
 const command=(tripId:string,entity:string,action:'save'|'delete',expectedVersion:number,value:unknown,more={})=>api('POST',`/api/v1/trips/${encodeURIComponent(tripId)}/commands`,{mutationId:randomUUID(),entity,action,expectedVersion,value,...more});
 const link=(tripId:string,path='')=>`${baseUrl}/trips/${tripId}${path}`;
 /** People or families by id or (case-insensitive) name. */
 const find=<T extends {id:string;name:string}>(list:T[],key:string,what:string)=>{const hit=list.find(x=>x.id===key)??list.find(x=>x.name.toLowerCase()===key.toLowerCase());if(!hit)throw new Error(`Unknown ${what} "${key}". Known: ${list.map(x=>x.name).join(', ')||'none yet'}`);return hit;};
 let answered=0;
 const guard=async(work:()=>Promise<unknown>)=>{try{const result=text(await work()),{length}=result.content[0].text;
  if(answered+length>RESULT_LIMIT)return fail('This is too long for one answer. Ask for fewer sections, or open the trip in the app.');
  answered+=length;return result;}catch(error){return fail(error instanceof Error?error.message:String(error));}};

 server.registerTool('list_trips',{title:'List trips',description:'Trips the token owner belongs to, with their id, dates and a link.',inputSchema:{}},
  ()=>guard(async()=>(await api('GET','/api/v1/trips') as any[]).map(t=>({...t,url:link(t.id)}))));

 server.registerTool('get_trip',{title:'Get a trip',description:`A trip's families, people, expenses, repayments, receipts, plans, transport, stays and travel legs, plus your role. Use the ids from here in other tools.

Starts with a "summary" giving per-section counts and the posted expense total IN INTEGER CENTS (unlike add_expense and get_balances, which use major currency units), so you can tell what a trip holds without reading the whole thing. "omitted" names the sections left out. The activity log is omitted unless you ask for it.

A whole trip can run to tens of kilobytes. If your client truncates long results, pass "sections" to fetch only what you need — ["expenses","families","people"] is enough to reason about money. Trust "summary.counts" over the absence of a key: a section you did not ask for is missing, not empty.\n\n${ENTITY_GUIDE}`,
  inputSchema:{trip_id:z.string().optional().describe('Trip id from list_trips'),id:z.string().optional().describe('Alias for trip_id'),
   sections:z.array(z.enum(SECTIONS)).max(SECTIONS.length).optional().describe(`Sections to include; omit for all but the activity log. One or more of: ${SECTIONS.join(', ')}`)}},
  ({trip_id,id,sections})=>guard(async()=>{
   const tripId=trip_id??id;
   if(!tripId)throw new Error('Give the trip id as trip_id (or id). Use list_trips to find it.');
   const view=await trip(tripId);
   // summary, role and url all BEFORE trip. role and url survived truncation before this release;
   // putting them after trip would have quietly taken that away while fixing the same problem for
   // expenses.
   const {summary,trip:body}=tripView(view.trip,sections?.length?sections:BY_DEFAULT);
   return {summary,role:view.role,url:link(tripId),trip:body};}));

 server.registerTool('create_trip',{title:'Create a trip',description:'Creates a trip; you become its organizer.',
  inputSchema:{currency:z.enum(['EUR','USD']).default('EUR'),name:z.string().min(1).max(160),start:z.string().describe('YYYY-MM-DD'),end:z.string().describe('YYYY-MM-DD'),theme:z.enum(['classic','coast','alpine','city','countryside']).optional()}},
  input=>guard(async()=>{const created=await api('POST','/api/v1/trips',input);return {...created,url:link(created.id)};}));

 server.registerTool('update_trip',{title:'Update a trip',description:'Changes the name, dates, theme, archived flag, normal split or the rates for amounts paid in other currencies (organizers only). The trip currency itself cannot change.',
  inputSchema:{trip_id:z.string(),name:z.string().min(1).max(160).optional(),start:z.string().optional(),end:z.string().optional(),theme:z.enum(['classic','coast','alpine','city','countryside']).optional(),archived:z.boolean().optional(),
   normal_split:z.enum(NORMAL_SPLITS).optional().describe('What new expenses and receipts start with: families (equal per family), equal (equal per person) or shares (by everyone\'s trip share). Saved expenses stay as they are'),
   foreign_rate:z.number().nullable().optional().describe('How many trip-currency units one unit of the other currency is worth, e.g. 0.92; null turns entry in the other currency off'),
   rates:z.strictObject(Object.fromEntries(EXTRA_CURRENCIES.map(c=>[c,rate.nullable().optional()]))).optional().describe('The same for every currency besides EUR and USD, e.g. {"GBP":1.17,"SEK":null}. Only the currencies given change; null turns one off')}},
  ({trip_id,...changes})=>guard(async()=>{const view=await trip(trip_id);const t=view.trip;
   const value={name:changes.name??t.name,start:changes.start??t.start,end:changes.end??t.end,theme:changes.theme??t.theme??'classic',archived:changes.archived??t.archived,
    ...(changes.normal_split?{normalSplit:changes.normal_split}:{}),...(changes.foreign_rate!==undefined?{foreignRate:changes.foreign_rate}:{}),...(changes.rates?{rates:changes.rates}:{})};
   const next=await command(trip_id,'trip','save',t.version,value);return {name:next.trip.name,start:next.trip.start,end:next.trip.end,theme:next.trip.theme,archived:next.trip.archived,...(changes.normal_split||next.trip.normalSplit?{normal_split:normalSplit(next.trip)}:{}),foreign_rate:next.trip.foreignRate??null,...(changes.rates||next.trip.rates?{rates:next.trip.rates??{}}:{})};}));

 server.registerTool('delete_trip',{title:'Delete a trip',description:'Deletes a trip for everyone (organizers only; trips with money in them can only be archived). Ask the user to confirm first.',
  inputSchema:{trip_id:z.string(),confirm:z.literal(true).describe('Must be true; confirm with the user first')}},
  ({trip_id})=>guard(async()=>api('DELETE',`/api/v1/trips/${encodeURIComponent(trip_id)}`)));

 server.registerTool('save_item',{title:'Create or update an item',description:`Creates an item (leave out "id") or updates one (give its "id"; only the fields you pass change). Returns the saved item.\n\n${ENTITY_GUIDE}`,
  inputSchema:{trip_id:z.string(),entity:z.enum(ENTITIES),item:z.record(z.string(),z.unknown()).describe('Fields of the item, see the entity list'),not_duplicate_of:notDuplicateOf}},
  ({trip_id,entity,item,not_duplicate_of})=>guard(async()=>{
   if(not_duplicate_of?.length&&entity!=='expense')throw new Error('not_duplicate_of is for expenses only');
   const view=await trip(trip_id),list=(view.trip[LISTS[entity]] as {id:string;version:number}[]|undefined)??[];
   const old=typeof item.id==='string'?list.find(x=>x.id===item.id):undefined;
   if(item.id&&!old)throw new Error(`No ${entity} with id ${String(item.id)}`);
   const {allocations:_a,authorId:_b,...base}=(entity==='expense'&&old?named(old as Expense):old??{}) as any;
   let value={...base,...item,id:old?.id??randomUUID(),version:old?.version??0};
   if(entity==='expense'){
    refusePaid(item);refuseRelabel(base,item);refusePayer(view.trip,old as Expense|undefined,item);
    value=stored(value);
   }else if(entity==='stay'&&value.bookingExpense){
    const cost=view.trip.expenses.find(e=>e.id===value.bookingExpense.id);
    refusePaid(value.bookingExpense);refuseRelabel(cost?named(cost):{},value.bookingExpense);refusePayer(view.trip,cost,value.bookingExpense);
    value.bookingExpense=stored(value.bookingExpense);
   }
   const next=await command(trip_id,entity,'save',old?.version??0,value,separate(view.trip,not_duplicate_of));
   const saved=(next.trip[LISTS[entity]] as {id:string}[]).find(x=>x.id===value.id);
   return entity==='expense'?{...named(saved as Expense),...possibleDuplicates(next.trip,saved as Expense)}:saved;
  }));

 server.registerTool('delete_item',{title:'Delete an item',description:'Removes an item. Expenses cannot be deleted: this voids them instead (they leave the balances and can be restored).',
  inputSchema:{trip_id:z.string(),entity:z.enum(ENTITIES),id:z.string()}},
  ({trip_id,entity,id})=>guard(async()=>{
   const view=await trip(trip_id),list=(view.trip[LISTS[entity]] as any[]|undefined)??[],old=list.find(x=>x.id===id);
   if(!old)throw new Error(`No ${entity} with id ${id}`);
   if(entity==='expense'){const {allocations:_a,authorId:_b,...value}=old;await command(trip_id,'expense','save',old.version,{...value,status:'void'});return {voided:id};}
   await command(trip_id,entity,'delete',old.version,{id});return {deleted:id};
  }));

 server.registerTool('add_expense',{title:'Add an expense',description:'Adds what someone paid and how it is shared. Give the amount in one currency: the trip\'s own, or one the trip has a rate for. People and families can be given by id or name. Without a split, the trip\'s normal split is used: equally between all families unless an organizer chose another. Modes: families (equal per family, optionally only some), equal (equal per person), shares (by weight per person; defaults to everyone\'s trip share), exact (trip currency per person), percent (per person, adds up to 100), adjust (trip currency on top per person, the rest equal). Give plan_id to link it to a meal, restaurant or activity (then it is shared by the people joining).',
  inputSchema:z.looseObject({trip_id:z.string(),title:z.string().min(1).max(160),...AMOUNTS,paid_by:z.string().describe('Family id or name'),date:z.string().optional().describe('YYYY-MM-DD, default today'),
   category:z.enum(['food','activity','transport','stay','other']).default('food'),notes:z.string().max(2000).optional(),plan_id:z.string().optional(),not_duplicate_of:notDuplicateOf,
   split:z.object({mode:z.enum(SPLIT_MODES).optional().describe('Needed with values. Left out, it is families or equal, by which list is given'),families:z.array(z.string()).optional().describe('families mode: which families (default all)'),
    people:z.array(z.string()).optional().describe('equal mode: who shares it (default everyone)'),values:z.record(z.string(),z.number()).optional().describe('shares/exact/percent/adjust: person id or name → number')}).optional()})},
  input=>guard(async()=>{
   refuseUnknownAmounts(input);
   const view=await trip(input.trip_id),t=view.trip,currency=t.currency??'EUR';
   const {total,entry}=readAmount(t,input);
   const payer=find(t.families,input.paid_by,'family'),sign=Math.sign(total),abs=Math.abs(total);
   let weights:{id:string;weight:number}[]=[],fixed:{familyId:string;amount:number}[]=[],personFixed:{personId:string;amount:number}[]=[];
   const asked=input.split;
   if(asked&&!asked.mode&&(asked.values||asked.people&&asked.families))throw new Error('Name the split mode');
   let mode:string|undefined=asked?.mode??(asked?.people?'equal':asked?.families?'families':normalSplit(t)),eventId:string|null=null,eventVersion:number|undefined;
   const values=Object.entries(input.split?.values??{}).map(([key,value])=>({person:find(t.people,key,'person'),value}));
   if(input.plan_id){const ev=t.events.find(e=>e.id===input.plan_id);if(!ev)throw new Error('Unknown plan');if(!ev.participants.length)throw new Error('Nobody has joined that plan yet');eventId=ev.id;eventVersion=ev.version;weights=ev.participants;mode=undefined;}
   else if(mode==='families'){const chosen=input.split?.families?.length?input.split.families.map(f=>find(t.families,f,'family')):t.families;if(!chosen.length)throw new Error('The trip has no families yet');const each=Math.trunc(abs/chosen.length),extra=abs%chosen.length;fixed=chosen.map((f,i)=>({familyId:f.id,amount:(each+(i<extra?1:0))*sign}));}
   else if(mode==='equal'){const chosen=input.split?.people?.length?input.split.people.map(p=>find(t.people,p,'person')):t.people;weights=chosen.map(p=>({id:p.id,weight:1}));}
   else if(mode==='shares'){weights=values.length?values.map(v=>({id:v.person.id,weight:v.value})):t.people.map(p=>({id:p.id,weight:p.weight}));}
   else if(mode==='percent'){const sum=values.reduce((n,v)=>n+v.value,0);if(Math.abs(sum-100)>.001)throw new Error(`Percentages add up to ${sum}, not 100`);weights=values.map(v=>({id:v.person.id,weight:v.value}));}
   else if(mode==='exact'){personFixed=values.map(v=>({personId:v.person.id,amount:exactCents(v.value)*sign}));if(personFixed.reduce((n,f)=>n+Math.abs(f.amount),0)!==abs)throw new Error('Exact amounts must add up to the total');}
   else if(mode==='adjust'){weights=t.people.map(p=>({id:p.id,weight:1}));personFixed=values.map(v=>({personId:v.person.id,amount:exactCents(v.value)*sign}));}
   if(!eventId&&(mode==='equal'||mode==='shares')&&!weights.some(w=>w.weight>0))throw new Error('Nobody on the trip has a share in this. Add people first, or use split mode families');
   const id=randomUUID(),date=input.date??localDay(),fromTrip=!eventId&&!asked&&normalSplit(t)!=='families';
   const next=await command(input.trip_id,'expense','save',0,stored({id,title:input.title,date,category:input.category,total,payers:[{familyId:payer.id,amount:total}],
    lines:[{id:randomUUID(),label:input.title,amount:total,splits:[{amount:total,eventId,eventVersion,weights,fixed,personFixed,...(mode?{mode}:{})}]}],notes:input.notes??'',receiptIds:[],status:'posted',version:0,...(entry??{})}),separate(t,input.not_duplicate_of));
   const saved=next.trip.expenses.find((e:any)=>e.id===id);
   const owes:Record<string,number>={};for(const a of saved.allocations)owes[t.families.find(f=>f.id===a.familyId)?.name??a.familyId]=(owes[t.families.find(f=>f.id===a.familyId)?.name??a.familyId]??0)+a.amount/100;
   return {id,title:saved.title,currency,['total_'+currency.toLowerCase()]:saved.total/100,...(entry?{['paid_'+entry.entryCurrency.toLowerCase()]:entry.entryTotal/100,rate:entry.entryRate}:{}),...(fromTrip?{split_mode:mode,split_from:'normal split of the trip'}:{}),paid_by:payer.name,['owes_'+currency.toLowerCase()]:owes,url:link(input.trip_id,'/spend'),...possibleDuplicates(next.trip,saved)};
  }));

 server.registerTool('get_balances',{title:'Balances and settle up',description:'What each family is owed (positive) or owes (negative), and the fewest repayments to settle up.',
  inputSchema:{trip_id:z.string()}},
  ({trip_id})=>guard(async()=>{const [view,result]=await Promise.all([trip(trip_id),api('GET',`/api/v1/trips/${encodeURIComponent(trip_id)}/settlement`)]);const name=(id:string)=>view.trip.families.find(f=>f.id===id)?.name??id;
   const currency=view.trip.currency??'EUR';
   return {currency,['balances_'+currency.toLowerCase()]:Object.fromEntries(Object.entries(result.balances as Record<string,number>).map(([id,v])=>[name(id),v/100])),transfers:(result.transfers as {from:string;to:string;amount:number}[]).map(x=>({from:name(x.from),to:name(x.to),['amount_'+currency.toLowerCase()]:x.amount/100})),optimal:result.optimal};}));

 server.registerTool('invite_member',{title:'Invite someone',description:'Sends a seven-day invitation requiring explicit acceptance (organizers only).',
  inputSchema:{trip_id:z.string(),email:z.string().email(),role:z.enum(['member','organizer','viewer']).default('member')}},
  ({trip_id,email,role})=>guard(async()=>api('POST',`/api/v1/trips/${encodeURIComponent(trip_id)}/invites`,{email,role})));
}

/** Registers POST /mcp (stateless Streamable HTTP; one server per request, bound to the caller's token). */
export function registerMcp(app:FastifyInstance,origin:string,enter:(request:FastifyRequest,reply:FastifyReply)=>Promise<unknown>){
 // Checked after the rate limit and before the body is read.
 const checkToken=async(request:FastifyRequest,reply:FastifyReply)=>{
  const {authorization}=request.headers;
  if(typeof authorization!=='string'||!/^Bearer\s+sfp_/i.test(authorization))return reply.header('WWW-Authenticate','Bearer').status(401).send({error:'Use a personal access token: Authorization: Bearer sfp_…',code:'SIGN_IN_REQUIRED'});
  const check=await app.inject({method:'GET',url:'/api/v1/me',headers:{authorization}});
  if(check.statusCode!==200||!check.json())return reply.header('WWW-Authenticate','Bearer error="invalid_token"').status(401).send({error:ERRORS.ACCESS_TOKEN_INVALID,code:'ACCESS_TOKEN_INVALID'});
  // Kept until the answer has been read: the calls made here wait for room of their own, never for this.
  await enter(request,reply);
 };
 // A tool call carries one item without the lines of an expense: under 0.3 MB with every character escaped.
 app.post('/mcp',{bodyLimit:ORDINARY,config:{rateLimit:{max:240,timeWindow:'1 minute'}},preParsing:checkToken},async(request,reply)=>{
  const {authorization}=request.headers;
  // One after the other: a request may hold a hundred calls, and each of them may read a whole trip.
  // The answer to one is only freed when the event loop goes round.
  let last:Promise<unknown>=Promise.resolve();
  const api:Api=(method,url,body)=>{const turn=last.then(()=>new Promise(resolve=>setImmediate(resolve))).then(()=>call(method,url,body));last=turn.catch(()=>{});return turn;};
  const call:Api=async(method,url,body)=>{
   const res=await app.inject({method,url,headers:{authorization,...(body!==undefined?{'content-type':'application/json'}:{})},payload:body===undefined?undefined:JSON.stringify(body)});
   const data=res.body?JSON.parse(res.body):null;
   if(res.statusCode>=400)throw new Error(data?.error??`Request failed (${res.statusCode})`);
   return data;
  };
  const server=new McpServer({name:'splitfairy',version:'1.0.0'},{instructions:'Splitfairy: shared trips, plans and fair expense splitting between families. Start with list_trips, then get_trip for ids. Confirm with the user before deleting or voiding anything.'});
  tools(server,api,origin);
  const transport=new StreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});
  reply.hijack();
  reply.raw.on('close',()=>{void transport.close();void server.close();});
  await server.connect(transport);
  await transport.handleRequest(request.raw,reply.raw,request.body);
 });
 // Stateless: no server-sent stream or session to delete.
 const notAllowed=async(_request:unknown,reply:any)=>{reply.header('Allow','POST').status(405);return {error:'Use POST'};};
 app.get('/mcp',notAllowed);app.delete('/mcp',notAllowed);
}
