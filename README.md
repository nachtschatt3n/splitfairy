<p align="center"><img src="public/icon.svg" width="88" height="88" alt="Splitfairy logo"></p>

<h1 align="center">Splitfairy</h1>

<p align="center"><strong>So we split fairly.</strong><br>
A self-hosted, installable app for group vacations: plan the journey, stays, meals and activities, keep a shared shopping and packing list, scan receipts, and settle up fairly between families.</p>

<p align="center">
<a href="https://github.com/nachtschatt3n/splitfairy/actions/workflows/ci.yml"><img src="https://github.com/nachtschatt3n/splitfairy/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
<a href="https://github.com/nachtschatt3n/splitfairy/tags"><img src="https://img.shields.io/github/v/tag/nachtschatt3n/splitfairy?sort=semver&label=release" alt="Latest release"></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-2f6b55" alt="MIT license"></a>
</p>

<p align="center">
<img src="docs/screenshots/phone-today.png" width="200" alt="Today: what's coming up and what needs a look">
<img src="docs/screenshots/phone-plan.png" width="200" alt="Plan: the day as a timeline of stays, travel, meals and activities">
<img src="docs/screenshots/phone-journey.png" width="200" alt="Arrival day: the Lufthansa flight with its airline badge, then check-in">
<img src="docs/screenshots/phone-packing.png" width="200" alt="Packing list: who brings what">
<img src="docs/screenshots/phone-receipt-review.png" width="200" alt="Receipt review: check what the AI read before it counts">
</p>

## What it does

