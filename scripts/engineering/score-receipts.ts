/**
 * Scores what the receipt reader actually does, against fixtures whose correct reading is known.
 *
 * Why this exists. v0.17.1 added two prompt rules aimed at specific misreads — a line with no price
 * belongs to the item above it, and never change a price to make the items add up — and after
 * deployment both misreads were still there. A prompt rule is a request, not a guarantee, and
 * nothing in the repository could tell the difference between a rule that worked and one that did
 * not. This can.
 *
 * It is deliberately NOT part of `npm test`. It calls the real vision model, takes minutes, and
 * depends on a host that is not always reachable. Run it by hand before and after a prompt change:
 *
 *   npm run receipts:score
 *   OLLAMA_URL=http://host:11434 OLLAMA_MODEL=gemma4:26b-mlx npm run receipts:score
 *   npm run receipts:score -- --keep /tmp/receipt-scoring   (write the rendered images out)
 *   npm run receipts:score -- --photo                        (as a phone photo, not a clean render)
 *
 * The two tiers measure different things, and the difference between them is the point. A clean
 * render tests the PROMPT: whether the rules are understood at all. `--photo` tilts, softens and
 * shadows the same receipt the way a phone on a cafe table does, and tests the READING. The
 * production misreads that prompted this harness happened on a photo, and the clean tier does not
 * reproduce them — so a prompt change that improves the clean score has not been shown to fix
 * anything a person would notice.
 *
 * A score is only meaningful next to the score before the change. One run proves nothing on its
 * own: the model is not deterministic, so treat a one-item difference as noise and look at the
 * named misreads instead.
 */
import {mkdtemp,mkdir,writeFile,cp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import sharp from 'sharp';
import {Store} from '../../apps/server/src/store.js';
import {claimReceipt,processReceipt} from '../../apps/server/src/receipt.js';
import {receiptReading} from '../../packages/domain/src/model.js';
import {FIXTURES,receiptSvg,type Fixture,type ExpectedItem} from '../../tests/receipts/fixtures.js';

const url=process.env.OLLAMA_URL??'http://192.168.30.111:11434';
const model=process.env.OLLAMA_MODEL??'gemma4:26b-mlx';
const keepAt=process.argv.includes('--keep')?process.argv[process.argv.indexOf('--keep')+1]:null;
const asPhoto=process.argv.includes('--photo');
const only=process.argv.includes('--only')?process.argv[process.argv.indexOf('--only')+1]:null;
const actor={id:'u1',email:'scorer@example.invalid',name:'Scorer',admin:true};

/** Labels differ in whitespace, case and leading quantities; amounts do not. Compare gently on the
 *  label and exactly on the money, because the money is what ends up in somebody's balance. */
const normalise=(label:string)=>label.toLowerCase().replace(/[^a-z0-9%]+/g,' ').trim();

function scoreItems(expected:ExpectedItem[],got:ExpectedItem[]){
 const remaining=[...got];
 const notes:string[] = [];
 let matched=0;
 for(const want of expected){
  const exact=remaining.findIndex(g=>normalise(g.label)===normalise(want.label)&&g.amount===want.amount);
  if(exact>=0){matched++;remaining.splice(exact,1);continue;}
  const byLabel=remaining.findIndex(g=>normalise(g.label)===normalise(want.label));
  if(byLabel>=0){
   notes.push(`  WRONG AMOUNT  ${want.label}: expected ${want.amount}, read ${remaining[byLabel].amount}`);
   remaining.splice(byLabel,1);continue;
  }
  const byAmount=remaining.findIndex(g=>g.amount===want.amount);
  if(byAmount>=0){
   notes.push(`  WRONG LABEL   ${want.amount}: expected "${want.label}", read "${remaining[byAmount].label}"`);
   remaining.splice(byAmount,1);continue;
  }
  notes.push(`  MISSING       ${want.label} (${want.amount})`);
 }
 for(const extra of remaining)notes.push(`  INVENTED      "${extra.label}" (${extra.amount})`);
 return {matched,total:expected.length,notes};
}

/** A phone photo of a receipt, approximately: the paper is never square to the lens, the light
 *  falls off across it, and the camera softens the print. Deterministic, so two runs of the same
 *  fixture get the same image and only the model varies. */
async function render(fixture:Fixture){
 const clean=sharp(Buffer.from(receiptSvg(fixture))).jpeg({quality:92});
 if(!asPhoto)return clean.toBuffer();
 const flat=await clean.toBuffer();
 const {width=0,height=0}=await sharp(flat).metadata();
 // A soft diagonal shadow across the page, as from a hand or a window frame.
 const shade=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">`+
  `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">`+
  `<stop offset="0%" stop-color="#000" stop-opacity="0"/><stop offset="55%" stop-color="#000" stop-opacity="0.04"/>`+
  `<stop offset="78%" stop-color="#000" stop-opacity="0.30"/><stop offset="100%" stop-color="#000" stop-opacity="0.12"/>`+
  `</linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`);
 return sharp(flat)
  .composite([{input:shade,blend:'over'}])
  .rotate(4.5,{background:'#d8d4cc'})     // never square to the lens
  .blur(1.1)                               // a hand-held camera is never quite in focus
  .modulate({brightness:0.94})             // and the light is never as good as it looks
  .jpeg({quality:62})                      // phone JPEG, not a scan
  .toBuffer();
}

