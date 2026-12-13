import { randomUUID } from 'node:crypto';
import {
  mkdirSync, readFileSync, renameSync, closeSync, openSync, rmSync, writeFileSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname } from 'node:path';
import { z } from 'zod';

export const defaultLedger = process.env.SF_USAGE_LEDGER || 'data/engineering/usage.json';
const thresholds = [50, 80, 100, 125, 150];
const millisecondsPerHour = 3_600_000;

const identifier = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/);
const release = z.string().regex(/^v\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/).max(64);
const count = z.number().int().nonnegative();
const tokens = z.strictObject({
  input: count,
  output: count,
  cachedInput: count.optional(),
  reasoning: count.optional(),
}).refine(
  (value) => (value.cachedInput ?? 0) <= value.input
    && (value.reasoning ?? 0) <= value.output
    && Number.isSafeInteger(value.input + value.output),
  { message: 'Token subsets and total must fit the input and output counts' },
);

const usageSchema = z.strictObject({
  release,
  feature: identifier,
  lane: identifier,
  agent: identifier,
  session: identifier,
  retryOf: identifier.optional(),
  parent: z.strictObject({ agent: identifier, session: identifier }).nullable(),
  provider: identifier,
  model: identifier,
  start: z.iso.datetime(),
  end: z.iso.datetime(),
  status: z.enum(['completed', 'failed', 'blocked', 'cancelled']),
  tokenScope: z.literal('self'),
  tokens: tokens.nullable(),
  reportedCost: z.strictObject({
    currency: z.string().regex(/^[A-Z]{3}$/),
    amount: z.number().finite().nonnegative(),
  }).nullable(),
  commit: z.string().regex(/^[a-f0-9]{7,64}$/).nullable(),
}).refine(
  (record) => Date.parse(record.end) >= Date.parse(record.start)
    && record.parent?.session !== record.session && record.retryOf !== record.session,
  { message: 'End must be on or after start and parent must be a different session' },
);

const estimateSchema = z.strictObject({
  release,
  hours: z.number().finite().positive(),
  workingDays: z.number().finite().positive(),
  tokens: count.positive(),
});

type Usage = z.infer<typeof usageSchema>;
type Estimate = z.infer<typeof estimateSchema>;

function parse<T>(schema: z.ZodType<T>, value: unknown, label: string): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    const fields = [...new Set(result.error.issues.map((issue) => issue.path.join('.') || 'record'))];
    throw new Error(`Invalid ${label} (${fields.join(', ')})`);
  }
  return result.data;
}

export const parseUsage = (value: unknown) => parse(usageSchema, value, 'usage record');
export const parseEstimate = (value: unknown) => parse(estimateSchema, value, 'release estimate');

export function readJson(path: string): unknown {
  const contents = readFileSync(path, 'utf8');
  try {
    return JSON.parse(contents);
  } catch {
    throw new Error('Invalid JSON');
  }
}

function sessionKey(record: Usage): string {
  return `${record.provider}:${record.session}`;
}

function uniqueSessions(records: Usage[]): Usage[] {
  const bySession = new Map<string, Usage>();
  for (const record of records) {
    const key = sessionKey(record);
    const previous = bySession.get(key);
    if (previous && JSON.stringify(previous) !== JSON.stringify(record)) {
      throw new Error('Conflicting records for the same provider and session');
    }
    bySession.set(key, record);
  }
  return [...bySession.values()];
}

