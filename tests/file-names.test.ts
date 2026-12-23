import {beforeEach,describe,expect,it} from 'vitest';
import {cookie,oneTrip,owner,start,store,trip,type App} from './support/one-trip.js';

oneTrip();
describe('names of documents',()=>{
 const name='a'.repeat(119)+'😀.txt';
 const file=async(app:App)=>app.inject({method:'POST',url:`/api/v1/trips/${trip}/files`,headers:{cookie:cookie(owner)},payload:{stayId:'s',name,data:Buffer.from('text').toString('base64')}});
 const load=(app:App,id:string)=>app.inject({url:`/api/v1/trips/${trip}/files/${id}`,headers:{cookie:cookie(owner)}});
 beforeEach(()=>{const t=store.getTrip(owner,trip);t.stays=[{id:'s',version:1,name:'S',from:'2026-03-01',to:'2026-03-02'} as any];store.saveTrip(t);});
 it('are cut between characters, never inside one',async()=>{
  const app=await start(),saved=await file(app);
  expect(saved.statusCode).toBe(201);expect(saved.json().name).toBe('a'.repeat(119)+'😀');
  const got=await load(app,saved.json().id);expect(got.statusCode).toBe(200);expect(got.body).toBe('text');
  expect(got.headers['content-disposition']).toContain(`filename*=UTF-8''${'a'.repeat(119)}%F0%9F%98%80`);
 });
 it('that were already cut in half can be downloaded',async()=>{
  const app=await start(),{id}=(await file(app)).json(),t=store.getTrip(owner,trip);
  t.files![0].name=name.slice(0,120);store.saveTrip(t);expect(store.getTrip(owner,trip).files![0].name).toBe(name.slice(0,120));
  const got=await load(app,id);expect(got.statusCode).toBe(200);expect(got.body).toBe('text');expect(got.headers['content-disposition']).toContain('%EF%BF%BD');
 });
});