async function readOne(fixture:Fixture,dataDir:string){
 const db=new DatabaseSync(':memory:');
 const store=new Store(db);
 store.addUser(actor);
 const trip=store.createTrip(actor,'Scoring','2026-03-02','2026-03-09','classic',false,'EUR');
 const row=store.db.prepare('SELECT data FROM trips WHERE id=?').get(trip.id) as {data:string};
 const value=JSON.parse(row.data);
 if(fixture.rates)value.rates=fixture.rates;
 value.receipts.push({id:'r',status:'queued',items:[],total:null,merchant:'',date:'',error:null,version:1,authorId:actor.id});
 store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(value),trip.id);
 await mkdir(join(dataDir,'receipts',trip.id),{recursive:true});
 const image=await render(fixture);
 await writeFile(join(dataDir,'receipts',trip.id,'r.jpg'),image);
 if(keepAt)await writeFile(join(keepAt,`${fixture.id}.jpg`),image);
 const job=claimReceipt(store)!;
 const started=Date.now();
 await processReceipt(store,dataDir,url,model,job);
 const scanned=store.getTrip(actor,trip.id).receipts[0],reading=receiptReading(scanned);
 // A currency outside the EUR/USD pair is kept beside the older fields.
 const receipt={...scanned,currency:scanned.currency??null,...(reading?{currency:reading.currency??null,total:reading.total,items:reading.items}:{})};
 db.close();
 return {receipt,seconds:Math.round((Date.now()-started)/1000)};
}

const chosen=only?FIXTURES.filter(f=>f.id===only):FIXTURES;
if(!chosen.length){console.error(`No fixture named ${only}. Known: ${FIXTURES.map(f=>f.id).join(', ')}`);process.exit(1);}
if(keepAt)await mkdir(keepAt,{recursive:true});
const dataDir=await mkdtemp(join(tmpdir(),'splitfairy-scoring-'));
console.log(`Scoring ${chosen.length} receipt${chosen.length===1?'':'s'} against ${model} at ${url}`);
console.log(`${asPhoto?'PHOTO tier: tilted, shaded and softened, as a phone sees it':'CLEAN tier: a flat render, which tests the prompt rather than the reading'}\n`);

const tally={currency:0,date:0,total:0,items:0,itemsPossible:0,read:0};
for(const fixture of chosen){
 let result;
 try{result=await readOne(fixture,dataDir);}
 catch(error:any){console.log(`${fixture.id}\n  COULD NOT READ: ${error?.message??error}\n`);continue;}
 const {receipt,seconds}=result;
 if(receipt.status!=='review'){console.log(`${fixture.id}\n  EXTRACTION FAILED: ${receipt.error??receipt.status}\n`);continue;}
 tally.read++;
 const want=fixture.expect;
 const currencyOk=receipt.currency===want.currency,dateOk=receipt.date===want.date,totalOk=receipt.total===want.total;
 if(currencyOk)tally.currency++;
 if(dateOk)tally.date++;
 if(totalOk)tally.total++;
 const items=scoreItems(want.items,receipt.items);
 tally.items+=items.matched;tally.itemsPossible+=items.total;
 console.log(`${fixture.id}  (${seconds}s)`);
 console.log(`  currency ${currencyOk?'ok':`WRONG: expected ${want.currency??'none'}, read ${receipt.currency??'none'}`}`);
 console.log(`  date     ${dateOk?'ok':`WRONG: expected ${want.date}, read ${receipt.date||'none'}`}`);
 console.log(`  total    ${totalOk?'ok':`WRONG: expected ${want.total}, read ${receipt.total}`}`);
 console.log(`  items    ${items.matched}/${items.total}`);
 for(const note of items.notes)console.log(note);
 console.log('');
}

const pct=(n:number,d:number)=>d?`${Math.round(n/d*100)}%`:'n/a';
console.log('─'.repeat(60));
console.log(`read          ${tally.read}/${chosen.length}`);
console.log(`currency      ${tally.currency}/${tally.read}  ${pct(tally.currency,tally.read)}`);
console.log(`date          ${tally.date}/${tally.read}  ${pct(tally.date,tally.read)}`);
console.log(`total         ${tally.total}/${tally.read}  ${pct(tally.total,tally.read)}`);
console.log(`items exact   ${tally.items}/${tally.itemsPossible}  ${pct(tally.items,tally.itemsPossible)}`);
if(keepAt)console.log(`\nrendered receipts kept in ${keepAt}`);
console.log('\nCompare against the baseline in docs/engineering/receipt-reading.md before concluding');
console.log('that a prompt change helped. One run is not evidence; the model is not deterministic.');
