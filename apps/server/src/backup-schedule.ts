const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'});
const hour=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Berlin',hour:'2-digit',hourCycle:'h23'});

// Berlin's 01:00 exists on both daylight saving transition days.
export function backupDue(now:Date,lastSuccess:string){
 const today=date.format(now);
 return Number(hour.format(now))>=1 && lastSuccess!==today ? today : null;
}
