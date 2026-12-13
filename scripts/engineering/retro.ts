import {releaseReport, reportInputs, runCli} from './metrics.js';
runCli(args=>{
  const {estimate,ledger}=reportInputs(args);
  console.log(releaseReport(estimate,ledger));
  console.log(`
## Retrospective questions

- Code — Which defects escaped and what repeated logic caused rework?
- Harness — What failed in setup, concurrency, diagnostics or CI?
- Documentation — Could a fresh agent resume? Which decisions were missing?
- Delivery — What explains the variance, unknown costs and waiting time?

Verify prior actions. Record at most three new actions with owner, benchmark and deadline.`);
});
