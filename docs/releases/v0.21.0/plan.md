# v0.21.0 candidate: German

Builds on v0.20.0. Gates are in [acceptance](acceptance.md). How it works and why is in [decision 013](../../architecture/decisions/013-german-and-message-catalogue.md); how to write a text is in [translating](../../engineering/translating.md). Together these are L02–06.

- **Catalogue.** A typed message catalogue with English and German next to each other. A missing German text does not compile, and a check finds text left in a screen.
- **Language.** The language belongs to the account, else it follows the device. It is set beside the name, survives an offline start and is not passed on to the next account on a shared device. It is stored in a new table, `user_language`, which v0.20.0 ignores, so a rollback needs no migration.
- **Screens.** Every screen, dialog and printed statement in German, with German dates, amounts and lists.
- **Amounts.** Typed amounts: German also reads `1.234,56`. An unclear `1.234` is refused in both languages, and German says what to write instead.
- **Errors and emails.** Refusals carry a stable code next to the unchanged English text, so the app can translate them. Emails go out in the language of whoever receives them, and in English to an address without a choice.

English wording stays the same, except for the new language setting and a neutral example name. When a changed stay is compared, the parts of one person's or family's share of the booking cost are now added up, in English too. The API and MCP answers only gain `code` and `params`. The CSV export stays the same in both languages.

**Not in this release.** A reading of the texts by someone outside the project on a real phone is part of [v1.0.0](../v1.0.0/acceptance.md). The pictures of the sign-in tour show the English app. A refused expense is still shown as its stored record in English. The pictures and the record are in the [work queue](../../roadmap/backlog.md). This version was planned as lane F; the recovery drill (F09) and the monitoring alert (F11) are now in [v1.0.0](../v1.0.0/plan.md).
