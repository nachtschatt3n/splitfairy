# Work queue

Use the lane IDs from the [master plan](master-plan.md). Block promotion on unauthorized disclosures,
silent financial changes, lost acknowledged saves, false settlement, missing reviews or an unverified
restore. No mixed-currency conversion is planned. Retain unresolved work through migration.

## Carried, with an owner and a release

| ID | Item | Release |
|---|---|---|
| **B21** | **The trip-settings "Turn off" control does not gate foreign entry.** `mcp.ts` refuses a foreign amount when `trip.foreignRate` is unset; the REST path does not check at all, so the control does not control. Closing it needs both a server guard and the entry UI hiding the currency input, or the server will reject what the UI invites. A money-path guard: it gets its own adversarial review pass, never a ride on an unrelated release. | v0.18.0 |
| **D12** | **Deskew receipt images before the model sees them.** `forModel` already greyscales, normalises and sharpens; detecting the text angle and rotating it flat is the next change. Two prompt rules about tilt already exist and both measurably fail — do not write a third. The photo tier of `npm run receipts:score` is how to tell whether it worked. | v0.20.0 |
| **H17** | **The receipt review screen has no mutation-killing test**, because rendering it needs a DOM the unit harness lacks. Decide deliberately: add a DOM test environment, cover it in Playwright, or accept the gap in writing. | v0.19.0 |
| **H18** | **Close out v0.16.9's release record.** It shipped and was promoted, but its `metrics.json` still said `in-progress`; its digest is now recorded from the registry rather than attested at release time. A release that ships without its record being closed is a gap in the evidence chain, not a formatting problem. | v0.18.0 |
| **K02** | **Verify the deployed `get_trip` against the real trip**, not a fixture, and tell the session operating the assistant when it is live so the original failing question can be re-asked. | v0.17.2 |
| **C15** | **Reopen the last trip.** The mechanism already exists: `splitfairy-last-trip:<ownerId>` (`apps/web/src/offline.ts`) is written on all three paths a trip becomes current and cleared at **three** sites — `lockDevice` (covering both token expiry and sign-out) and `clearOffline` (offline turned off). **Revocation has no dedicated clear**: `forgetTrip` removes only the packing and shopping preference, so a trip the user has lost access to can still be the remembered one. That is the first correctness trap, not a detail. The key is scoped per owner, so a shared device cannot resurrect someone else's trip. It is **read in exactly one place** — the `.catch()` of `api.me()` — so it restores only on an *offline* cold start. Online, the trip comes from the URL, and `start_url` is `/`, which `parseRoute` maps to `null`. Two edits in `ui.tsx`, gated on `trusted()`, plus one negative test: `/trips` must stay `/trips` across a reload. | v0.17.4 |
| **C16** | **Check for a new version at mount.** `apps/web/src/update.tsx` already compares the running page's hashed bundle filename against a freshly-fetched `index.html` and offers a reload; it detects a new version by that comparison rather than through the service worker. It does use the service-worker API when **applying** one — `applyUpdate` calls `getRegistration()`, `registration.update()`, and waits on the new worker's `statechange` before reloading — so the accurate statement is that detection is hash-based and application is service-worker-based, not that the SW API is unused. The one uncovered case is a cold start into a stale precached shell, where no `visibilitychange` fires and a short session never reaches the 30-minute tick. One line: call the check once at mount. | v0.17.4 |
| **M01** | **Make your own name and email reachable without entering a trip.** There is no account-level route: `parseRoute` returns `null` for any path not beginning with `trips`, so personal settings live inside one trip, in "People & settings", low in the "Access & invitations" card. `NameSheet` is already mounted at shell level — only the flag that opens it is unreachable from the trip list. **The sidebar is not the place to put it**: `style.css` hides `.sidebar-bottom` below 1050px and the whole sidebar below 740px, so a sidebar entry point would be invisible on the device that has the problem. | v0.17.4 |
| **L01** | **One currency formatter, used by both surfaces.** The app formats EUR with `en-IE` and the reminder e-mail formats the same EUR with `de-DE`, so the same amount reads `€30.10` on screen and `30,10 €` in the e-mail: symbol and separators both swap. (An earlier draft of this line paired `€30.10` with `50,00 €`, which are two different amounts taken from two different tests — in a money app that misreads as a wrong-money bug rather than a formatting one.) Move the formatter into `packages/domain` and have `apps/server/src/mail.ts` call it. Ten lines, one import, and the divergence reproduces with one `Intl.NumberFormat` call per side. | v0.17.4 |
| **B22** | **Fetch the EUR/USD rate instead of typing it.** A read endpoint that fetches and caches a rate, rounded to `RATE_PLACES` before it is offered — `rate` permits at most six decimal places (`packages/domain/src/model.ts:33`), so a provider float carrying more than six is rejected while one carrying fewer passes — and a "use today's rate" prefill beside the existing input. **Frankfurter v2, not Wise**: Sure's Wise integration is a balance and transaction aggregator with no `/rates` call at all, while Frankfurter is keyless, quota-free, self-hostable, covers 201 currencies and carries weekends forward server-side. Wise's own `/rates` does not document whether it returns mid-market or carries markup, which is disqualifying for a money app. Three behaviours from Sure explicitly **not** to copy: a silent 1:1 fallback when a pair is missing, a nearest-rate fallback that answers a different question than the one asked, and fees absorbed into the stored rate. Record the provider on the row from day one. | v0.19.0 |
| **P01** | **The crash screen reports that it crashed.** Server-side usage counting exists and is tested; browser-side there is nothing — no page views, timings, Web Vitals, error or crash reporting. Change `apps/web/src/recovery.tsx` to also POST the error class and message — no stack, no route, no identifiers — to a rate-limited endpoint that logs one structured line. **It does need a privacy decision, and an earlier draft of this line wrongly said it did not.** The existing four counters are per-day integers with no free text; an error *message* is unbounded text and can contain a trip name, an e-mail or a path. So the endpoint must either truncate and allowlist, or store the error class alone — and whichever is chosen belongs in the privacy documentation before the first report is sent. | v0.21.0 |
| **B23** | **Remove the two-currency hard-wire. Prerequisite for B24, not a cleanup.** Four sites pick "the other currency" positionally and so assume exactly two. They do not share one spelling: two bind `currency` (`apps/web/src/money.tsx:39`, `apps/server/src/mcp.ts:158`) and two bind `tripCurrency` (`apps/web/src/people.tsx:100`, `apps/web/src/expenses.tsx:39`), so a grep for either form finds only half of them.

