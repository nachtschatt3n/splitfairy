import type {Allocation} from './model.js';
import {CodedError} from './errors.js';

export type Weighted = {id:string;weight:number};
export type Transfer = {from:string;to:string;amount:number};
const maxEntry = 100_000_000;
const validCents = (n:number) => Number.isSafeInteger(n) && Math.abs(n) <= maxEntry;

function decimalWeight(weight: number) {
  const [mantissa, exponent = '0'] = weight.toString().split('e');
  const [whole, fraction = ''] = mantissa.split('.');
  return { digits: BigInt(whole + fraction), places: fraction.length - Number(exponent) };
}

export function splitWeighted(total:number,people:Weighted[]):Record<string,number>{
  if(!validCents(total) || !people.length || new Set(people.map(p=>p.id)).size!==people.length || people.some(p=>!p.id || !Number.isFinite(p.weight) || p.weight<0 || p.weight>100)) throw new CodedError('SPLIT_WEIGHTS');
  // Use a common decimal scale so mathematically tied remainders stay tied.
  const decimal = people.map(person => decimalWeight(person.weight));
  const scale = decimal.reduce((max, weight) => Math.max(max, weight.places), 0);
  const scaled = decimal.map(weight => weight.digits * 10n ** BigInt(scale - weight.places));
  const weight = scaled.reduce((sum, value) => sum + value, 0n);
  if (weight === 0n) throw new CodedError('SPLIT_NO_WEIGHT');
  const absolute = Math.abs(total);
  const cents = BigInt(absolute);
  const rows = people.map(({ id }, index) => {
    const numerator = cents * scaled[index];
    return { id, index, amount: Number(numerator / weight), remainder: numerator % weight };
  });
  const remaining = absolute - rows.reduce((sum, row) => sum + row.amount, 0);
  const ranked = [...rows].sort((a, b) => {
    if (a.remainder === b.remainder) return a.index - b.index;
    return a.remainder > b.remainder ? -1 : 1;
  });
  for (const row of ranked.slice(0, remaining)) row.amount++;
  return Object.fromEntries(rows.map(row => [row.id, Math.sign(total) * row.amount]));
}

export function allocateExpense(expense:{total:number;payers:{familyId:string;amount:number}[];splits:{amount:number;weights:Weighted[];fixed?:{familyId:string;amount:number}[];personFixed?:{personId:string;amount:number}[]}[]},people:{id:string;familyId:string}[]):Allocation[]{
  if(!validCents(expense.total) || !expense.payers.length || expense.payers.some(p=>!validCents(p.amount) || !p.familyId) || expense.payers.reduce((n,p)=>n+p.amount,0)!==expense.total) throw new CodedError('PAYERS_MISMATCH');
  if(expense.splits.reduce((n,s)=>n+s.amount,0)!==expense.total) throw new CodedError('SPLITS_MISMATCH');
  const byId=new Map(people.map(p=>[p.id,p]));
  const allocations:Allocation[]=[];
  for(const split of expense.splits){
    if(!validCents(split.amount)) throw new CodedError('SPLIT_AMOUNT');
    // Fixed amounts (per family or per person, e.g. exact amounts or adjustments) come first; weights share the rest.
    const fixed=split.fixed??[],personFixed=split.personFixed??[];
    if([...fixed,...personFixed].some(f=>!validCents(f.amount) || (f.amount!==0 && Math.sign(f.amount)!==Math.sign(split.amount)))) throw new CodedError('FIXED_AMOUNT');
    const remainder=split.amount-fixed.reduce((n,f)=>n+f.amount,0)-personFixed.reduce((n,f)=>n+f.amount,0);
    if(Math.sign(remainder)!==Math.sign(split.amount) && remainder!==0) throw new CodedError('FIXED_EXCEEDS');
    if(remainder){
      for(const [id,amount] of Object.entries(splitWeighted(remainder,split.weights))){const person=byId.get(id);if(!person) throw new CodedError('PARTICIPANT_UNKNOWN');allocations.push({personId:id,familyId:person.familyId,amount});}
    }
    for(const f of fixed) if(f.amount) allocations.push({personId:null,familyId:f.familyId,amount:f.amount});
    for(const f of personFixed) if(f.amount){const person=byId.get(f.personId);if(!person) throw new CodedError('PARTICIPANT_UNKNOWN');allocations.push({personId:f.personId,familyId:person.familyId,amount:f.amount});}
  }
  return allocations;
}

