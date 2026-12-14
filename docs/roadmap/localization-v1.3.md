# L10 · v1.3 implementation

Local development from 41bcc94 on feature/localization-v1.3. The [roadmap](localization.md) retains the German and foundation acceptance work. This implementation preserves the release gates. No version tag or deployment is implied.

## Language selection

Choose the language on the sign-in form, trip overview or under People and settings. Select Automatic to follow the browser. The client honors the first supported language, with English as the fallback. The account preference controls signed-in screens and reminders independently of everyone else on the trip. The invitation dialog lets the sender choose a language for a new recipient. An existing recipient’s saved choice has priority. Language never implies trip access.

| Picker | Catalog ID | Number and calendar region |
| --- | --- | --- |
| Español | es | es-ES |
| Français | fr | fr-FR |
| Italiano | it | it-IT |
| Português (Portugal) | pt-PT | pt-PT |

Generic Portuguese and Portuguese from Portugal select the European catalog. A browser listing only Brazilian Portuguese falls through to the next supported preference or English. Separate regional catalogs remain future work.

## Technical handover

- The [shared language registry](../../packages/domain/src/languages.ts) feeds the profile type, server allowlist, language menus and formatting. See the [API contract](../architecture/api.md). Existing account rows need no migration.
- Each of the four catalogs contains 1,215 message keys. Count messages use ICU. Server sign-in, invitation and settlement mail have plain text and escaped HTML. Catalog tests compare keys, interpolation names and leading and trailing whitespace. Keep trip names, titles, user data and machine fields outside translation keys.
- Numeric inputs accept comma or period, and edited money values display a comma in the four new locales. The trip still owns EUR or USD. Statement CSV and stored cents keep their original representation.
- All six languages ship with the same offline app shell. The production build reports a large JavaScript chunk. Measure the effect of additional catalogs before wave 3. A future chunking change must keep the active language, English fallback and pending edits available across offline updates.
- An older server may reject a newer language code. Upgrade the server with the matching client and test rollback on a disposable snapshot before any production change. Preserve preference rows during rollback. The previous allowlist ignores unknown persisted language values.

## Verification

Run the Node 24 preflight, `npm run check` and `npm run test:e2e -- --workers=4`. For focused browser checks use the localization specification and the four phone receipt flows. Keep resource-intensive device checks separate from other browser suites.

For each language confirm that an email address entered before switching stays intact, an account can save its choice and return to Automatic, and an invited viewer remains unable to read the trip before acceptance. A phone receipt with an incorrect line amount must block posting. Correcting it with a comma decimal must preserve the 1,547-cent total and a 601-cent transfer from Rossi to Weber. Use synthetic data only.

## Release follow-up

Obtain independent fluent review of the four catalogs in context, including tone, invitation consent and debt direction. Review the existing English product screenshots, manifest and legacy free-form fallback text. Exercise installed phones offline with a prior app version and complete code and security review, test-branch GitOps validation and rollback evidence before promotion. The separate Mailpit non-admin check remains deferred.

## Local evidence and retrospective

Candidate 15bbbc9 passed Node 24 preflight, type checking, 273 unit and integration tests and the production build. Playwright passed 200 cases in 7.7 minutes with four workers and no retries. The 34 skipped cases are device-specific exclusions for phone navigation and theme coverage. The four localized phone receipt flows and 12 real-server language checks passed. The sign-in page fit at 320, 390, 741, 1024 and 1440 pixels in light and dark modes. No physical phone or cluster verification is claimed.

The PWA precached 40 entries totaling 1,445.84 KiB. The main JavaScript asset measured 1,087.18 kB before compression and 336.42 kB gzip. The size warning remains visible. For the next wave the platform owner should prototype deduplicating English keys at build time and compare precache size, switching latency and offline recovery. The QA owner should extend the existing four-language settlement checks to a mixed-language pair using the same trip and independent devices. Retain four workers for this host and avoid overlapping browser matrices.

The estimate for local development and verification was 45 minutes and 92,000 output tokens across four agents. The checkpoint after the browser suite was about 17 minutes and 65,000 output tokens. Local counters reported approximately 14.6 million total tokens including 14.2 million cached inputs. Provider billing, timed-out review consumption and remaining human review effort are unmeasured.

Two Grok attempts reached the review runner’s four-minute limit, including a reduced packet focused on locale resolution and formatting. Neither returned usable review evidence. The OpenCode Go key was absent from the runner environment, so the DeepSeek security review remains blocked. No alternate provider was used. This is a local implementation record, with release approval outstanding.
