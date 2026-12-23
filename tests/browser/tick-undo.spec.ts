import {expect} from '@playwright/test';
import {test,type World} from './support/shared-device.js';

const LISTS={
 shopping:{path:'shop',row:'.shop-row',done:(w:World)=>w.get().shopping[0].done,version:(w:World)=>w.get().shopping[0].version,
  add:(w:World)=>w.other('shopping',{id:'milk',text:'Milk',eventId:null,buyerId:null,done:false})},
 packing:{path:'pack',row:'.pack-row',done:(w:World)=>w.get().gear![0].packed,version:(w:World)=>w.get().gear![0].version,
  add:(w:World)=>w.other('gear',{id:'milk',text:'Milk',quantity:1,familyId:'cedar',route:[],transportId:null,note:'',packed:false,visibility:'everyone'})},
};
for(const [name,list] of Object.entries(LISTS)){
 test(`a second tap undoes a slip before the first is answered (${name})`,async({page,world})=>{
  list.add(world);
  await world.open(list.path);
  const box=page.locator(list.row).filter({hasText:'Milk'}).getByRole('checkbox');
  world.state.delay=500;
  await box.click();await expect(box).toBeChecked();
  await page.waitForTimeout(250);
  await box.click();await expect(box).not.toBeChecked();
  await expect.poll(()=>list.version(world)).toBe(3);
  expect(list.done(world)).toBe(false);
  await page.waitForTimeout(2500);
  await expect(box).not.toBeChecked();
  await expect(page.locator('.toast')).toHaveCount(0);
  expect(world.state.refused).toEqual([]);
  // Back to what is being saved: nothing more to send.
  for(let i=0;i<3;i++)await box.click();
  await expect(box).toBeChecked();
  await expect.poll(()=>list.done(world)).toBe(true);
  await page.waitForTimeout(2500);
  await expect(box).toBeChecked();
  expect(list.version(world)).toBe(4);expect(world.state.refused).toEqual([]);
 });
 test(`a tick that is refused shows what is stored (${name})`,async({page,world})=>{
  list.add(world);
  await world.open(list.path);
  const box=page.locator(list.row).filter({hasText:'Milk'}).getByRole('checkbox');
  await expect(box).toBeVisible();
  // Someone else renames it. This page has not heard of it.
  const {version:_v,...item}={...(name==='shopping'?world.get().shopping[0]:world.get().gear![0])};
  world.other(name==='shopping'?'shopping':'gear',{...item,text:'Milk and cream'},1);
  world.state.delay=300;
  await box.click();await box.click();await box.click();
  await expect(page.locator('.toast')).toContainText('changed on another device');
  await expect(page.locator(list.row)).toContainText('Milk and cream');
  await expect(box).not.toBeChecked();
  expect(list.done(world)).toBe(false);
  // Now that the change is on screen, a tick is saved on top of it.
  await box.click();
  await expect.poll(()=>list.done(world)).toBe(true);
  expect(world.state.refused).toEqual([409]);
 });
}
