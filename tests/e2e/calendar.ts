/** Offset the calendar date in the chosen zone, even across a 23- or 25-hour day. */
export function iso(days:number,timeZone='Europe/Berlin',at=Date.now()){
 const day=new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).format(at);
 const date=new Date(day+'T00:00:00Z');
 date.setUTCDate(date.getUTCDate()+days);
 return date.toISOString().slice(0,10);
}
