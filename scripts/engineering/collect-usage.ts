import { collectUsage, defaultLedger, parseUsage, readJson, runCli } from './metrics.js';

runCli(([record, ledger = defaultLedger, ...extra]) => {
  if (!record || extra.length) throw new Error('Expected <record.json> [ledger.json]');
  const result = collectUsage(ledger, parseUsage(readJson(record)));
  console.log(result === 'added' ? 'Usage record added' : 'Usage record already recorded');
});
