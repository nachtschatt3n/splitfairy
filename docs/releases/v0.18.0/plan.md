# v0.18.0 candidate: the trip rate is the switch

Gates are in [acceptance](acceptance.md). No schema change and no migration.

- **B21** Without a trip rate, no path takes a new or changed foreign amount. Recorded ones can still be edited, voided, restored or put into the trip currency. The rule and the offline outcome are in [decision 011](../../architecture/decisions/011-foreign-currency-entry.md).
- **B23** The other currency is no longer picked by its position in a list. `add_expense` takes it from the parameter the amount arrived in. No currency is added.
- **H17** Browser tests take a dollar receipt on a euro trip through the review screen and check the exact command it posts.

**Not in this release.** This version was planned as A09–12 (invitations) and C01–08 (account isolation). Both were found already built and shipped in earlier releases, so nothing here claims them. Their acceptance on two real devices is still open.