export function balances(families:string[],expenses:{total:number;payers:{familyId:string;amount:number}[];allocations:Allocation[]}[],payments:{from:string;to:string;amount:number}[]):Record<string,number>{
  const out:Record<string,number>=Object.fromEntries(families.map(f=>[f,0]));
  if(new Set(families).size!==families.length||families.some(id=>!id))throw new CodedError('FAMILIES_INVALID');
  const add=(id:string,value:number)=>{
    if(!Object.hasOwn(out,id))throw new CodedError('FAMILY_UNKNOWN');
    if(!validCents(value)||!Number.isSafeInteger(out[id]+value))throw new CodedError('LEDGER_AMOUNT');
    out[id]+=value;
  };
  for(const expense of expenses){
    if(!validCents(expense.total)||!expense.payers.length||!Array.isArray(expense.allocations))throw new CodedError('LEDGER_ALLOCATIONS');
    if(expense.payers.reduce((n,p)=>n+p.amount,0)!==expense.total || expense.allocations.reduce((n,a)=>n+a.amount,0)!==expense.total) throw new CodedError('LEDGER_UNBALANCED');
    for(const payer of expense.payers) add(payer.familyId,payer.amount);
    for(const allocation of expense.allocations) add(allocation.familyId,-allocation.amount);
  }
  for(const payment of payments){if(!validCents(payment.amount) || payment.amount<=0 || payment.from===payment.to) throw new CodedError('PAYMENT_INVALID');add(payment.from,payment.amount);add(payment.to,-payment.amount);}
  return out;
}

function greedy(input:Record<string,number>):Transfer[]{
  const debtors=Object.entries(input).filter(([,n])=>n<0).map(([id,n])=>({id,amount:-n})).sort((a,b)=>b.amount-a.amount||a.id.localeCompare(b.id));
  const creditors=Object.entries(input).filter(([,n])=>n>0).map(([id,n])=>({id,amount:n})).sort((a,b)=>b.amount-a.amount||a.id.localeCompare(b.id));
  const transfers:Transfer[]=[];let i=0,j=0;
  while(i<debtors.length&&j<creditors.length){const amount=Math.min(debtors[i].amount,creditors[j].amount);transfers.push({from:debtors[i].id,to:creditors[j].id,amount});debtors[i].amount-=amount;creditors[j].amount-=amount;if(!debtors[i].amount)i++;if(!creditors[j].amount)j++;}
  return transfers;
}

export function settle(input:Record<string,number>):{transfers:Transfer[];optimal:boolean}{
  const entries=Object.entries(input).filter(([,n])=>n!==0);
  if(entries.some(([,n])=>!Number.isSafeInteger(n)) || entries.reduce((n,[,v])=>n+v,0)!==0) throw new CodedError('BALANCES_UNBALANCED');
  // The payment limit applies per transfer. Aggregated family balances can be larger.
  if(entries.some(([,n])=>Math.abs(n)>maxEntry)){
    const transfers:Transfer[]=[];
    for(const transfer of greedy(input)){
      let remaining=transfer.amount;
      while(remaining>0){
        const amount=Math.min(remaining,maxEntry);
        transfers.push({...transfer,amount});
        remaining-=amount;
      }
    }
    return {transfers,optimal:false};
  }
  if(entries.length>15) return {transfers:greedy(input),optimal:false};
  let best=greedy(input);
  const names=entries.map(([id])=>id);
  const amounts=entries.map(([,v])=>v);
  const path:Transfer[]=[];
  // Exhaustive search is exponential; past this many steps return the best plan found so far, labeled non-minimal.
  let budget=200_000,exhausted=false;
  function visit(start:number){
    if(--budget<0){exhausted=true;return;}
    while(start<amounts.length && amounts[start]===0) start++;
    if(start===amounts.length){if(path.length<best.length)best=[...path];return;}
    if(path.length>=best.length) return;
    const seen=new Set<number>();
    for(let i=start+1;i<amounts.length;i++){
      if(amounts[start]*amounts[i]>=0 || seen.has(amounts[i])) continue;
      seen.add(amounts[i]);const before=amounts[i];const amount=Math.abs(amounts[start]);
      if(amount>maxEntry)continue;
      const from=amounts[start]<0?names[start]:names[i];const to=amounts[start]>0?names[start]:names[i];
      amounts[i]+=amounts[start];path.push({from,to,amount});visit(start+1);path.pop();amounts[i]=before;
      if(before+amounts[start]===0) break;
    }
  }
  visit(0);
  return {transfers:best,optimal:!exhausted};
}
