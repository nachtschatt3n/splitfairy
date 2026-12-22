import {randomUUID} from 'node:crypto';
import {wiseLinkSchema,type WiseLink,type WiseLinkInput} from '../../../packages/domain/src/wise.js';
import type {User} from '../../../packages/domain/src/model.js';
import {InputError,type Store} from './store.js';

// Links are private to one member (docs/architecture/decisions/014-bank-links.md). Nothing here may notify a trip,
// write to it, or be counted: each of those would tell someone else that a link exists.
export const MAX_LINKS_PER_TRIP=2000,MAX_LINKS=20_000;
/** What one link takes in an answer, at most. */
const LINK_BYTES=500;
const COLUMNS='id,trip_id tripId,expense_id expenseId,reference,date,amount,currency';
const owner=(user:User)=>user.email.toLowerCase();

export function listLinks(store:Store,user:User):WiseLink[]{
 return store.db.prepare(`SELECT ${COLUMNS} FROM wise_links WHERE email=? ORDER BY date DESC,id`).all(owner(user)) as WiseLink[];
}
const count=(store:Store,user:User)=>(store.db.prepare('SELECT count(*) n FROM wise_links WHERE email=?').get(owner(user)) as {n:number}).n;
/** Bytes of the answer of `listLinks`, for its share of the server's memory. */
export const listSize=(store:Store,user:User)=>count(store,user)*LINK_BYTES;
export function readLink(body:unknown):WiseLinkInput{
 const parsed=wiseLinkSchema.safeParse(body);
 if(!parsed.success)throw new InputError('LINK_INVALID');
 return parsed.data;
}
export function saveLink(store:Store,user:User,body:unknown):WiseLink{
 const {tripId,expenseId,reference,date,amount,currency}=readLink(body),{db}=store;
 db.exec('BEGIN IMMEDIATE');
 try{
  const trip=store.getTrip(user,tripId);
  // Sending the same pair again answers with the link it made, so a retry after a timeout is safe.
  let link=db.prepare(`SELECT ${COLUMNS} FROM wise_links WHERE email=? AND trip_id=? AND expense_id=? AND reference=? AND date=? AND amount=? AND currency=?`)
   .get(owner(user),tripId,expenseId,reference,date,amount,currency) as WiseLink|undefined;
  if(!link){
   if(!trip.expenses.some(e=>e.id===expenseId&&e.status==='posted'))throw new InputError('LINK_EXPENSE');
   const {n}=db.prepare('SELECT count(*) n FROM wise_links WHERE email=? AND trip_id=?').get(owner(user),tripId) as {n:number};
   if(n>=MAX_LINKS_PER_TRIP)throw new InputError('LINKS_LIMIT',{max:MAX_LINKS_PER_TRIP});
   if(count(store,user)>=MAX_LINKS)throw new InputError('LINKS_TOTAL',{max:MAX_LINKS});
   link={id:randomUUID(),tripId,expenseId,reference,date,amount,currency};
   db.prepare('INSERT INTO wise_links(id,trip_id,email,expense_id,reference,date,amount,currency) VALUES(?,?,?,?,?,?,?,?)').run(link.id,tripId,owner(user),expenseId,reference,date,amount,currency);
  }
  db.exec('COMMIT');
  return link;
 }catch(error){db.exec('ROLLBACK');throw error;}
}
/** Says nothing about whether the link existed, or belongs to someone else. */
export function removeLink(store:Store,user:User,id:string){store.db.prepare('DELETE FROM wise_links WHERE id=? AND email=?').run(id,owner(user));}
