import { reportInputs, runCli, scorecard } from './metrics.js';

runCli((args) => {
  const { estimate, ledger } = reportInputs(args);
  console.log(scorecard(estimate, ledger));
});
