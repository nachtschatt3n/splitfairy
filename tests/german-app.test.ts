import {afterEach,expect,it} from 'vitest';
import {setLanguage} from '../apps/web/src/language.js';
import {t as app} from '../apps/web/src/i18n/app.js';
import {t as people} from '../apps/web/src/i18n/people.js';

afterEach(()=>setLanguage('en'));
/** What a text says in each language. */
const both=(read:()=>string)=>{setLanguage('en');const en=read();setLanguage('de');return [en,read()];};

it('tells activity records in both languages and shows unknown ones as they are',()=>{
 expect(both(()=>app.activity('add expense'))).toEqual(['added an expense','hat eine Ausgabe hinzugefügt']);
 expect(both(()=>app.activity('save trip'))).toEqual(['updated the trip','hat die Reise gespeichert']);
 setLanguage('de');
 expect(app.activity('changed the normal split')).toBe('hat die übliche Aufteilung geändert');
 expect(app.activity('combined 3 receipt photos into one receipt')).toBe('hat 3 Fotos zu einem Beleg zusammengefügt');
 for(const unknown of ['add castle','constructor trip','add expense twice','weird'])expect(app.activity(unknown)).toBe(unknown);
 for(const action of ['add','save','delete'])for(const entity of ['family','person','event','shopping','gear','transport','stay','leg','expense','payment','trip','photo','file'])
  expect(app.activity(`${action} ${entity}`)).toMatch(/^hat .+ (hinzugefügt|gespeichert|entfernt)$/);
 for(const action of ['retry','manual','dismiss'])expect(app.activity(`${action} receipt`)).toMatch(/^hat einen Beleg /);
});
it('counts in whole sentences',()=>{
 expect(both(()=>app.today.overdue(1))).toEqual(['Settle up: overdue 1 day','Abrechnen: seit 1 Tag überfällig']);
 expect(both(()=>app.today.overdue(3))).toEqual(['Settle up: overdue 3 days','Abrechnen: seit 3 Tagen überfällig']);
 expect(both(()=>app.balances.stillOpen('Herbst','8.10.',1))).toEqual(['Herbst ended on 8.10. and 1 repayment is still open.','Herbst: Die Reise endete am 8.10., und 1 Rückzahlung ist noch offen.']);
 expect(both(()=>app.scan.someFailed(1,2))).toEqual(['1 receipt uploaded; 2 receipts could not be uploaded. Try them again.','1 Beleg hochgeladen; 2 Belege konnten nicht hochgeladen werden. Versuch es noch einmal.']);
 expect(both(()=>app.scan.uploaded(1))).toEqual(['1 receipt uploaded. The fairy is reading it; review it in Expenses shortly.','1 Beleg hochgeladen. Die Fee liest ihn gerade; gleich kannst du ihn unter „Ausgaben“ prüfen.']);
 expect(both(()=>app.scan.saved(2))).toEqual(['2 receipts saved on this device. They will upload when you reconnect.','2 Belege auf diesem Gerät gespeichert. Hochgeladen wird, sobald du wieder verbunden bist.']);
 expect(both(()=>people.trip.outside(1))).toEqual(['1 plan falls outside these dates. It stays on the trip; move it in the plan if needed.','1 Programmpunkt liegt außerhalb dieser Tage. Er bleibt auf der Reise; verschiebe ihn bei Bedarf im Plan.']);
 expect(both(()=>people.person.inExpenses('Mia',2))).toEqual(['Mia is part of 2 expenses, so they stay on the trip. Void or edit those to remove them.','Mia ist an 2 Ausgaben beteiligt und bleibt deshalb auf der Reise. Zum Entfernen musst du diese erst stornieren oder bearbeiten.']);
 expect(both(()=>people.sync.waiting(1))).toEqual(['1 change waiting','1 Änderung wartet']);
});
it('names a removed family in the right case',()=>{
 expect(both(()=>app.today.owes(undefined,undefined,'5 €'))).toEqual(['A family owes another family 5 €','Eine Familie schuldet einer anderen Familie 5 €']);
 expect(both(()=>app.grabbed(undefined,'Butter'))).toEqual(['Someone grabbed Butter','Jemand hat Butter besorgt']);
});
