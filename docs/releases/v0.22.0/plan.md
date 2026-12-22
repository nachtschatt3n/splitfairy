# v0.22.0 candidate: more currencies and an account page

Builds on v0.21.0. Gates are in [acceptance](acceptance.md).

## B24, currencies

An amount can be paid in nine more currencies: GBP, CHF, CAD, AUD, SEK, NOK, DKK, PLN and CZK. The group sets one rate for each on the trip, and an amount is converted once, when it is saved. A trip still settles in EUR or USD, and a currency without a rate takes no new amounts. The rules are in [decision 015](../../architecture/decisions/015-more-currencies.md), the worked amounts in [currency cases](../../testing/currency-cases.md).

## M02–03, the account page

`/account` gathers what belongs to a person and not to a trip. It opens from the trip list, from People in a trip and from the sidebar.

- **M02, what is on it.** Name, email and language. Dates and times on this device. Whether this is a personal or a shared device, and what that means. Access tokens for assistants. The running build and a check for a newer one. Signing out.
- **M03, a real address.** Back, forward, reload, a link and a start without a connection on a personal device work. A trip that was open stays open behind the page. After a start without a connection the page shows the device's own settings and fills in the rest when the server answers.

The language moved out of the name sheet, which is now shown only at the first sign-in and still asks for both. An update no longer reloads the app while a new token is on screen or a changed name is not saved.

**What stays in the trip.** Members, invitations, trip settings with the look of the trip, sync and refused changes. The administrator's settings are about the installation, not the person, and also stay under People.

**No new data.** The server is unchanged by M02–03. Offline, the page does not know the name or email, because storing them on the device would be new personal data. There was no light or dark setting to move: the app follows the device, and the page says so. It names the build, not the release, because an image is built before its version is chosen.

## Also changed

- With the app open on a trip, stopping the server waited 15 seconds and ended with an error. It now ends the live connections first, exits with 0 and closes the database. This was older than v0.22.0.
- **After a rollback, check the receipts scanned meanwhile.** An older version reads a foreign receipt as the trip currency, and upgrading again does not correct it. Amounts typed there into a review of a foreign receipt are asked about ([decision 015](../../architecture/decisions/015-more-currencies.md)).

- **One exception in the vulnerability scan**, approved by the operator on 22 December 2026 and valid until 31 January 2027. CVE-2026-146838 in the C library has no fixed version in Debian 13. It needs a locale that uses CP1255 or CP1258, and the image contains no locales. The build fails if it ever does. The rules are in the [release gate](../../engineering/release-gate.md).

**Not in this release.** The Wise links, which were planned here, are now v0.23.0. They wait for one fact from the operator.
