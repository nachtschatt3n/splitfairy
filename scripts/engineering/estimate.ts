import { estimateReport, reportInputs, runCli } from './metrics.js';

runCli((args) => {
  const { estimate, ledger } = reportInputs(args);
  console.log(`# Estimate for ${estimate.release}\n\n${estimateReport(estimate, ledger)}`);
});
