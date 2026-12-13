# L01–09 localization pilot

The [roadmap](localization.md) groups the foundation and German into separate releases. This branch builds both for local evaluation. It reserves no stable version and changes no running deployment.

## How to try it

Choose Deutsch on the sign-in page, in the trip overview or under People and settings. Automatic follows the first supported browser language. An explicit preference is saved to the account and takes priority on the next login. A manual selection on the sign-in form initializes a newly created account. For returning accounts with no preference, a manual sign-in choice lasts for the session. Travelers choose independently. Select the language for a new invitation in its dialog. Existing recipients keep their saved preference.

For an offline check, enable personal-device access, switch languages and reopen the saved trip with the server unavailable. Disable personal-device access and check that the cached preference disappears. Only the authenticated account should be able to restore it. Use disposable fixtures throughout.

## Engineering handover

- L01–03 use English source messages as keys with named interpolation, optional context and separate ICU count templates. Both language packs are bundled with the app shell. Keep database and wire values independent of display text. A future extraction pass should assign stable IDs and generate typed parameter contracts before adding more catalogs.
- L04–05 cover sign-in, invitations, trip planning, travel, lists, people, spending, settlement, print, offline recovery and accessible labels. Machine CSV values stay stable. Browser formatting currently uses the selected language and existing date and time options. Independent region selection and translated installation assets remain open.
- L06–07 add the private [profile API](../architecture/api.md), localized mail and search. SQLite creates the optional user_languages table without updating legacy users or membership grants. Take a verified backup before promotion. Older builds can ignore the table. Roll back via GitOps to a compatible image and keep the table for a retry. Avoid downgrading an offline client with pending edits.
- L08–09 cover 1,215 distinct German web message keys plus seven ICU templates and separate server mail copy. The catalog check scans literal translation calls, JSX labels and text, conflicting translations and lost placeholders. During development, open `/?pseudo=expand` or `/?pseudo=mirror` to stress translated labels. Dynamic keys, old server prose and contextual meaning still require human review. Keep user text, server identifiers and provider error details outside translation keys.

## Remaining acceptance work

Before enabling a release, review the German in context with a fluent reviewer, exercise physical phone installation and offline updates, extend expanded and mirrored checks beyond sign-in, audit dynamic strings and assistant replies, and verify an actual rollback with a disposable copy. The English product tour screenshots and static PWA manifest still need localized variants. Schedule account and permission checks on the GitOps test deployment. Complete independent code and security reviews against the release candidate. Keep the separately deferred non-admin Mailpit check visible.

The next translation wave depends on these gates. Spanish, French, Italian and European Portuguese remain planned. See the [catalog register](localization-locales.csv) for later waves.
