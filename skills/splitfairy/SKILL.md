---
name: splitfairy
description: Work with Splitfairy, a self-hosted group-trip planner that splits costs fairly between families. Use when the user asks about a shared trip or vacation - who is coming, meals, restaurants and activities, shopping and packing lists, cars and flights, where everyone sleeps - or wants to add or split an expense, see who owes whom, or settle up. Covers create, update and delete for everything in a trip. Confirm with the user before deleting or voiding anything.
metadata: {"openclaw":{"requires":{"env":["SPLITFAIRY_PAT","SPLITFAIRY_URL"],"bins":["curl"]},"primaryEnv":"SPLITFAIRY_PAT"}}
---

# Splitfairy

Splitfairy keeps one shared **trip** per vacation: families and people, a day-by-day plan (meals, restaurants, activities, travel, stays), shopping and packing lists, expenses and repayments. Costs are split per person (adult share 1, child 0.5, baby 0 by default) and settled **per family**.

- App: `$SPLITFAIRY_URL` (required; this repository names no deployment); links: `/trips/<id>`, `/trips/<id>/plan/<YYYY-MM-DD>`, `/trips/<id>/spend`, `/trips/<id>/settle`
- Auth: a personal access token in `SPLITFAIRY_PAT` (created in the app under Your account → AI assistants). It acts as that user, with their trips and roles.

## How to connect

Prefer the MCP tools when a `splitfairy` MCP server is connected (`${SPLITFAIRY_URL}/mcp`, header `Authorization: Bearer $SPLITFAIRY_PAT`). Otherwise use the REST API with curl (below). Both enforce the same rules.

| MCP tool | What it does |
|---|---|
| `list_trips` | Trips you belong to, with ids and links |
| `get_trip` | Trip data visible to your account, including currency and your role. Read ids from here. Leads with a `summary` (per-section counts, posted expense total, `omitted`). Pass `sections` to fetch only part of it. |
| `create_trip` / `update_trip` / `delete_trip` | Trip name, dates, theme, archive status and exchange rates. Choose `EUR` or `USD` at creation. `update_trip` takes `foreign_rate` for the EUR/USD pair and `rates` for every other currency, e.g. `{"GBP": 1.17, "SEK": null}`: how much one unit is worth in the trip currency. Only the currencies given change, and `null` turns one off. Deletion requires `confirm: true`. |
| `save_item` | Create (no `id`) or partially update (with `id`) a family, person, event, shopping, gear, transport, stay, leg, expense or payment |
| `delete_item` | Remove an item; expenses are voided instead (restorable) |
| `add_expense` | Add a cost with a split: `families` (default), `equal`, `shares`, `exact`, `percent`, `adjust`; or `plan_id` to split among a plan's participants |
| `get_balances` | Family balances and suggested repayments in the trip currency. Check `optimal` before calling the transfer count minimal. |
| `invite_member` | Send a seven-day invitation as an organizer. The recipient must sign in and accept it. |

## Working rules

1. Start with `list_trips`, pick the trip (ask if several match), then `get_trip` once to learn ids of families, people, plans and vehicles. Refer to people and families by name when talking to the user.
2. **Trust `summary.counts`, never the absence of a key.** A whole trip runs to tens of kilobytes and some clients truncate long tool results. A section that is missing was not requested or did not survive the cut — it is **not** empty. If `summary.counts.expenses` is 4, the trip has four expenses whether or not you can see them, so say so and fetch them rather than reporting none. For a money question ask for only what you need: `get_trip {trip_id, sections:["expenses","families","people"]}`. `summary` itself is a few hundred bytes and always arrives first.
3. Read the trip currency first. For `add_expense`, give the amount in exactly one of `amount_eur`, `amount_usd`, `amount_gbp`, `amount_chf`, `amount_cad`, `amount_aud`, `amount_sek`, `amount_nok`, `amount_dkk`, `amount_pln` or `amount_czk`. The trip's own currency always works. Any other one works when the organizer has set a rate for it on the trip, and is converted once on save: the reply then reports what was paid (`paid_gbp` and so on) and the rate used, while the ledger stays in the trip currency. Without a rate for that currency it is refused, so ask the organizer to set one rather than converting the amount yourself. **Never convert currency yourself and never quote a rate from elsewhere** — the organizer's rate is the one their bank actually charged. An expense has **no `currency` field**: a foreign one carries `entryCurrency`, `entryTotal` and `entryRate` recording what was typed, while `total`, `payers`, `lines` and `allocations` are always trip currency. **`entryTotal` is in integer CENTS of `entryCurrency`, exactly like `total`** — `entryTotal: 7950` with `entryCurrency: "USD"` is **79.50 USD, not 7,950 USD**. Divide by 100 before reporting it. Getting this wrong overstates a foreign amount by 100×, which has happened in real use. The amounts you **send** to `add_expense` — `amount_eur`, `amount_usd`, and exact or adjustment split values — are the opposite: whole currency units with decimals, so 79.50 is sent as `79.5`. REST ledger amounts use integer cents. Refunds are negative. To correct a foreign amount with `save_item`, send `entryCurrency`, `entryTotal` and `entryRate` together with the new `total`, `payers` and `lines`. Yen, forint and Icelandic króna are not supported: ask the person for the amount in the trip currency. A receipt with a `reading` was printed in another currency, or in one the scan could not tell (then `reading.currency` is missing); its `total` is empty on purpose. Never report `reading.total` as trip currency. Such a receipt is confirmed in the app.
4. Dates are `YYYY-MM-DD`, times `HH:MM` (24 h). A stay's `to` is the check-out day.
5. Before deleting, voiding, archiving or changing someone else's expense, say what will happen and get a yes. Voided expenses can be restored by saving `status: "posted"`. If a saved expense comes back with `possible_duplicates`, ask the user whether it is one payment or two and never void one unasked. Two payments: save it again with `save_item` and `not_duplicate_of`. One payment: read the trip again, then void the one the user names.
6. Viewers have read-only access. Organizers manage trip settings, invitations and roles. Members can change their own expenses. On a 403, stop that operation and check the account’s trip access with the organizer.
7. After changes, give the user the app link to check, e.g. `/trips/<id>/spend`.
8. Respect family visibility for packing items. Before settling, ask the group to sync their devices and check outstanding receipts. Record repayments after families make them. An outstanding balance prevents archiving.

