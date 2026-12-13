import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,expect,it,vi} from 'vitest';
import {gearSchema,staySchema,type Trip} from '../packages/domain/src/model.js';
import {activate} from '../apps/web/src/i18n.js';
import {LegSheet,StayCard,TripOverview} from '../apps/web/src/journey.js';
import {StayFiles} from '../apps/web/src/stayfiles.js';
import {Packing} from '../apps/web/src/packing.js';

const stay=staySchema.parse({id:'s',name:'Car & {count}',from:'2026-03-01',to:'2026-03-02'});
const trip:Trip={
 id:'trip',name:'Trip',start:stay.from,end:stay.to,version:1,archived:false,currency:'USD',
 families:[],people:[],payments:[],stays:[stay],expenses:[],events:[],shopping:[],receipts:[],activity:[],
 files:[{id:'doc',stayId:'s',name:'Breakfast.pdf',authorId:'other',author:'Name',mime:'application/pdf',size:1572864,at:stay.from}],
};
afterEach(()=>{vi.unstubAllGlobals();activate('en');});

it('updates trip dates, plural forms and accessible labels while preserving literal names',()=>{
 const card=(to:string)=>renderToStaticMarkup(createElement(StayCard,{trip,stay:{...stay,to},mode:'checkin',day:stay.from,onEdit:()=>{}}));
 const overview=()=>renderToStaticMarkup(createElement(TripOverview,{trip,day:stay.from,onDay:()=>{}}));
 activate('de');
 expect(overview()).toContain('aria-label="Gesamte Reise"');
 expect(overview()).toMatch(/aria-label="So\.? 01.03.26 öffnen"/);
 expect(card(stay.to)).toContain('1 Nacht');
 expect(card(stay.to)).toContain('1 Datei');
 expect(card('2026-03-03')).toContain('2 Nächte');
 expect(card(stay.to)).toContain('aria-label="Car &amp; {count} bearbeiten"');
 activate('en');
 expect(card(stay.to)).toContain('1 night');
 expect(card(stay.to)).toContain('aria-label="Edit Car &amp; {count}"');
 expect(overview()).toContain('aria-label="Open Sun 01.03.26"');
});

it('localizes a travel destination without changing option values',()=>{
 activate('de');
 vi.stubGlobal('document',{activeElement:null});
 const form=renderToStaticMarkup(createElement(LegSheet,{trip,day:stay.from,save:async()=>true,remove:async()=>true,busy:false,onClose:()=>{}}));
 expect(form).toContain('Nach<input');
 expect(form).toContain('value="plane">Flugzeug');
 expect(form).toContain('Etappe hinzufügen');
});

it('localizes attachments without translating filenames or changing removal permissions',()=>{
 const files=(organizer:boolean)=>renderToStaticMarkup(createElement(StayFiles,{trip,stay,userId:'viewer',organizer,onChanged:async()=>{}}));
 activate('de');
 expect(files(false)).toContain('Breakfast.pdf');
 expect(files(false)).toContain('1,5 MB');
 expect(files(false)).not.toContain('Breakfast.pdf entfernen');
 expect(files(true)).toContain('aria-label="Breakfast.pdf entfernen"');
 activate('en');
 expect(files(false)).toContain('1.5 MB');
 expect(files(false)).not.toContain('Remove Breakfast.pdf');
});

it('uses packing terminology for private items and keeps item names intact',()=>{
 const gear=[gearSchema.parse({id:'gear',text:'Car',familyId:'f',packed:true,visibility:'family'})];
 const families=[{id:'f',name:'Trip',version:1}];
 const pack=()=>renderToStaticMarkup(createElement(Packing,{trip:{...trip,families,gear},user:null,save:async()=>true,remove:async()=>true,busy:false}));
 activate('de');
 expect(pack()).toContain('aria-label="Eintrag hinzufügen"');
 expect(pack()).toContain('aria-label="Nur für deine Familie sichtbar"');
 expect(pack()).toContain('aria-label="Eingepackt: Car"');
 expect(pack()).toContain('aria-label="1 von 1 eingepackt"');
 activate('en');
 expect(pack()).toContain('aria-label="Packed: Car"');
 expect(pack()).toContain('aria-label="Only your family sees this"');
});
