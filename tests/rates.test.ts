import {createHash} from 'node:crypto';
import {createServer,type IncomingMessage,type ServerResponse} from 'node:http';
import type {AddressInfo} from 'node:net';
import {afterEach,describe,expect,it} from 'vitest';
import {createApp} from '../apps/server/src/app.js';
import {rateSource} from '../apps/server/src/rates.js';
import {currencyTrip,organizer} from './support/currency-trip.js';

const NOW=Date.parse('2026-12-26T08:00:00Z'),AT='2026-12-26T07:03:05Z';
const good={sourceCurrency:'USD',targetCurrency:'EUR',rate:.932293,rateTimestamp:AT,rateType:'FIXED',paymentOptions:[{fee:1}]};
const closing:(()=>unknown)[]=[];
afterEach(async()=>{for(const close of closing.splice(0).reverse())await close();});
/** A stand-in for Wise that keeps what it was asked. */
async function wise(answer:(res:ServerResponse,n:number,req:IncomingMessage)=>void){
 const asked:{method?:string;url?:string;headers:IncomingMessage['headers'];body:string}[]=[];
 const server=createServer(async(req,res)=>{let body='';for await(const part of req)body+=part;asked.push({method:req.method,url:req.url,headers:req.headers,body});answer(res,asked.length,req);});
 await new Promise<void>(done=>server.listen(0,'127.0.0.1',done));closing.push(()=>{server.closeAllConnections();server.close();});
 return {asked,url:`http://127.0.0.1:${(server.address() as AddressInfo).port}/quotes`};
}
const json=(value:unknown)=>(res:ServerResponse)=>{res.setHeader('content-type','application/json');res.end(JSON.stringify(value));};

describe('the rate from Wise',()=>{
 it('sends the two currencies and a fixed amount, and nothing else',async()=>{
  const {asked,url}=await wise(json(good));
  expect(await rateSource(url,()=>NOW)('USD','EUR')).toEqual({from:'USD',to:'EUR',rate:.932293,at:'2026-12-26T07:03:05.000Z'});
  expect(asked).toHaveLength(1);expect(asked[0]).toMatchObject({method:'POST',url:'/quotes'});
  expect(JSON.parse(asked[0].body)).toEqual({sourceCurrency:'USD',targetCurrency:'EUR',sourceAmount:1000});
  expect(asked[0].headers['user-agent']).toContain('Splitfairy');expect(asked[0].headers).not.toHaveProperty('authorization');expect(asked[0].headers).not.toHaveProperty('cookie');
 });
 it('keeps six decimals, as many as a rate may have',async()=>{
  const {url}=await wise(json({...good,sourceCurrency:'SEK',rate:.0889731}));
  expect((await rateSource(url,()=>NOW)('SEK','EUR')).rate).toBe(.088973);
 });
 it('asks once for everybody within ten minutes, and again after that',async()=>{
  const {asked,url}=await wise(json(good));let now=NOW;const rate=rateSource(url,()=>now);
  await Promise.all([rate('USD','EUR'),rate('USD','EUR')]);now+=9*60_000;await rate('USD','EUR');expect(asked).toHaveLength(1);
  now+=2*60_000;await rate('USD','EUR');expect(asked).toHaveLength(2);
 });
 it('does not keep a failure',async()=>{
  const {asked,url}=await wise((res,n)=>{if(n===1){res.statusCode=500;res.end();}else json(good)(res);}),rate=rateSource(url,()=>NOW);
  await expect(rate('USD','EUR')).rejects.toThrow();expect((await rate('USD','EUR')).rate).toBe(.932293);expect(asked).toHaveLength(2);
 });
 it.each([
  ['the other direction',{...good,sourceCurrency:'EUR',targetCurrency:'USD'}],['another currency',{...good,sourceCurrency:'GBP'}],
  ['no rate',{...good,rate:undefined}],['a rate as text',{...good,rate:'0.93'}],['a rate of zero',{...good,rate:0}],['a rate below six decimals',{...good,rate:1e-9}],['a negative rate',{...good,rate:-1}],['a rate too large',{...good,rate:1001}],
  ['a rate from last week',{...good,rateTimestamp:'2026-12-19T07:03:05Z'}],['a rate from tomorrow',{...good,rateTimestamp:'2026-12-27T07:03:05Z'}],['no time',{...good,rateTimestamp:undefined}],['a list',[good]],
 ])('refuses %s',async(_what,answer)=>{
  const {url}=await wise(json(answer));await expect(rateSource(url,()=>NOW)('USD','EUR')).rejects.toThrow();
 });
 it('follows no redirect, and reads no endless answer',async()=>{
  const other=await wise(json(good)),moved=await wise(res=>{res.statusCode=307;res.setHeader('location',other.url);res.end();});
  await expect(rateSource(moved.url,()=>NOW)('USD','EUR')).rejects.toThrow();expect(other.asked).toHaveLength(0);
  const long=await wise(res=>{res.write('{"x":"');const more=setInterval(()=>res.write('x'.repeat(100_000)),1);res.on('close',()=>clearInterval(more));});
  await expect(rateSource(long.url,()=>NOW)('USD','EUR')).rejects.toThrow('too long');
 });
});

describe('GET /api/v1/rates',()=>{
 const run=async(ratesUrl?:string)=>{
  const {store}=currencyTrip('EUR');
  store.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(createHash('sha256').update('synthetic').digest('hex'),organizer.id,Date.now()+600_000);
  const app=await createApp({store,adminEmail:organizer.email,secret:'synthetic test configuration only',sendMail:async()=>{},dataDir:'/tmp/splitfairy-rates-tests',startWorker:false,ratesUrl});
  closing.push(()=>app.close());
  return (query:string,signedIn=true)=>app.inject({method:'GET',url:`/api/v1/rates?${query}`,headers:signedIn?{cookie:'splitfairy_session=synthetic'}:{}});
 };
 it('answers signed-in people only, for two different currencies the app knows',async()=>{
  const {asked,url}=await wise(json({...good,rateTimestamp:new Date().toISOString()})),get=await run(url);
  expect((await get('from=USD&to=EUR',false)).statusCode).toBe(401);
  for(const query of ['from=USD','from=USD&to=USD','from=USD&to=JPY','from=usd&to=EUR','from=USD&to=EUR&x=1','from=USD&from=GBP&to=EUR'])expect((await get(query)).statusCode).toBe(400);
  expect(asked).toHaveLength(0);
  const found=await get('from=USD&to=EUR');expect(found.statusCode).toBe(200);expect(found.json()).toMatchObject({from:'USD',to:'EUR',rate:.932293});
 });
 it('says so when Wise gives none, and when it is switched off',async()=>{
  const {url}=await wise(res=>{res.statusCode=403;res.end('private detail of the service');});
  const failed=await (await run(url))('from=USD&to=EUR');expect(failed.statusCode).toBe(502);expect(failed.json().code).toBe('RATE_LOOKUP_FAILED');expect(failed.body).not.toContain('private');
  const off=await (await run(''))('from=USD&to=EUR');expect(off.statusCode).toBe(503);expect(off.json().code).toBe('RATE_LOOKUP_OFF');
 });
});
