import {createCipheriv,createDecipheriv,hkdfSync,randomBytes} from 'node:crypto';
import {chmodSync,closeSync,openSync} from 'node:fs';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {KeyError} from './wise-fetch.js';

/** Beside the main database, so that Splitfairy's own backups and exports never contain a key. */
export const KEY_FILE='wise-keys.sqlite';
export const keyShape=/^[A-Za-z0-9._-]{20,4096}$/;
type Opened={key:string;profile:number};

/** One encrypted Wise key per account. A row opens only for the account it was made for, and only with the secret of this installation. */
export class WiseKeys{
 private db:DatabaseSync;private secret:Buffer;
 constructor(dataDir:string,secret:string){
  if(secret.length<32)throw new Error('WISE_KEY_SECRET must have 32 characters or more');
  const file=join(dataDir,KEY_FILE);
  closeSync(openSync(file,'a',0o600));chmodSync(file,0o600);
  this.db=new DatabaseSync(file);
  // Without a second file beside it, and with removed keys overwritten.
  this.db.exec('PRAGMA journal_mode=DELETE;PRAGMA secure_delete=ON;PRAGMA busy_timeout=5000;CREATE TABLE IF NOT EXISTS wise_keys(user_id TEXT PRIMARY KEY,sealed BLOB NOT NULL,saved_on TEXT NOT NULL)');
  this.secret=Buffer.from(hkdfSync('sha256',secret,'splitfairy','wise-key:v1',32));
 }
 savedOn(user:string):string|null{return (this.db.prepare('SELECT saved_on FROM wise_keys WHERE user_id=?').get(user) as {saved_on:string}|undefined)?.saved_on??null;}
 save(user:string,opened:Opened,day:string){
  const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',this.secret,nonce).setAAD(Buffer.from(`wise-key:v1:${user}`));
  const sealed=Buffer.concat([nonce,cipher.update(JSON.stringify(opened),'utf8'),cipher.final(),cipher.getAuthTag()]);
  this.db.prepare('INSERT INTO wise_keys VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET sealed=excluded.sealed,saved_on=excluded.saved_on').run(user,sealed,day);
 }
 open(user:string):Opened{
  const row=this.db.prepare('SELECT sealed FROM wise_keys WHERE user_id=?').get(user) as {sealed:Uint8Array}|undefined;
  if(!row)throw new KeyError('KEY_MISSING');
  try{
   const sealed=Buffer.from(row.sealed),decipher=createDecipheriv('aes-256-gcm',this.secret,sealed.subarray(0,12)).setAAD(Buffer.from(`wise-key:v1:${user}`)).setAuthTag(sealed.subarray(-16));
   return JSON.parse(Buffer.concat([decipher.update(sealed.subarray(12,-16)),decipher.final()]).toString('utf8')) as Opened;
  }catch{throw new KeyError('KEY_UNREADABLE');}
 }
 remove(user:string){this.db.prepare('DELETE FROM wise_keys WHERE user_id=?').run(user);}
 /** Keys of accounts that may no longer have one, such as a former administrator. */
 keepOnly(users:string[]){this.db.prepare(`DELETE FROM wise_keys WHERE user_id NOT IN (${users.map(()=>'?').join(',')||"''"})`).run(...users);}
 close(){this.db.close();}
}
/** At most `max` tries in a quarter of an hour for one account, whatever address they come from. */
export function tries(max:number,now:()=>number=Date.now){
 const made=new Map<string,number[]>();
 return (user:string)=>{
  const since=now()-15*60_000,recent=(made.get(user)??[]).filter(at=>at>since);
  if(recent.length>=max)throw new KeyError('KEY_BUSY',{minutes:Math.max(1,Math.ceil((recent[0]-since)/60_000))});
  made.set(user,[...recent,now()]);
 };
}
