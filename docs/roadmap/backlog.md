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
| **C15** | **Reopen the last trip.** The mechanism already exists: `splitfairy-last-trip:<ownerId>` (`apps/web/src/offline.ts`) is written on all three paths a trip becomes current, cleared on revocation, expiry, sign-out and offline-off, and scoped per owner so a shared device cannot resurrect someone else's trip. It is **read in exactly one place** — the `.catch()` of `api.me()` — so it restores only on an *offline* cold start. Online, the trip comes from the URL, and `start_url` is `/`, which `parseRoute` maps to `null`. Two edits in `ui.tsx`, gated on `trusted()`, plus one negative test: `/trips` must stay `/trips` across a reload. | v0.17.4 |
| **C16** | **Check for a new version at mount.** `apps/web/src/update.tsx` already compares the running page's hashed bundle filename against a freshly-fetched `index.html` and offers a reload; it does not use the service-worker update API at all. The one uncovered case is a cold start into a stale precached shell, where no `visibilitychange` fires and a short session never reaches the 30-minute tick. One line: call the check once at mount. | v0.17.4 |
| **M01** | **Make your own name and email reachable without entering a trip.** There is no account-level route: `parseRoute` returns `null` for any path not beginning with `trips`, so personal settings live inside one trip, in "People & settings", low in the "Access & invitations" card. `NameSheet` is already mounted at shell level — only the flag that opens it is unreachable from the trip list. **The sidebar is not the place to put it**: `style.css` hides `.sidebar-bottom` below 1050px and the whole sidebar below 740px, so a sidebar entry point would be invisible on the device that has the problem. | v0.17.4 |
| **L01** | **One currency formatter, used by both surfaces.** The app formats EUR with `en-IE` and the reminder e-mail formats the same EUR with `de-DE`, so one trip reads `€30.10` on screen and `50,00 €` in the e-mail. Move the formatter into `packages/domain` and have `apps/server/src/mail.ts` call it. Ten lines, one import, and the divergence reproduces with one `Intl.NumberFormat` call per side. | v0.17.4 |
| **B22** | **Fetch the EUR/USD rate instead of typing it.** A read endpoint that fetches and caches a rate, rounded to `RATE_PLACES` before it is offered — `rate.refine` rejects a raw provider float — and a "use today's rate" prefill beside the existing input. **Frankfurter v2, not Wise**: Sure's Wise integration is a balance and transaction aggregator with no `/rates` call at all, while Frankfurter is keyless, quota-free, self-hostable, covers 201 currencies and carries weekends forward server-side. Wise's own `/rates` does not document whether it returns mid-market or carries markup, which is disqualifying for a money app. Three behaviours from Sure explicitly **not** to copy: a silent 1:1 fallback when a pair is missing, a nearest-rate fallback that answers a different question than the one asked, and fees absorbed into the stored rate. Record the provider on the row from day one. | v0.19.0 |
| **P01** | **The crash screen reports that it crashed.** Server-side usage counting exists and is tested; browser-side there is nothing — no page views, timings, Web Vitals, error or crash reporting. Change `apps/web/src/recovery.tsx` to also POST the error class and message — no stack, no route, no identifiers — to a rate-limited endpoint that logs one structured line. It carries less data than the four counters already do, so it needs no new privacy posture. | v0.21.0 |
| **B23** | **Remove the two-currency hard-wire. Prerequisite for B24, not a cleanup.** Four `CURRENCIES.find(c=&gt;c!==currency)!` sites assume exactly two currencies, and `apps/server/src/mcp.ts:159` reads `own = currency==='USD' ? amount_usd : amount_eur` — so for **any** trip currency that is not USD, `own` is taken from `amount_eur`. Add a third currency and a GBP trip silently accepts `amount_eur:50` as 50 GBP. That is wrong money with the wrong label, so it must be fixed **before** the currency list grows, never after. | v1.2.0 |
| **B24** | **Currencies beyond EUR and USD.** `Trip.foreignRate` is a single scalar and must become a per-currency map — the one persisted shape change, and therefore the migration. Also: `formatCurrency` and `currencySymbol` are closed records that crash on an unknown code rather than degrading; the mail formatter's `'EUR'|'USD'` union and locale ternary; `readReceiptCurrency`, whose do-not-confuse list (`CA$`, `A$`, `NZ$`, `HK$`, `S$`, `MX$`, `R$`) becomes **ambiguous** the moment CAD or AUD is supported; and the MCP `amount_eur`/`amount_usd` parameter names. | v1.2.0 |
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
