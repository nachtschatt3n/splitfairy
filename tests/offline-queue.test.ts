import {it,expect,vi} from 'vitest';
import {classifyFailure,nextSeq,replayOrder} from '../apps/web/src/offline.js';
import {api,ApiError} from '../apps/web/src/api.js';
import {errorText,storedError} from '../apps/web/src/i18n/errors.js';
import {setLanguage} from '../apps/web/src/language.js';
it('replays offline edits in the order they were made, not by random ID',()=>{
 const first=nextSeq(1000),second=nextSeq(1000),third=nextSeq(999);
 expect(second).toBeGreaterThan(first);expect(third).toBeGreaterThan(second);
 expect(replayOrder([{id:'z',seq:second},{id:'a',seq:third},{id:'m',seq:first}]).map(e=>e.id)).toEqual(['m','z','a']);
});
it('parks refused edits without blocking the queue and keeps transient failures for later',()=>{
 expect(classifyFailure(new ApiError('changed',409))).toBe('conflict');
 expect(classifyFailure(new ApiError('Unknown family',400))).toBe('rejected');
 expect(classifyFailure(new ApiError('Access denied',403))).toBe('rejected');
 expect(classifyFailure(new ApiError('Too large',413))).toBe('rejected');
 expect(classifyFailure(new ApiError('Sign in required',401))).toBe('signed-out');
 expect(classifyFailure(new ApiError('busy',503))).toBe('retry-later');
 for(const status of [408,429])expect(classifyFailure(new ApiError('Too much at once. Try again in a moment.',status))).toBe('retry-later');
 expect(classifyFailure(new TypeError('Failed to fetch'))).toBe('retry-later');
});
it('explains a stored refusal by its text when an older version left the code of an earlier one',()=>{
 const changed='This item changed on another device',list=(message:string)=>JSON.stringify([{code:'custom',path:[],message}]),entry=(error:string,code:string,params?:object)=>errorText({error,code,params});
 expect(entry(changed,'FAMILY_UNKNOWN')).toBe(changed);
 setLanguage('de');
 try{
  for(const stale of ['FAMILY_UNKNOWN','REFUSED_AS_TOO_LARGE','NO_LONGER_KNOWN'])expect(entry(changed,stale)).toBe('Dieser Eintrag wurde auf einem anderen Gerät geändert.');
  expect(entry(changed,'SETTLE_FIRST',{open:1})).toBe('Dieser Eintrag wurde auf einem anderen Gerät geändert.');
  // A text with values is not known by itself. Better in English than the wrong reason.
  expect(entry('Up to 12 photos each','FAMILY_UNKNOWN')).toBe('Up to 12 photos each');
  expect(entry('Up to 12 photos each','PHOTOS_LIMIT',{max:12})).toBe('Jeweils höchstens 12 Fotos.');
  // A refused form is stored as its list of issues.
  for(const code of ['LEG_ORDER','FAMILY_UNKNOWN'])expect(entry(list('Arrival must be after departure'),code)).toBe('Die Ankunft muss nach dem Start liegen.');
  expect(entry(list('Expected string'),'INVALID_INPUT')).toBe('Eine Angabe stimmt nicht. Prüfe deine Eingabe.');
 }finally{setLanguage('en');}
});
it.each([['the server','application/json','{"error":"Request body is too large"}'],['a proxy','text/html','<h1>413 Request Entity Too Large</h1>']])('parks a change that %s calls too large, instead of sending it for ever',async(_who,type,body)=>{
 vi.stubGlobal('fetch',async()=>new Response(body,{status:413,headers:{'content-type':type}}));
 try{
  const error=await api.command('trip',{mutationId:'m',entity:'shopping',action:'save',expectedVersion:0,value:{}}).catch(e=>e);
  expect(error).toMatchObject({status:413,message:'This is too large for the server to accept.'});expect(classifyFailure(error)).toBe('rejected');
  // In German also when it was stored, with a code or by a version that had none.
  setLanguage('de');for(const kept of [error,storedError(error),{error:error.message}])expect(errorText(kept)).toBe('Das ist zu groß. Der Server nimmt es nicht an.');
 }finally{setLanguage('en');vi.unstubAllGlobals();}
});
