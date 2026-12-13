import {afterEach,expect,it,vi} from 'vitest';
import {cachedLanguage,rememberLanguage,saveLanguage,selectPreference} from '../apps/web/src/language.js';
import {trustedKey} from '../apps/web/src/offline.js';
import {api} from '../apps/web/src/api.js';

afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});

it('ignores an untrusted cache and leaves a previous owner’s key untouched',()=>{
 const values=new Map<string,string>();
 vi.stubGlobal('localStorage',{getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>values.set(key,value),removeItem:(key:string)=>values.delete(key)});
 values.set(trustedKey,'a');
 rememberLanguage('a','de');
 expect(cachedLanguage('a')).toBe('de');
 values.set(trustedKey,'b');
 expect(cachedLanguage('a')).toBeNull();
 rememberLanguage('a','en');
 expect(cachedLanguage('b')).toBeNull();
 values.set(trustedKey,'a');
 expect(cachedLanguage('a')).toBe('de');
 rememberLanguage('a',null);
 expect(cachedLanguage('a')).toBeNull();
});
it('keeps an explicit temporary preference ahead of a cached default and out of a different account',()=>{
 expect(selectPreference(undefined,{choice:'en'},undefined,'de')).toBe('en');
 expect(selectPreference('de',{choice:'en'},'a',null)).toBe('de');
 expect(selectPreference(undefined,{choice:'en',owner:'a'},'b',null)).toBeNull();
 expect(selectPreference(undefined,{choice:'en',owner:'a'},undefined,null)).toBeNull();
});
it('rejects an account or language mismatch when saving a preference',async()=>{
 const profile={id:'a',name:'A',email:'a@example.test',admin:false};
 const save=vi.spyOn(api,'setLanguage');
 save.mockResolvedValueOnce({...profile,id:'b',language:'de'});
 await expect(saveLanguage('a','de')).rejects.toThrow();
 save.mockResolvedValueOnce(profile);
 await expect(saveLanguage('a','de')).rejects.toThrow();
 save.mockResolvedValueOnce(profile);
 await expect(saveLanguage('a',null)).resolves.toEqual(profile);
});
