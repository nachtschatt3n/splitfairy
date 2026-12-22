import {expect,it} from 'vitest';
import {formatCurrency} from '../packages/domain/src/currency.js';
import {formatCurrency as onScreen} from '../apps/web/src/currency.js';
import {settleReminderEmail} from '../apps/server/src/mail.js';

const cases=[
 [3010,'EUR','€30.10'],[123456789,'EUR','€1,234,567.89'],[1,'EUR','€0.01'],[0,'EUR','€0.00'],[-500,'EUR','-€5.00'],
 [3010,'USD','$30.10'],[123456789,'USD','$1,234,567.89'],[-500,'USD','-$5.00'],
] as const;

it.each(cases)('formats %i cents in %s as %s',(cents,currency,text)=>{
 expect(formatCurrency(cents,currency)).toBe(text);
});

it('reads a trip without a stored currency as EUR',()=>{
 expect(formatCurrency(3010,undefined)).toBe('€30.10');
});

it.each(['EUR','USD'] as const)('writes the same %s amount in the reminder email as on screen',currency=>{
 const mail=settleReminderEmail({currency,tripName:'Algarve',family:'Rowan',owes:[{to:'Linden',amount:123410},{to:'Silva',amount:3010}],overdueDays:2,url:'https://trips.example'});
 const total=onScreen(126420,currency);
 expect(mail.subject).toBe(`Reminder: Rowan still owes ${total} for Algarve`);
 expect(mail.text).toContain(`still owes ${total}:\n- ${onScreen(123410,currency)} to Linden\n- ${onScreen(3010,currency)} to Silva\n`);
 for(const cents of [126420,123410,3010])expect(mail.html).toContain(onScreen(cents,currency));
});