export function readLedger(path: string): Usage[] {
  let value: unknown;
  try {
    value = readJson(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  return uniqueSessions(parse(z.array(usageSchema), value, 'usage ledger'));
}

export function collectUsage(path: string, record: Usage): 'added' | 'duplicate' {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  // flock on an inherited descriptor survives the helper and expires when
  // this process closes the descriptor, even after an interrupted import.
  const lock = openSync(path + '.lock', 'a', 0o600);
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    const result = spawnSync('flock', ['-w', '2', '3'], { stdio: ['ignore', 'ignore', 'ignore', lock] });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error('Ledger busy or locking unavailable');
    const existing = readLedger(path);
    const next = uniqueSessions([...existing, record]);
    if (next.length === existing.length) return 'duplicate';
    writeFileSync(temporary, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
    renameSync(temporary, path);
    return 'added';
  } finally {
    closeSync(lock);
    rmSync(temporary, { force: true });
  }
}

export function summarize(estimate: Estimate, ledger: Usage[]) {
  const records = uniqueSessions(ledger).filter((record) => record.release === estimate.release);
  let firstStart = Infinity;
  let lastEnd = -Infinity;
  let effort = 0;
  let blockedSessions = 0;
  let failedSessions = 0;
  let meteredSessions = 0;
  let knownTokens = 0;
  let costReports = 0;
  const costs = new Map<string, number>();
  for (const record of records) {
    const start = Date.parse(record.start);
    const end = Date.parse(record.end);
    firstStart = Math.min(firstStart, start);
    lastEnd = Math.max(lastEnd, end);
    effort += end - start;
    if (record.status === 'blocked') blockedSessions += 1;
    if (record.status === 'failed') failedSessions += 1;
    if (record.tokens) {
      meteredSessions += 1;
      knownTokens += record.tokens.input + record.tokens.output;
    }
    if (record.reportedCost) {
      const { amount, currency } = record.reportedCost;
      costs.set(currency, (costs.get(currency) ?? 0) + amount);
      costReports += 1;
    }
  }
  if (!Number.isSafeInteger(knownTokens) || [...costs.values()].some((cost) => !Number.isFinite(cost))) {
    throw new Error('Usage ledger totals are out of range');
  }
  return {
    sessions: records.length,
    cancelledSessions: records.filter(record => record.status === 'cancelled').length,
    retrySessions: records.filter(record => record.retryOf).length,
    blockedSessions,
    failedSessions,
    elapsedHours: records.length ? (lastEnd - firstStart) / millisecondsPerHour : null,
    effortHours: records.length ? effort / millisecondsPerHour : null,
    meteredSessions,
    knownTokens,
    tokenTotalAvailable: records.length > 0 && meteredSessions === records.length,
    crossedThresholds: thresholds.filter(
      (threshold) => BigInt(knownTokens) * 100n >= BigInt(estimate.tokens) * BigInt(threshold),
    ),
    costReports,
    costs,
  };
}

function amount(value: number) {
  return value.toLocaleString('en-US', { maximumFractionDigits: 8 });
}

export function estimateReport(estimate: Estimate, records: Usage[]) {
  const summary = summarize(estimate, records);
  const effort = summary.effortHours === null
    ? 'Unavailable'
    : `${amount(summary.effortHours)} h (${amount(summary.effortHours / estimate.hours * 100)}% of estimate)`;
  const elapsed = summary.elapsedHours === null ? 'Unavailable' : `${amount(summary.elapsedHours)} h elapsed`;
  const known = summary.meteredSessions
    ? `${amount(summary.knownTokens)} across ${summary.meteredSessions} of ${summary.sessions} recorded sessions`
    : 'Unavailable';
  const actual = summary.tokenTotalAvailable
    ? `${amount(summary.knownTokens / estimate.tokens * 100)}% of estimate across recorded sessions`
    : 'Actual token total unavailable';
  const reached = summary.crossedThresholds.map((threshold) => `${threshold}%`).join(', ');
  const budget = summary.meteredSessions ? (reached || 'None reached') + (summary.tokenTotalAvailable?'':' (partial coverage, lower bound)') : 'Unavailable';
  const reportedCosts = [...summary.costs.entries()].sort()
    .map(([currency, cost]) => `${currency} ${amount(cost)}`).join(', ');
  const cost = summary.costReports
    ? `${reportedCosts} across ${summary.costReports} of ${summary.sessions} recorded sessions`
    : 'Unavailable';

  return [
    '| Measure | Estimate | Observed |',
    '| --- | ---: | --- |',
    `| Session effort | ${amount(estimate.hours)} h | ${effort} |`,
    `| Schedule | ${amount(estimate.workingDays)} working days | ${elapsed} |`,
    `| Tokens | ${amount(estimate.tokens)} | ${known}. ${actual}. |`,
    `| Token budget thresholds | ${thresholds.join('%, ')}% | ${budget} |`,
    `| Reported cost | Unavailable | ${cost} |`,
    '',
    'Observed values cover imported sessions. The ledger cannot establish that every release session was imported.',
  ].join('\n');
}

export function releaseReport(estimate: Estimate, ledger: Usage[]) {
  const byFeatureLane = new Map<string, Usage[]>();
  for (const record of uniqueSessions(ledger)) {
    if (record.release !== estimate.release) continue;
    const key = `\`${record.feature}\` | \`${record.lane}\``;
    const records = byFeatureLane.get(key) ?? [];
    records.push(record);
    byFeatureLane.set(key, records);
  }
  const breakdown = [...byFeatureLane.entries()].sort().map(([key, records]) => {
    const summary = summarize(estimate, records);
    const tokens = summary.meteredSessions ? amount(summary.knownTokens) : 'Unavailable';
    return `| ${key} | ${summary.sessions} | ${amount(summary.effortHours ?? 0)} | ${tokens} | ${summary.meteredSessions} | ${summary.blockedSessions} | ${summary.failedSessions} | ${summary.cancelledSessions} | ${summary.retrySessions} |`;
  });
  return [
    `# Release report for ${estimate.release}`, '', estimateReport(estimate, ledger), '',
    '## Feature and lane breakdown', '',
    ...(breakdown.length ? [
      '| Feature | Lane | Sessions | Effort (h) | Known tokens | Metered sessions | Blocked sessions | Failed | Cancelled | Retries |',
      '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
      ...breakdown,
    ] : ['No release sessions recorded.']),
  ].join('\n');
}

export function scorecard(estimate: Estimate, ledger: Usage[]) {
  const summary = summarize(estimate, ledger);
  const outcomes = summary.sessions
    ? `${summary.blockedSessions} blocked, ${summary.cancelledSessions} cancelled, ${summary.retrySessions} retries and ${summary.failedSessions} failed out of ${summary.sessions} recorded sessions.`
    : 'No release sessions recorded.';
  return [
    `# Release scorecard for ${estimate.release}`, '', estimateReport(estimate, ledger), '',
    '## Release evidence', '',
    '| Gate | Status |', '| --- | --- |',
    '| Required verification | Unverified |',
    '| Independent code review | Unverified |',
    '| Independent security review | Unverified |',
    '| Retrospective | Unverified |',
    '',
    '## Retrospective inputs', '',
    '- Compare recorded effort and elapsed time with the original estimate.',
    '- Compare known usage with the budget and record gaps in session and meter coverage.',
    `- ${outcomes} Use the feature and lane breakdown to investigate blockers and failures.`,
  ].join('\n');
}

export function reportInputs(args: string[]) {
  if (!args[0] || args.length > 2) throw new Error('Expected estimates.json [ledger.json]');
  const [estimate, ledger = defaultLedger] = args;
  return { estimate: parseEstimate(readJson(estimate)), ledger: readLedger(ledger) };
}

export function runCli(command: (args: string[]) => void) {
  try {
    command(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Engineering metrics command failed');
    process.exitCode = 1;
  }
}
