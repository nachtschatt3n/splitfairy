import {defineConfig,devices} from '@playwright/test';
import {E2E_ENV,E2E_PORT,OLLAMA_PORT} from './tests/e2e/env.js';
// Two layers: fast UI tests against the Vite dev server with a mocked API (tests/browser),
// and real-server tests of whole flows and UX rules on phone and desktop (tests/e2e).
const real={testDir:'tests/e2e',use:{baseURL:`http://127.0.0.1:${E2E_PORT}`,locale:'en-GB',timezoneId:'Europe/Berlin',trace:'off' as const,screenshot:'only-on-failure' as const}};
export default defineConfig({
 retries:process.env.CI?1:0,
 // Every project shares ONE server and ONE fake OCR backend, so workers do not scale with cores: on a
 // machine with many of them the receipt queue saturates and receipts sit at 'queued' until the step
 // times out, which reads as a currency or UI failure anywhere a test waits for one. Measured on a
 // 2026 Mac mini: the default worker count failed 16 tests, two workers passed all 180 without using
 // a single retry. CI keeps its own default, where the runners are small enough already.
 workers:process.env.CI?undefined:2,
 reporter:process.env.CI?[['list'],['html',{open:'never'}]]:'list',
 projects:[
  {name:'mocked',testDir:'tests/browser',use:{baseURL:'http://127.0.0.1:5173',browserName:'chromium'}},
  {name:'iphone-webkit',...real,use:{...devices['iPhone 15'],...real.use}},
  {name:'iphone-chromium',...real,use:{...devices['iPhone 15'],...real.use,browserName:'chromium'}},
  {name:'android-chromium',...real,testMatch:/(analytics|offline-sync|viewer|currency|flows|split)\.spec\.ts$/,use:{...devices['Pixel 7'],...real.use}},
  {name:'desktop-chromium',...real,use:{...devices['Desktop Chrome'],...real.use,viewport:{width:1366,height:900}}},
  // Layout-only checks at other desktop sizes and engines (the full flows run on the three projects above).
  {name:'laptop-chromium',...real,testMatch:/ux\.spec\.ts/,use:{...devices['Desktop Chrome'],...real.use,viewport:{width:1024,height:768}}},
  {name:'desktop-webkit',...real,testMatch:/(ux|picture)\.spec\.ts/,use:{...devices['Desktop Safari'],...real.use,viewport:{width:1280,height:800}}},
  // Tablets and a phone on its side (WebKit, as on the real devices): layout checks, plus the journey flow on iPad.
  {name:'iphone-landscape',...real,testMatch:/ux\.spec\.ts/,use:{...devices['iPhone 15 landscape'],...real.use}},
  {name:'ipad-portrait',...real,testMatch:/(ux|journey)\.spec\.ts/,use:{...devices['iPad Pro 11'],...real.use}},
  {name:'ipad-landscape',...real,testMatch:/(ux|journey)\.spec\.ts/,use:{...devices['iPad Pro 11 landscape'],...real.use}},
  {name:'desktop-firefox',...real,testMatch:/(ux|picture)\.spec\.ts/,use:{...devices['Desktop Firefox'],...real.use,viewport:{width:1440,height:900}}},
 ],
 webServer:[
  {command:'npm run dev:ui',url:'http://127.0.0.1:5173',reuseExistingServer:!process.env.CI,timeout:60_000},
  {command:`node tests/e2e/fake-ollama.mjs ${OLLAMA_PORT}`,url:`http://127.0.0.1:${OLLAMA_PORT}/api/tags`,reuseExistingServer:false},
  // Fresh database every run: the real production build, sign-in mail captured to files.
  {command:'rm -rf .e2e && node dist/server/apps/server/src/index.js',url:`http://127.0.0.1:${E2E_PORT}/readyz`,env:E2E_ENV,reuseExistingServer:false,timeout:30_000},
 ],
});