- **Families and people.** Add families, people who travel on their own, and kids. Everyone has a share of costs: an adult pays a full share, a child half, a baby nothing, or any custom weight. Invite people who need access separately from the traveler list.
- **Plan the days.** Each day is a timeline: breakfasts, dinners and activities with an optional time and notes, who joins and who organizes. Each meal has its own shopping items. Restaurants get an address (looked up on OpenStreetMap) and their bill instead of a shopping list. Meals can have a recipe link and a photo of the dish.
- **Getting there and where you sleep.** Add flights (with the flight number, shown with the airline's colours) and car drives with times and who travels, and stays with address, check-in and check-out, and who is staying. They show up on the day's timeline, with a map link and what each vehicle carries. A booking cost, with who paid, becomes an expense split among the people staying, and stays editable from the stay. On a wide screen, the whole trip is laid out at a glance.
- **Photos of the places.** Members and organizers can add photos of a stay. They show on the day's timeline, open full size, and the first one becomes the trip's picture until someone chooses another.
- **Lists: shopping and packing.** Both live under one Lists tab, with a switch that shows how much is still open on each. The shopping list is shared and grouped by meal. Each item says which family buys it, or that anyone can. Add items quickly: type and press Enter; the meal and the buyer stay set. Filter by what anyone can buy or what your family buys, and claim an item with "We'll buy it". At the store, **Shopping trip** shows only what you or anyone still need to buy, with big checkboxes, and keeps what you ticked in the basket to undo. The plan and the overview show a short summary that opens the list.
- **Packing and equipment.** Who brings the tent, the grill, the travel cot, and in which car or on which flight does it travel? Every item belongs to a family or waits for someone to take it, can travel in one car or flight or several in a row ("Weber plane → Silva car"), and gets ticked off when it's packed. The list can be grouped by family or by transport. Add items quickly: type and press Enter, again and again; who brings it, the car or flight, and whether only your family sees it stay set. Tap an item to rename it, or delete it right there. Personal items (underwear, meds) can be private to your family.
- **Expenses.** Add what you paid in seconds, for a meal, an activity or everyone. Split it equally, by exact amounts, percentages, shares or adjustments, or equally per family; it also handles refunds and several payers. The Spend page shows the total, a breakdown by category, and every expense by day.
- **Entered twice?** If two people enter the same dinner, the app asks whether it was one payment or two. Keep both, keep one, or merge them so that the receipt and the notes are kept. It never decides by itself, and it works offline.
- **Paid in another currency.** A trip settles in one currency, but an expense or the cost of a stay can be entered in another one: EUR, USD, GBP, CHF, CAD, AUD, SEK, NOK, DKK, PLN or CZK. Set the rate the group agreed on under trip settings, one per currency, and pick the currency under "Paid in". You see the converted amount before you save, and it is converted once. A currency without a rate is not offered. The expense then shows both what was handed over and what it counts as in the ledger, while balances and settle-up stay in the trip's own currency. Each expense keeps the rate it was entered with, so fixing the rate later never moves a settled balance. Got the currency wrong? Open the expense, press Edit and switch "Paid in" — it is converted and the balances follow, with the old reading kept in the expense's history.
- **Paid with Wise?** Open an English CSV statement from Wise in the browser and link its transactions to the expenses they paid for. A link never changes an amount, and no other member sees it. The columns follow published examples and have not been checked against a real statement yet. The administrator can also [fetch their own transactions](docs/architecture/decisions/020-fetching-from-wise.md) with a read-only key.
- **Receipt scanning.** Take a photo and review the items suggested by your configured [Ollama](https://ollama.com) model. If extraction fails, enter the items and total by hand beside the saved image. Split the whole receipt with the same options as any other expense, and let single items differ. Both can be changed later. If a reward or gift card paid part of the receipt, choose who gets the credit: everyone, or only the family that paid. Confirm once the items reconcile.
- **Fair balances.** Costs are split by each person's share to the cent and rolled up per family. Review expense history, download the trip ledger as CSV and print family statements. Settle up suggests repayments once the ledger is ready. Families make the transfers themselves and record them in Splitfairy.
- **Nobody forgets to pay back.** Once a trip is over, families who still owe get a friendly reminder email every week until everyone is square; overdue amounts are marked in the app, and a trip can only be archived when it is settled.
- **Your date and time style.** Dates as 03.10.26 and 24-hour times by default; switch to written dates or 12-hour times in your account.
- **Your account in one place.** Name, email, language, date style, offline access on this device, access tokens, the app version and signing out are on one page, reached from the trip list and from every trip.
- **A look for every trip.** Pick Coast, Alpine, City, Countryside or Classic when you create the trip; the whole app follows it, in light and dark mode.
- **Feedback with a picture.** Anyone with an account can say what is wrong or missing, from every page and every open form. The picture covers names, amounts and photos, and you see it before it is sent. The administrator reads the reports in the app and finds the log line of a fault by its ID.
- **Crashes and usage.** When the app fails, the administrator sees the line in the source, how often and in which version, without a name. Which pages, functions and devices people use, and how fast the app starts, is counted only for those who say yes, also without a name.
- **AI assistants.** Create a personal access token and let Claude, Codex or OpenClaw plan and split through MCP (`/mcp`) or the REST API; a ready-made [skill](skills/splitfairy/SKILL.md) is included. See [AI assistants](docs/ai-assistants.md).
- **Clean links.** Every trip, section and plan day has its own URL (`/trips/<id>/plan/2026-10-03`), your account too (`/account`), and the browser's back and forward buttons work, closing sheets too.
- **Works offline on personal devices.** Enable personal-device storage to keep trip snapshots, edits, receipt photos and receipt review drafts in that account's browser storage. Pending uploads and edits sync when the app is open and connected. Install it to the home screen like an app.
- **Private by design.** Sign in with a six-digit email code. Organizers invite people and manage their roles in People & settings. An invitation expires in seven days and must be accepted in the app. Adding a person to the traveler list is separate from granting trip access. The administrator can open sign-up or issue single-use sign-in links.

<p align="center">
<img src="docs/screenshots/desktop-plan.png" width="820" alt="The plan on a desktop: stays, travel and plans across the whole trip, and the day's timeline">
<img src="docs/screenshots/desktop-spend.png" width="820" alt="Spend on a desktop: total, categories, and every expense by day with how it was split">
<img src="docs/screenshots/desktop-settle.png" width="820" alt="Settle up on a desktop: who pays whom and family balances">
</p>

<p align="center">
<img src="docs/screenshots/phone-settle.png" width="200" alt="Settle up on a phone">
<img src="docs/screenshots/phone-people.png" width="200" alt="Families, people and who can sign in">
<img src="docs/screenshots/phone-today-dark.png" width="200" alt="Today in dark mode">
<img src="docs/screenshots/phone-plan-dark.png" width="200" alt="The plan in dark mode">
</p>

## How the money works

1. Every person has a **share**, for example 1 for adults and 0.5 for children. A family's share of a cost is the sum of its members' shares among the people taking part.
2. An expense is split among the people it's for: everyone, the people joining a meal or activity, or a selection. A scanned receipt has one split too, and **single items can differ**, so the sunscreen can go to everyone while the dinner groceries go only to the people eating.
3. When you create a trip, choose euros (EUR) or US dollars (USD). Existing trips use EUR. Each trip keeps its chosen currency for expenses, receipt review and repayments. Amounts are stored in whole cents, and leftover cents are distributed deterministically so every expense adds up exactly. Splitfairy does not look up exchange rates: an amount paid in another currency is converted at the rate you type.
4. **Balances** are per family: what they paid minus their share, plus outgoing repayments and minus incoming repayments. **Settle up** seeks the minimum number of transfers for groups of up to 15 wallets and labels a plan as simplified when the search exceeds its budget or the group is larger.
5. Nothing is silently lost. Expenses are voided instead of deleted and can be restored, and every change to an expense is kept as a revision. A trip with money in it can only be archived, not deleted.

## Self-hosting

Splitfairy is a single Node.js 24 container that serves the app and its API. The image is `ghcr.io/nachtschatt3n/splitfairy:<version>`, and each release tag is the exact image that passed CI.

```sh
docker run -d --name splitfairy -p 3000:3000 -v splitfairy-data:/data \
  -e ADMIN_EMAIL=you@example.com -e PUBLIC_URL=https://splitfairy.example.com \
  -e AUTH_SECRET="$(openssl rand -hex 32)" \
  -e SMTP_HOST=smtp.example.com -e SMTP_PORT=587 -e SMTP_SECURE=false \
  -e SMTP_USER=you@example.com -e SMTP_PASSWORD=... -e SMTP_FROM="Splitfairy <you@example.com>" \
  -e OLLAMA_URL=http://your-ollama:11434 -e OLLAMA_MODEL=gemma4:26b-mlx \
  ghcr.io/nachtschatt3n/splitfairy:v1.6.0
```

Put it behind HTTPS. The administrator (`ADMIN_EMAIL`) signs in first and creates a trip. Invite people from **People & settings**.

| Variable | Purpose |
|---|---|
| `ADMIN_EMAIL` | Authoritative installation administrator. [Preview rotation](docs/operations/deployment.md) before changing this setting. |
| `AUTH_SECRET` | Random string, at least 32 characters. Signs sign-in codes. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | Outgoing mail for sign-in codes and invitations. `SMTP_SECURE=false` means STARTTLS on 587, `true` means TLS on 465. |
| `SIGNUP_OPEN` | `true` lets anyone sign up with an email code. The default allows the administrator, current trip members and people with eligible invitations. The admin can change it under People & settings. Open it only for a group you trust: anyone with an email address can then create trips and store files, and there is no limit per account. |
| `PUBLIC_URL` | HTTPS origin for all links. Required in production along with SMTP_HOST. Local development defaults to localhost on the server port. |
| `TRUSTED_PROXIES` | Comma-separated trusted ingress IPs or CIDRs. Defaults to direct connections only. |
| `REMINDER_TZ` | Time zone for sending settle-up reminders in the daytime (default `Europe/Berlin`). |
| `OLLAMA_URL`, `OLLAMA_MODEL` | Vision model for receipt extraction. Receipt photos are sent to this URL, and to where it redirects. Without it no receipt is read: enter them by hand beside the image, as when the model fails. |
| `RATES_URL` | Where the server asks for an exchange rate, when somebody presses the button for it (default: Wise, without a key). Empty turns it off. |
| `WISE_KEY_SECRET` | Optional random string, at least 32 characters and not the same as `AUTH_SECRET`. Encrypts the administrator's key for Wise, so that they can fetch their transactions. Without it a statement file is the only way. Keep it apart from copies of the volume. |
| `DATA_DIR` | Where SQLite, receipt pages, photos and stay documents live (`/data` in the image). |
| `BACKUP_DIR` | Destination for completed snapshots (defaults to `DATA_DIR/backups`). |
| `LOG_LEVEL` | `info` by default. Logs are JSON on stdout. |

**Storage.** Keep one replica on block storage with SQLite WAL file locking. The server publishes a timestamped backup of SQLite and attachments each day from 01:00 Europe/Berlin and keeps the seven newest backup dates. Uploads are refused once the volume has too little room for the next backup and a reserve of 200 MB. Keep a protected copy off the volume and verify a recovery in an isolated data directory. See the [backup](docs/operations/backup.md) and [restore](docs/operations/restore.md) runbooks.

**Health.** `/healthz` reports that the process is up and `/readyz` that the database answers. The server shuts down cleanly on `SIGTERM`.

**When sign-in email is slow.** Emailed codes last 30 minutes and are accepted however they're pasted. Whoever runs the server can issue a code with `docker exec splitfairy node dist/server/scripts/signin-code.js someone@example.com` (only for the admin, members or invited addresses; valid for 15 minutes, and it replaces earlier codes). Every email handed to the mail server is logged, without its address.

**Receipt model.** Run `npm run smoke:ai` against your Ollama host after changing the model or prompt. It sends a generated receipt through the real extraction path and checks every item, the total and the date.

See [docs/deployment.md](docs/deployment.md) for the release process and a Kubernetes/Flux setup.

## Development

Requires Node.js 24.

```sh
npm ci
cp .env.example .env    # set ADMIN_EMAIL and AUTH_SECRET; SMTP is optional locally
npm run dev             # API on :3000, app on http://localhost:5173
```

Without SMTP, set `MAIL_CAPTURE_DIR=./data/mail` and read sign-in codes from the JSON files written there.

| Command | What it does |
|---|---|
| `npm run check` | Typecheck, unit and API tests (money, settlement, access rules, receipts, offline queue), production build. |
| `npm run test:e2e` | Builds, then runs the browser tests: fast UI tests with a mocked API, and full flows against the real server on iPhone (WebKit and Chromium) and desktop. |
| `npm run screenshots` | Regenerates the screenshots in this README from an example trip. |
| `npm run smoke:ai` | Real receipt extraction against `OLLAMA_URL`, which must be set; not part of CI. |

The browser tests cover the whole journey: email sign-in, planning, shopping, packing, expenses, receipt scan and review, settling up, switching trips, member invitations, and creating, editing and removing every kind of item. On every screen and dialog, in light and dark mode, they also check phone usability rules: no sideways scrolling, text fields of at least 16 px (smaller ones make iOS zoom), touch targets of at least 44 px, a bottom menu that respects the iPhone home indicator, and no serious accessibility or contrast problems (axe). Set `SHOT_DIR=/some/dir` to save a screenshot of every checked screen.

## Privacy and scope

Trip access requires active membership. Receipt photos are stored on your server and sent to the configured Ollama service for extraction. Restaurant searches go to OpenStreetMap, or to the service set in `PLACES_URL`. For an exchange rate, Wise gets the two currencies and nothing else about you. Confirmed sign-out clears the current account's saved data and warns about unsynced work. If the app crashes, it tells your server the kind of error, the place in the code, the screen, the version, and the family of browser and device, but not who you are and nothing about your trip. How you use the app is counted only if you say yes: pages, functions, start time, language and the kind of device, browser and screen. It is stored [without your name](docs/security/privacy.md#how-the-app-is-used). Feedback is sent only when somebody presses Send. It stays on your server and carries the sender's account, technical details and, unless switched off, a [picture without names or amounts](docs/security/privacy.md#feedback). Splitfairy is in English and German and settles in the trip’s currency. Families make the bank transfers themselves.

## License

[MIT](LICENSE) © 2026 Mathias Uhl

## Security

Report a vulnerability privately, as described in the [security policy](SECURITY.md).

## Contributing

Start with [engineering instructions](AGENTS.md) and the [documentation map](docs/README.md).
