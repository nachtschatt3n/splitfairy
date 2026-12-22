import {test,expect} from '@playwright/test';
test('edits made offline are kept on the device and replay in order on reconnect',async({page,context})=>{
 const user={id:'u',name:'Andrea',email:'andrea@example.com',admin:true};
 const trip:any={id:'t',name:'Summer in Liguria',start:'2026-10-01',end:'2026-10-05',version:1,archived:false,families:[],people:[],events:[],shopping:[],expenses:[],payments:[],receipts:[],activity:[]};
 const received:string[]=[];let online=true;
 await page.route('**/api/v1/**',async route=>{
  if(!online){await route.abort('internetdisconnected');return;}
  const path=new URL(route.request().url()).pathname,method=route.request().method();
  let data:any={ok:true};
  if(path.endsWith('/me'))data=user;
  else if(path.endsWith('/trips')&&method==='GET')data=[{id:'t',name:trip.name,start:trip.start,end:trip.end,archived:false}];
  else if(path.endsWith('/trips/t'))data={trip,role:'organizer',members:[]};
  else if(path.endsWith('/commands')){
   const c=route.request().postDataJSON();received.push(`${c.entity}:${c.value.name}`);
   if(c.entity==='person'&&!trip.families.some((f:any)=>f.id===c.value.familyId)){await route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({error:'Unknown family'})});return;}
   (c.entity==='family'?trip.families:trip.people).push({...c.value,version:1});trip.version++;data={trip,role:'organizer'};
  }
  await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
 });
 await page.addInitScript(()=>localStorage.setItem('splitfairy-personal-device','u'));
 await page.goto('/trips/t');
 await expect(page.getByText("Here's what's happening in Summer in Liguria.")).toBeVisible();
 await page.getByRole('button',{name:'People & settings'}).click();
 await expect(page.getByText('All synced')).toBeVisible();
 online=false;await context.setOffline(true);
 await page.evaluate(()=>window.dispatchEvent(new Event('offline')));
 await page.getByRole('button',{name:'Add family',exact:true}).click();
 await page.getByRole('dialog').getByLabel('Family name').fill('Rossi');
 await page.getByRole('dialog').getByRole('button',{name:'Add family'}).click();
 await expect(page.getByText('Saved on this device')).toBeVisible();
 await expect(page.locator('.family-title strong',{hasText:'Rossi'})).toBeVisible();
 await page.getByRole('button',{name:'Add person to Rossi'}).click();
 await page.getByRole('dialog').getByLabel('Name').fill('Luca');
 await page.getByRole('dialog').getByRole('button',{name:'Add person'}).click();
 await expect(page.getByRole('button',{name:'Edit Luca'})).toBeVisible();
 expect(received).toEqual([]);
 online=true;await context.setOffline(false);
 await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 await expect.poll(()=>received).toEqual(['family:Rossi','person:Luca']);
 await expect(page.getByText('All synced')).toBeVisible();
 expect(trip.people.map((p:any)=>p.name)).toEqual(['Luca']);
});
test('a change the server has no room for yet stays queued and is sent again unchanged',async({page})=>{
 const user={id:'u',name:'Andrea',email:'andrea@example.com',admin:true};
 const trip:any={id:'t',name:'Summer in Liguria',start:'2026-10-01',end:'2026-10-05',version:1,archived:false,families:[],people:[],events:[],shopping:[],expenses:[],payments:[],receipts:[],activity:[]};
 const received:any[]=[],busy=[{status:429,contentType:'application/json',body:JSON.stringify({error:'Too much at once. Try again in a moment.'})},{status:408,body:''}];
 await page.route('**/api/v1/**',async route=>{
  const path=new URL(route.request().url()).pathname;let data:any={ok:true};
  if(path.endsWith('/me'))data=user;
  else if(path.endsWith('/trips'))data=[{id:'t',name:trip.name,start:trip.start,end:trip.end,archived:false}];
  else if(path.endsWith('/trips/t'))data={trip,role:'organizer',members:[]};
  else if(path.endsWith('/commands')){
   const c=route.request().postDataJSON();received.push(c);
   const refusal=busy.shift();if(refusal){await route.fulfill(refusal);return;}
   trip.families.push({...c.value,version:1});trip.version++;data={trip,role:'organizer'};
  }
  await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
 });
 await page.addInitScript(()=>localStorage.setItem('splitfairy-personal-device','u'));
 await page.goto('/trips/t');
 await page.getByRole('button',{name:'People & settings'}).click();
 await expect(page.getByText('All synced')).toBeVisible();
 await page.getByRole('button',{name:'Add family',exact:true}).click();
 await page.getByRole('dialog').getByLabel('Family name').fill('Rossi');
 await page.getByRole('dialog').getByRole('button',{name:'Add family'}).click();
 for(let sent=1;sent<=2;sent++){
  await expect.poll(()=>received.length).toBe(sent);
  await expect(page.locator('.family-title strong',{hasText:'Rossi'})).toBeVisible();
  await expect(page.getByText('All synced')).toBeHidden();
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 }
 await expect(page.getByText('All synced')).toBeVisible();
 expect(received).toHaveLength(3);expect(received[1]).toEqual(received[0]);expect(received[2]).toEqual(received[0]);
 expect(trip.families.map((f:any)=>f.name)).toEqual(['Rossi']);
});
