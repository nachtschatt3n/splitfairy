import assert from 'node:assert/strict';
import { describe, expect, it } from 'vitest';
import { allocateExpense, balances, settle, splitWeighted } from '../packages/domain/src/accounting.js';

const seed = 0x28a691d3;
const cases = Number(process.env.FINANCIAL_CASES ?? 10_000);
if (cases !== 10_000 && cases !== 100_000) throw new Error('FINANCIAL_CASES must be 10000 or 100000');

function seededRandom(initial: number) {
  let state = initial;
  return (exclusiveMax: number) => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) % exclusiveMax;
  };
}

function sum(values: number[]) {
  return values.reduce((total, amount) => total + amount, 0);
}

function exactShares(amount: number, weights: number[]) {
  const magnitude = BigInt(Math.abs(amount));
  const denominator = BigInt(sum(weights));
  const numerators = weights.map(weight => magnitude * BigInt(weight));
  const shares = numerators.map(value => Number(value / denominator));
  const order = numerators.map((value, index) => ({ index, remainder: value % denominator }));
  order.sort((a, b) => a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1);
  for (const { index } of order.slice(0, Math.abs(amount) - sum(shares))) shares[index] += 1;
  return shares.map(share => share * Math.sign(amount));
}

function minimumTransfers(input: number[]) {
  const amounts = input.filter(amount => amount !== 0);
  assert.ok(amounts.length <= 8);
  const subsets = 1 << amounts.length;
  const sums = new Int32Array(subsets);
  const groups = new Uint8Array(subsets);
  // A connected component needs at least k-1 transfers for k wallets and has zero net balance.
  // Partitioning into the most zero-sum components attains that bound.
  for (let mask = 1; mask < subsets; mask++) {
    const first = mask & -mask;
    sums[mask] = sums[mask ^ first] + amounts[31 - Math.clz32(first)];
    if (sums[mask] !== 0) continue;
    groups[mask] = 1;
    for (let rest = (mask - 1) & mask; rest; rest = (rest - 1) & mask) {
      if ((rest & first) === 0 && sums[rest] === 0) {
        groups[mask] = Math.max(groups[mask], groups[rest] + groups[mask ^ rest]);
      }
    }
  }
  return amounts.length - groups[subsets - 1];
}

describe('independent financial reference cases', () => {
  it('gives mathematically tied decimal shares their leftover cent in input order', () => {
    const weights = [{ id: 'first', weight: 0.3 }, { id: 'second', weight: 0.1 }];
    expect(splitWeighted(2, weights)).toEqual({ first: 2, second: 0 });
    expect(splitWeighted(-2, weights)).toEqual({ first: -2, second: -0 });
  });

  it('uses the same proportions for weights in scientific notation', () => {
    const weights = [{ id: 'first', weight: 5e-324 }, { id: 'second', weight: 1e-323 }];
    expect(splitWeighted(3, weights)).toEqual({ first: 1, second: 2 });
  });

  it.each(['EUR', 'USD'])('reconciles the same 13,000-cent ledger fixture in %s', () => {
    const families = ['A', 'B', 'C'];
    const weights = [1, 1, 0.5, 1, 1, 0.5, 0.5, 1, 0];
    const people = ['A', 'A', 'A', 'B', 'B', 'B', 'B', 'C', 'C']
      .map((familyId, index) => ({ id: `person-${index}`, familyId, weight: weights[index] }));
    const expense = { total: 13000, payers: [{ familyId: 'A', amount: 13000 }],
      splits: [{ amount: 13000, weights: people }] };
    const allocations = allocateExpense(expense, people);
    const owed = families.map(family => sum(allocations.filter(row => row.familyId === family).map(row => row.amount)));
    expect(owed).toEqual([5000, 6000, 2000]);
    const net = balances(families, [{ ...expense, allocations }], []);
    expect(net).toEqual({ A: 8000, B: -6000, C: -2000 });
    expect(settle(net)).toEqual({ optimal: true, transfers: [
      { from: 'B', to: 'A', amount: 6000 },
      { from: 'C', to: 'A', amount: 2000 },
    ] });
  });

  it(`reconciles ${cases.toLocaleString('en-US')} seeded mixed ledgers against exact references`, () => {
    const random = seededRandom(seed);
    for (let round = 0; round < cases; round++) {
      try {
        const people = Array.from({ length: 2 + random(7) }, (_, index) => ({
          id: `person-${index}`, familyId: `family-${index}`,
        }));
        const families = people.map(person => person.familyId);
        const units = people.map((_, index) => index === 0 ? 1 + random(100_000) : random(100_001));
        const weighted = people.map(({ id }, index) => ({ id, weight: units[index] / 1_000 }));
        const total = (random(2) ? 1 : -1) * (round % 127 ? random(10_001) : 99_998_000);
        const sign = Math.sign(total);
        const firstPaid = sign * random(Math.abs(total) + 1);
        const adjustment = sign * random(Math.abs(total) + 1);
        const firstFixed = sign * random(Math.abs(total - adjustment) + 1);
        const amount = total - adjustment;
        const remainder = amount - firstFixed;
        const payers = [
          { familyId: families[0], amount: firstPaid },
          { familyId: families[1], amount: total - firstPaid },
        ];
        const shares = exactShares(remainder, units);
        const actualShares = splitWeighted(remainder, weighted);
        assert.equal(sum(Object.values(actualShares)), remainder || 0);
        people.forEach(({ id }, index) => assert.ok(actualShares[id] === shares[index]));
        const allocations = allocateExpense({ total, payers, splits: [
          { amount, weights: weighted, personFixed: [{ personId: people[0].id, amount: firstFixed }] },
          { amount: adjustment, weights: [], fixed: [{ familyId: families[1], amount: adjustment }] },
        ] }, people);
        assert.equal(sum(allocations.map(row => row.amount)), total || 0);
        const payment = { from: families[1], to: families[0], amount: 1 + random(1000) };
        const net = balances(families, [{ total, payers, allocations }], [payment]);
        const expected = shares.map(share => 0 - share);
        expected[0] += firstPaid - firstFixed - payment.amount;
        expected[1] += total - firstPaid - adjustment + payment.amount;
        assert.deepEqual(Object.values(net), expected);
        assert.equal(sum(Object.values(net)), 0);
        const result = settle(net);
        assert.equal(result.optimal, true);
        assert.equal(result.transfers.length, minimumTransfers(expected));
        const after = { ...net };
        for (const { from, to, amount: cents } of result.transfers) {
          assert.ok(Number.isSafeInteger(cents) && cents > 0 && from !== to);
          after[from] += cents;
          after[to] -= cents;
        }
        assert.ok(Object.values(after).every(balance => balance === 0));
      } catch (error) {
        throw new Error(`Seed 0x${seed.toString(16)}, case ${round}`, { cause: error });
      }
    }
  }, 30_000);
});
