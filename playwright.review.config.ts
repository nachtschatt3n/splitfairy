import {defineConfig} from '@playwright/test';

// Mocked APIs only. This gate must never reset a developer's real-server test database.
export default defineConfig({
 testDir:'tests/browser',
 outputDir:'test-results/review',
 workers:2,
 retries:0,
 use:{baseURL:'http://127.0.0.1:5229',browserName:'chromium'},
 webServer:{command:'npm run dev:ui -- --port 5229 --strictPort',url:'http://127.0.0.1:5229',reuseExistingServer:false},
});
