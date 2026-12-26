# 013. German, with a typed message catalogue

**Status** Accepted. Every screen is converted, and [the list of exceptions](../../../tests/support/i18n-pending.ts) is empty. How to write a text for both languages is in [translating](../../engineering/translating.md).

## Texts

Each area has one file in [`apps/web/src/i18n`](../../../apps/web/src/i18n) with English and German next to each other in `messages(en,de)`. English gives the type, so a German text that is missing, extra or takes other parameters does not compile. A text is a string, a function, or JSX when a sentence contains a link or a bold word: sentences are never put together from pieces, because German orders them differently. Plurals use `Intl.PluralRules`.

A library was considered and not taken. Two languages, a typed object and forty lines of code need no message format, no extraction step and no loading. The catalogue is part of the one app bundle, which the service worker keeps anyway, so changing the language works offline. It costs a few kilobytes for everyone.

English wording did not change, and English output is the same to the byte. A [check](../../../tests/i18n-check.test.ts) reads the syntax tree of every converted file and fails on text, `Intl` or `toFixed` in it. New files are checked from the start.

## Which language

The account's choice, else the device's preferred languages, else English. The choice is stored in a new table, `user_language`, rather than a column of `users`: v0.19.0 opens the database, ignores the table and leaves it alone (tried with its store on a database with a choice in it), so rolling back needs no migration and loses no choice. A value this version does not know counts as none. `PUT /me` accepts an optional `language`; `null` goes back to following the device, and leaving it out changes nothing.

The app remembers the choice of the signed-in account in `localStorage`, because the first paint happens before the server answers. Signing in replaces it, also with nothing, and signing out removes it, so a shared device never greets one person in another's language. An expired session keeps it: the same person is expected back. On the first sign-in the name sheet proposes the language on screen, so that the emails match it. Later it is changed on the account page (since v0.22.0).

## Amounts

`1.234` is the dangerous one: 1234 in German, and 1.23 with a slip of the finger to anyone else.

- English reads what it always did: digits, then optionally one comma or dot and at most two digits.
- German reads all of that with the same value, and also an amount that is certainly grouped: dots between groups of three with a comma after them (`1.234,56`), or at least two such groups (`1.234.567`).
- One separator before exactly three digits is refused in both languages. German explains it and says what to write instead.
- Under each amount field German shows how a text with a dot was understood.

So no text has two values, whichever language is on, and a form or a saved receipt draft can change language halfway. The [tests](../../../tests/language.test.ts) check this for every short combination of digits and separators. The server still receives integer cents and never sees the text. Rates and shares stay as they are: their limits (1000 and 100) leave no room for a thousands dot, so a separator is always the decimal one. Amounts are filled in without grouping.

The CSV export is a machine format and stays the same in both languages, descriptions included. The printed statement is for people and is translated.

## Errors, emails and what stays English

A refusal is `{error,code,params?}`. `error` is the English text as before, so the API and MCP clients notice nothing; `code` is stable and listed in [`errors.ts`](../../../packages/domain/src/errors.ts). A form check with its own text has its own code; any other invalid input is `INVALID_INPUT`. A request refused before its route runs has a code as well: too large, too many parts, too often, or too much at once. The app has a text of its own for 413, because a proxy in between can send one too. The app translates by code, and by the known English text for refusals stored earlier. A text nobody translated is shown rather than hidden. Only a fault in the app's own code gives way to the general text of the screen, and only a request that failed is called a connection problem. A change that a full device could not keep has a text of its own, since v1.3.1 in English too. Where the code and the text of a stored refusal disagree, the text counts: v0.20.0 replaces only the text. A refused expense is described in words, since v1.3.1 in English too.

Emails use the language of the account that receives them, not of the person who caused them, and English for an address without an account or choice. The setting says so as long as nothing is chosen, because the app itself then follows the device.

MCP and logs stay English. Names, titles, notes and stored values such as `food` or `organizer` are never translated; only the labels for stored values are. A name the app proposes, such as “Unterkunft: Casa”, is stored in the language of the person who saves it.

## Consequences

Catalogue texts are read while rendering. A text kept in a module constant or in state stays in the old language; the check catches the constants. App logic must not depend on a displayed text. A file on the pending list leaves German screens mixed, so a release needs that list to be empty.
