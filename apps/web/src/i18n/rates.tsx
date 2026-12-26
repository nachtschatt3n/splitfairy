import {messages} from './messages.js';

/** An exchange rate from Wise, offered beside a rate field. */
export const t=messages({
 fetch:'Get today’s rate from Wise',
 asking:'Asking Wise…',
 offer:(at:string,foreign:string,rate:string,own:string)=>`Wise, ${at}: 1 ${foreign} = ${rate} ${own}`,
 use:'Use this rate',
 failed:'Wise did not give a rate. Try again later, or type the rate.',
},{
 fetch:'Heutigen Kurs von Wise holen',
 asking:'Wise wird gefragt …',
 offer:(at,foreign,rate,own)=>`Wise, ${at}: 1 ${foreign} = ${rate} ${own}`,
 use:'Diesen Kurs übernehmen',
 failed:'Von Wise kam kein Kurs. Versuch es später noch einmal oder tipp den Kurs ein.',
});