## Common tasks (MCP)

- "Add dinner at Tasca do Chico on Friday for the Lindens": `save_item` entity `event` `{title, date, time, kind:"restaurant", address, participants:[{id, weight}]}`; later `add_expense` with `plan_id` for the bill.
- "Jonas paid 84 € for the boat, split 50/30/20": `add_expense {title:"Boat", amount_eur:84, paid_by:"Linden", split:{mode:"percent", values:{"Jonas":50,"Clara":30,"Theo":20}}}`.
- "Put the travel cot in the Weber plane, then the Silva car": `save_item` entity `gear` `{id, route:[planeId, carId]}`.
- "Who paid for the hotel?": read the **expenses** list. A stay's `expenseId` is an optional link and is usually `null`; `null` means no expense is linked to it, **not** that the stay is unpaid.
- "The Rowans arrive at the house on Sunday at 18:00": `save_item` entity `stay` `{id, schedule:[…existing, {familyId, arriveDate, arriveTime}]}` (send the whole list; the booking link goes in `url`). Stay documents are uploaded in the app.
- "Who owes whom?": `get_balances`.

## REST fallback (curl)

```bash
API="${SPLITFAIRY_URL:?set SPLITFAIRY_URL to your deployment}/api/v1"; AUTH="Authorization: Bearer $SPLITFAIRY_PAT"
curl -s -H "$AUTH" "$API/trips"                                # list trips
curl -s -H "$AUTH" "$API/trips/$TRIP"                          # {trip, role}
curl -s -H "$AUTH" "$API/trips/$TRIP/settlement"               # {currency, balances, transfers, optimal}, amounts in cents
curl -s -H "$AUTH" -H 'content-type: application/json' -X POST "$API/trips" -d '{"name":"Algarve","start":"2026-10-01","end":"2026-10-08","currency":"EUR"}'
```

Every change to a trip is one command: `POST $API/trips/$TRIP/commands` with
`{"mutationId":"<new uuid>","entity":"<entity>","action":"save"|"delete","expectedVersion":<current item version, 0 when new>,"value":{...full item, "version":<same>}}`.
Entities include `family, person, event, shopping, gear, transport, stay, leg, expense, payment, trip`. Read the current item from `GET /trips/$TRIP` and send the full updated value. If the connection drops before you receive a reply, retry the same request with the same mutation ID. On a 409, re-read and review the current and proposed values before sending a new command. Expense payer and split totals must reconcile to `total` in cents. Over REST an amount paid in a currency other than EUR or USD is stored as `paid: {currency, total, rate}` instead of the three `entry…` fields; send it back unchanged, or `paid: null` if the trip currency was paid after all. **Use MCP `add_expense` for expenses** — building the command body by hand means supplying `value.id`, a `category` from `food|activity|transport|stay|other`, `payers[].familyId`, and `lines[].splits[].weights[]` as objects with their own `id`, and getting any of them wrong returns one error at a time. `add_expense` takes a title, an amount and a split and does the rest. Read prior versions at `GET /trips/$TRIP/expenses/$EXPENSE/revisions`.
