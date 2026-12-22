import {messages} from './messages.js';

/** Only German shows these (see amount.tsx); English is here to complete the pair. */
export const t=messages({
 understood:(amount:string)=>`Understood: ${amount}`,
 unclear:(typed:string,whole:string,amount:string)=>`“${typed}” is unclear. Write ${whole} for ${amount}; cents have at most two digits.`,
},{
 understood:amount=>`Verstanden: ${amount}`,
 unclear:(typed,whole,amount)=>`„${typed}“ ist nicht eindeutig. Schreib ${whole} für ${amount}; Cent haben höchstens zwei Stellen.`,
});
