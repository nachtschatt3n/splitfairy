import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  collectUsage, reportInputs, parseEstimate, parseUsage, readLedger, releaseReport, scorecard, summarize,
} from '../scripts/engineering/metrics.js';

const estimate = parseEstimate({ release: 'v0.16.9', hours: 2, workingDays: 1, tokens: 100 });

const first = {
  release: 'v0.16.9', feature: 'H04', lane: 'metrics', agent: 'worker',
  session: 'synthetic-1', parent: null, provider: 'example', model: 'test-model',
  start: '2026-01-01T10:00:00Z', end: '2026-01-01T11:00:00Z', status: 'completed',
  tokenScope: 'self', tokens: { input: 55, output: 25, cachedInput: 15, reasoning: 5 },
  reportedCost: { currency: 'USD', amount: 0.02 }, commit: 'aabbccd',
};

const second = {
  ...first,
  parent: { agent: 'worker', session: 'synthetic-1' },
  agent: 'child', session: 'synthetic-2', lane: 'review', feature: 'H09',
  start: '2026-01-01T10:30:00Z', end: '2026-01-01T11:30:00Z',
  tokens: null, reportedCost: null, status: 'blocked',
};

describe('engineering usage metrics', () => {
  it('deduplicates imported sessions and preserves the ledger on conflict', () => {
    const directory = mkdtempSync(join(tmpdir(), 'splitfairy-metrics-'));
    const ledger = join(directory, 'usage.json');
    try {
      expect(readLedger(ledger)).toEqual([]);
      expect(collectUsage(ledger, parseUsage(first))).toBe('added');
      expect(collectUsage(ledger, parseUsage(first))).toBe('duplicate');
      const original = readFileSync(ledger, 'utf8');
      expect(() => collectUsage(ledger, parseUsage({ ...first, tokens: null }))).toThrow(/conflict/i);
      expect(readFileSync(ledger, 'utf8')).toBe(original);
      expect(statSync(ledger).mode & 0o777).toBe(0o600);
      expect(readLedger(ledger)).toHaveLength(1);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('measures elapsed time and parallel effort separately with partial usage', () => {
    const records = [parseUsage(first), parseUsage(second), parseUsage(first)];
    const summary = summarize(estimate, records);
    expect(summary).toMatchObject({
      sessions: 2, elapsedHours: 1.5, effortHours: 2, meteredSessions: 1,
      knownTokens: 80, crossedThresholds: [50, 80],
    });
    const report = releaseReport(estimate, records);
    expect(report).toContain('80 across 1 of 2 recorded sessions');
    expect(report).toContain('Actual token total unavailable');
    expect(report).toContain('50%, 80%');
  });

  it('marks measurements unavailable without records and leaves evidence unverified', () => {
    const report = scorecard(estimate, []);
    expect(report).toContain('Actual token total unavailable');
    expect(report).toContain('Independent security review | Unverified');
    expect(report).toContain('Retrospective inputs');
  });

  it('uses the exact 50%, 80%, 100%, 125%, 150% thresholds', () => {
    for (const [tokens, thresholds] of [
      [49, []], [50, [50]], [79, [50]], [80, [50, 80]], [100, [50, 80, 100]],
      [125, [50, 80, 100, 125]], [150, [50, 80, 100, 125, 150]],
    ] as const) {
      const record = parseUsage({ ...first, tokens: { input: tokens, output: 0 } });
      expect(summarize(estimate, [record]).crossedThresholds).toEqual(thresholds);
    }
  });

  it('rejects invalid counts, timestamps, identifiers, unknown fields and inclusive scope', () => {
    for (const invalid of [
      { tokens: { input: 2, output: 0, cachedInput: 3 } },
      { tokens: { input: -1, output: 0 } },
      { start: first.end, end: first.start },
      { feature: '<img src=x>' },
      { prompt: 'synthetic input' },
      { tokenScope: 'including-children' },
    ]) {
      expect(() => parseUsage({ ...first, ...invalid })).toThrow();
    }
  });

  it('omits private session details and filters other releases', () => {
    const report = scorecard(estimate, [
      parseUsage(first),
      parseUsage({ ...second, release: 'v0.16.8' }),
    ]);
    expect(report).toContain('80 across 1 of 1 recorded sessions');
    expect(report).not.toContain('synthetic-1');
    expect(report).not.toContain('aabbccd');
    expect(report).not.toContain('test-model');
    expect(report).not.toContain('H09');
  });
});

it('requires explicit release estimates and counts cancelled retry sessions exactly once',()=>{
  expect(()=>reportInputs([])).toThrow()
  const retry=parseUsage({...first,status:'cancelled',session:'retry',retryOf:first.session})
  expect(summarize(estimate,[parseUsage(first),retry,retry])).toMatchObject({cancelledSessions:1,retrySessions:1})
})

it('recovers the ledger after a lock owner exits without removing the lock file',()=>{
  const directory=mkdtempSync(join(tmpdir(),'splitfairy-metrics-'))
  const ledger=join(directory,'usage.json')
  try {
    const abandoned=spawnSync('flock',[ledger+'.lock','sh','-c','kill -KILL $$'])
    expect(abandoned.status).toBe(137)
    expect(collectUsage(ledger,parseUsage(first))).toBe('added')
    expect(readLedger(ledger)).toEqual([parseUsage(first)])
  } finally { rmSync(directory,{recursive:true,force:true}) }
})
