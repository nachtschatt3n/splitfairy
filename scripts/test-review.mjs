import {spawnSync} from 'node:child_process';

// Run both layers even when one is red. Both must pass.
for(const args of [
 ['node_modules/vitest/vitest.mjs','run','tests/review.test.ts','tests/mcp.test.ts','-t','review regression'],
 ['node_modules/@playwright/test/cli.js','test','--config','playwright.review.config.ts','--grep','review regression'],
]){
 const result=spawnSync(process.execPath,args,{stdio:'inherit'});
 if(result.error)throw result.error;
 if(result.status!==0)process.exitCode=1;
}
