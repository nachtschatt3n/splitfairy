import {DatabaseSync} from 'node:sqlite';

/** A separate empty database keeps this lock independent of real API transactions.
 * SQLite releases the owning process's reservation even when the worker is killed. */
export async function withLock<T>(path:string,work:()=>Promise<T>,timeout=30_000):Promise<T>{
 const db=new DatabaseSync(path,{timeout});
 try{
  db.exec('BEGIN IMMEDIATE');
  return await work();
 }finally{db.close();}
}