Two of the four touch money rather than labels, and with a third currency **both branches of
`add_expense` break, differently**. `apps/server/src/mcp.ts:159` reads
`own = currency==='USD' ? amount_usd : amount_eur`, so for a GBP trip `own` is fed from `amount_eur`:

- **The `own` branch (`:167`) silently erases the foreign-ness.** `amount_eur:50` is taken as 5000 GBP
  cents, with no `entryCurrency`/`entryTotal`/`entryRate` recorded at all. The rate gate at `:169` lives
  inside the `else`, so this path never reaches it — which also means **B21's "Turn off" control would
  not gate it**. The two items are the same code path and should be worked together.
- **The `abroad` branch (`:173`) records a currency nobody sent.** It persists
  `entry={entryCurrency:other,…}` where `other` is the positional `find` from `:158`, so a GBP trip given
  `amount_usd:50` stores the reading as **EUR**. It passes `expenseSchema` because the validator checks
  presence and arithmetic (`packages/domain/src/model.ts:132`, `:139`) and never the label.

Neither is caught by the compiler: adding a third currency to `CURRENCIES` produces no `tsc` error in
`mcp.ts`. (By contrast the `currencySymbol` sites in B24 **are** caught by `npm run typecheck`, which is
why they are the lesser problem despite looking alarming.)

Wrong money with a wrong label, written to the ledger. Fix **before** the currency list grows, never after. | v1.2.0 |
| **B24** | **Currencies beyond EUR and USD.** `Trip.foreignRate` is a single scalar and must become a per-currency map — the one persisted shape change, and therefore the migration. Also two different failures that an earlier draft wrongly described as one: `formatCurrency` indexes `formatters[currency??'EUR']` and **throws** on an unknown code, while `currencySymbol` is a bare object literal that returns `undefined` and **renders it** — `apps/web/src/split.tsx:154` would show the literal text `+ undefined` beside an amount. The silent one is the more dangerous in a money app, and it is the one that looks harmless; the mail formatter's `'EUR'|'USD'` union and locale ternary; `readReceiptCurrency`, whose do-not-confuse list (`CA$`, `A$`, `NZ$`, `HK$`, `S$`, `MX$`, `R$`) becomes **ambiguous** the moment CAD or AUD is supported; and the MCP `amount_eur`/`amount_usd` parameter names. | v1.2.0 |
| **L02–L06** | **Localization proper.** No i18n layer exists: no library, no catalogue, no locale on `User` or `Trip`, every UI string a hardcoded English literal, weekday and month names pinned to `en-GB`, ad-hoc English pluralisation, and `parseCents` rejecting a German grouped amount like `1.234,56` because `.replace(',','.')` replaces only the first comma and nothing strips the dot. What exists is a device-local date/time setting in `localStorage` that does not follow a user to a second device. | v1.1.0 |
| **M02–M03** | **A real account screen.** Needs the first non-trip route the router has ever had, which is why it is not the v0.17.4 item. | v1.2.0 |

## Standing rules this queue exists to enforce

- **A fix to a guard is new code.** It needs its own adversarial pass, not the original's review. A
  money-safety fix introduced a worse defect in two consecutive releases before this was written down.
- **A test that cannot fail is not a test.** Verify by mutating the source one change at a time.
  Comparing against a previous release compares everything in that release: in v0.17.2 an ordering test
  failed against v0.17.1 only because `summary` did not exist there, while the ordering it was meant to
  protect could be reverted with every test still passing.
- **Measure with the real reader.** A rule in a prompt is not a capability until something scores it.
- **Never relax an assertion to obtain green.**
- **A record's numbers are generated, not written.** `npm run record:check` holds the mechanical part:
  commits a record cites must be ancestors, blob bindings must match `git rev-parse HEAD:path`, finding
  tables must sum to the total claimed, and a scope table must list exactly the PRs merged since the
  previous tag. It exists because seven consecutive reviews of v0.17.2 blocked on stale evidence and
  hand-checking provably did not work.
- **Audit the tree you are shipping.** An audit of these very capabilities was run against a worktree
  pinned three releases back and concluded, confidently and with citations, that foreign-currency entry
  did not exist. Check `git rev-parse HEAD` before trusting any file:line.

Use the [prioritized review TODO](review-todo.md) for the local fixes, acceptance tests and
outstanding sign-off from the Grok and DeepSeek review of b99af84.
