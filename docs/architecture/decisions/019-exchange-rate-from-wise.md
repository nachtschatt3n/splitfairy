# 019. An exchange rate from Wise beside the typed one

**Status** Accepted, planned for [v1.4.0](../../releases/v1.4.0/plan.md) (B22). The operator approved fetching the rate from Wise on 26 December 2026. Extends [011](011-foreign-currency-entry.md) and [015](015-more-currencies.md), whose rules all still apply.

## What it does

Beside a rate field, a button asks for today's rate. The app shows what Wise says and from when it is. The field changes only when somebody takes the rate, and in the trip settings it still has to be saved. A saved rate is what the group agreed on, as before: it is never updated by itself, and saved expenses never change.

The same button works for all eleven currencies, not only EUR and USD, because the request is the same.

## Where the rate comes from

The server sends an [example quote](https://docs.wise.com/api-reference/quote/quotecreateunauthenticated.md) request to Wise. It needs no key and no account. Wise describes it as an illustration, without a promise for a transfer.

- **What goes out:** the two currencies and the amount 1,000. Nothing about the trip, the expense or the person. Wise sees the address of the server, not of the browser.
- **What comes back:** the rate and its time are read, the rest is ignored. The rate is rounded to the six decimals a rate may have.
- **What is refused:** another pair, no rate, a rate outside the limits, a time more than three days old or in the future, a redirect, an answer over 512 KB or slower than eight seconds. Then the app says that Wise gave no rate. It never uses 1:1, an older rate or a turned round one.
- **How often:** an answer is kept in memory for ten minutes for everybody. One address can ask 30 times a minute.

`RATES_URL` names the address. Empty switches it off.

## The source is not stored

The first plan was to store which service a rate came from. A rate is the group's own figure as soon as somebody takes it, whether they read it in a newspaper or fetched it here, and it can be changed afterwards. A stored source would then be wrong or would need rules of its own.

## Rejected

- **Setting the rate by itself.** Two people entering the same bill on two days would get two amounts nobody chose.
- **The rate of the day of an expense.** The example quote has only the present rate. The time beside the offer says so.
- **Asking from the browser.** Wise would see the address of every person.
- **A key for Wise.** The rate does not need one. Transactions do, see R04 in the [work queue](../../roadmap/backlog.md).
