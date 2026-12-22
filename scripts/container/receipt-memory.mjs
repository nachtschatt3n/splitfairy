/** What reading receipts costs in memory in the shipped image; receipt-memory.sh runs the three parts in containers of their own.
 *  `seed <scenario>` makes the accounts and the pages, `serve` is the real server and reports its own peak when it is stopped,
 *  `drive` uploads the pages, stands in for the vision model and waits for the worker. Uses only what the image ships. */
import {mkdirSync,readFileSync,writeFileSync,writeSync} from 'node:fs';
import {createServer} from 'node:http';
import {join,resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {getHeapStatistics} from 'node:v8';

const MB=1024*1024,LIMIT=512*MB;
/** The most the server may take. What is left of the 512 MB is for what the kernel holds for it, such as socket buffers.
 *  Judged are VmHWM, which the kernel keeps and which misses no spike, and the cgroup's anonymous memory, which would
 *  include a helper process but is only sampled. VmHWM also counts mapped files, so it errs on the safe side. Not judged is
 *  memory.peak: it includes the page cache of every photo written, which the kernel gives back when memory is short. */
const BOUND=448*MB;
/** How long one scenario may take on a slow runner. */
const DEADLINE_MS=600_000;
const PAGES=8;
/** Which pages each member uploads. The first upload is with the worker when the others start. */
const SCENARIOS={ordinary:['ordinary'],long:['long'],busy:['long','long','ordinary','ordinary','long','ordinary','ordinary'],
 // The most costly pages that are accepted: noise that no JPEG makes small, and a format that is decoded whole.
 costly:['noise','whole','noise','whole','noise','whole','noise']};

const server=name=>import(pathToFileURL(resolve('dist/server/apps/server/src',name)).href);
const dataDir=resolve(process.env.DATA_DIR??'data'),work=join(dataDir,'memory-check');
const [mode,scenario]=process.argv.slice(2);

/** Level lines of letter-sized boxes on slightly uneven paper. */
async function page({width,height,unit,noise,quality,format='jpeg'}){
 const {default:sharp}=await import('sharp');
 let seed=4;const next=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/2**32;};
 const pixels=Buffer.alloc(width*height);
 for(let i=0;i<pixels.length;i++)pixels[i]=230+(next()-.5)*noise;
 for(let y=Math.ceil(60*unit);y<height-30*unit;y+=Math.ceil(52*unit))for(let x=60*unit;x<width-60*unit;x+=22*unit)if(next()>.3)
  for(let j=0;j<24*unit;j++)pixels.fill(20,(y+j)*width+Math.floor(x),(y+j)*width+Math.floor(x+(8+next()*10)*unit));
 return sharp(pixels,{raw:{width,height,channels:1}}).toColourspace('srgb')[format]({quality}).toBuffer();
}
async function seed(){
 const {DatabaseSync}=await import('node:sqlite'),{Store}=await server('store.js');
 mkdirSync(work,{recursive:true});
 const kinds={ordinary:{width:1500,height:2000,unit:1500/1100,noise:30,quality:85},long:{width:455,height:65_000,unit:1,noise:0,quality:5},
  noise:{width:1800,height:9500,unit:1,noise:200,quality:1},whole:{width:1800,height:6900,unit:1,noise:30,quality:10,format:'webp'}};
 for(const kind of new Set(SCENARIOS[scenario]))writeFileSync(join(work,kind+'.jpg'),await page(kinds[kind]));
 const db=new DatabaseSync(join(dataDir,'splitfairy.sqlite')),store=new Store(db);
 const uploads=SCENARIOS[scenario].map((kind,i)=>{
  const user={id:'u'+i,email:`member${i}@example.com`,name:'Member '+i,admin:false};store.addUser(user);
  return {kind,trip:store.createTrip(user,'Example trip','2026-10-01','2026-10-03','classic',true).id,token:store.createAccessToken(user,'memory check').token};
 });
 db.close();writeFileSync(join(work,'uploads.json'),JSON.stringify(uploads));
 // The daily backup would start whenever the check happens to run, and is not what is measured.
 writeFileSync(join(dataDir,'.last-backup-day'),new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin'}).format(new Date()));
}

async function serve(){
 const linux=process.platform==='linux',cgroup=name=>readFileSync('/sys/fs/cgroup/'+name,'utf8');
 const field=(text,name)=>Number(text.match(new RegExp(`^${name}:?\\s+(\\d+)`,'m'))?.[1]);
 let anon=0;const sample=()=>{anon=Math.max(anon,field(cgroup('memory.stat'),'anon'));};
 if(linux){
  if(Number(cgroup('memory.max'))!==LIMIT)throw new Error('This container is not limited to 512 MB');
  sample();setInterval(sample,50).unref();
 }
 process.on('exit',()=>{
  const mb=n=>Math.round(n/MB)+' MB',heap='heap limit '+mb(getHeapStatistics().heap_size_limit);
  // Elsewhere there is no cgroup and nothing to judge: only for trying the script out.
  if(!linux)return void writeSync(1,`receipt-memory: maxRSS ${mb(process.resourceUsage().maxRSS*1024)}, ${heap}, not judged\n`);
  sample();
  const hwm=field(readFileSync('/proc/self/status','utf8'),'VmHWM')*1024,events=cgroup('memory.events'),killed=field(events,'oom_kill');
  // Written so that a figure that could not be read fails too.
  const ok=hwm<=BOUND&&anon<=BOUND&&killed===0;
  writeSync(1,`receipt-memory: VmHWM ${mb(hwm)}, anon ${mb(anon)} (sampled), memory.peak ${mb(Number(cgroup('memory.peak')))} (with page cache), `+
   `limit reached ${field(events,'max')} times, OOM kills ${killed}, ${heap}: ${ok?'within':'NOT WITHIN'} ${mb(BOUND)}\n`);
  if(!ok)process.exitCode=1;
 });
 await server('index.js');
}

async function drive(){
 setTimeout(()=>{console.error('Not finished in time');process.exit(1);},DEADLINE_MS).unref();
 const app=`http://127.0.0.1:${process.env.PORT??3000}`,started=Date.now(),seconds=()=>Math.round((Date.now()-started)/1000)+' s';
 let hold=Promise.resolve(),questions=0;
 // The items never add up to the total, so every receipt is sent a second time.
 const answer=JSON.stringify({message:{content:JSON.stringify({merchant:'Shop',date:'',total:1,items:[{label:'A',amount:2}]})}});
 const model=createServer((request,response)=>{
  const parts=[];request.on('data',part=>parts.push(part)).on('end',async()=>{
   if(JSON.parse(Buffer.concat(parts).toString()).messages[0].images.length===PAGES)questions++;
   await hold;response.end(answer);
  });
 });
 await new Promise((done,failed)=>model.on('error',failed).listen(Number(new URL(process.env.OLLAMA_URL).port),'127.0.0.1',done));
 for(let i=0;!await fetch(app+'/readyz').then(r=>r.ok,()=>false);i++){if(i>=60)throw new Error('The server did not start');await sleep(1000);}

 const uploads=JSON.parse(readFileSync(join(work,'uploads.json'),'utf8')),bodies={};
 for(const {kind} of uploads)bodies[kind]??=(image=>Buffer.from(JSON.stringify({image,more:Array(PAGES-1).fill(image)})))(readFileSync(join(work,kind+'.jpg')).toString('base64'));
 const upload=async({kind,trip,token})=>{
  const response=await fetch(`${app}/api/v1/trips/${trip}/receipts`,{method:'POST',headers:{'Content-Type':'application/json',authorization:'Bearer '+token},body:bodies[kind]});
  if(response.status!==201)throw new Error(`Upload answered ${response.status}: ${await response.text()}`);
 };
 const status=async({trip,token})=>{
  const response=await fetch(`${app}/api/v1/trips/${trip}`,{headers:{authorization:'Bearer '+token}});
  if(!response.ok)throw new Error('Trip answered '+response.status);
  return (await response.json()).trip.receipts[0].status;
 };
 const [first,...others]=uploads;await upload(first);
 if(others.length){
  while(await status(first)==='queued')await sleep(100);
  if(await status(first)!=='processing')throw new Error('The worker was not busy');
  // No answer before the last upload is in, so the worker holds its pages all along.
  let release;hold=new Promise(done=>{release=done;});
  await Promise.all(others.map(upload));
  if(await status(first)!=='processing')throw new Error('The worker was not busy');
  release();
 }
 console.log(`${uploads.length} uploads of ${PAGES} pages accepted after ${seconds()}`);
 for(const one of uploads){
  let now;while(['queued','processing'].includes(now=await status(one)))await sleep(500);
  if(now!=='review')throw new Error('The worker ended with '+now);
 }
 if(questions!==2*uploads.length)throw new Error(`The model was asked ${questions} times`);
 console.log('The worker finished after '+seconds());
 process.exit(0);
}

await ({seed,serve,drive})[mode]();
