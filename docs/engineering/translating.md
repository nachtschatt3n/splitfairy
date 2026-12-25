# Translating a screen

Background: [decision 013](../architecture/decisions/013-german-and-message-catalogue.md). Worked example: [`welcome.tsx`](../../apps/web/src/welcome.tsx) with [`i18n/welcome.tsx`](../../apps/web/src/i18n/welcome.tsx).

1. Find the catalogue your file imports from `apps/web/src/i18n`, or add one for a new area. Words that several screens share are in `i18n/common.tsx`.
2. Move each text to the catalogue. English stays exactly as it is, spaces and punctuation included. Whole sentences: parameters for values, JSX for a bold word or link.
3. Write the German text next to it and look at the screen at 375 px: German runs longer. Then run the check for your file, the type check and the existing tests, unchanged:

   ```sh
   I18N_CHECK=people.tsx npx vitest run tests/i18n-check.test.ts
   npx tsc --noEmit
   ```

4. [The pending list](../../tests/support/i18n-pending.ts) of unconverted files is empty and stays empty in a release.

## Rules

- `import {t} from './i18n/<area>.js'` and read `t.x` while rendering or in a handler. Never at the top of a file, and not in `useMemo` or `useState` that outlives a language change. A constant like `[['car','Car']]` becomes a list of keys plus `t.kinds[key]`.
- Do not name a local variable `t` in a file that imports it.
- Counts: `` n=>`${n} ${plural.de(n,'Tag','Tage')}` ``. After "seit", "in" and "vor" it is "Tagen".
- Do not change the case of a translated text or cut it up. Give the catalogue two texts instead.
- Never compare a displayed text or decide by it. Use a key.
- Dates, amounts, numbers and lists come from `common.tsx` or `format.ts`: `fmt`, `fmtTime`, `weekday`, `dateTime`, `formatCurrency`, `money`, `number`, `list`. Reading amounts: `cents`, `parseCents`, with `<AmountRead>` after the label.
- Errors: `errorText(error,t.couldNotX)`, also for a stored one. A refused foreign amount: `foreignClosed(currency)`.
- Text people typed, stored values, the CSV and activity records are not translated. Text that gets stored, like a proposed title, is written in the language of the person at that moment. Machine text that looks like a sentence gets `// i18n-ignore: reason` on its line.

## Words

Du, informal and short; "ihr" when the group acts together. Quotes are „so“, the ellipsis is one character, and a button is a verb at the end: "Ausgabe speichern".

| English | German |
| --- | --- |
| trip, vacation | Reise |
| trip picture | Reisebild |
| expense, Spend | Ausgabe, Ausgaben |
| settle up, balance | abrechnen, Saldo |
| repayment, mark paid | Rückzahlung, als bezahlt eintragen |
| share, split | Anteil, aufteilen / Aufteilung |
| paid by, owes, is owed | bezahlt von, schuldet, bekommt |
| posted (status), record, add the bill | eingetragen, eintragen, Rechnung eintragen; "gebucht" and "Buchung" are only for a stay |
| family, person, joining | Familie, Person, dabei |
| organizer, member, viewer | Organisator, Mitglied, Betrachter |
| receipt, item (receipt), scan | Beleg, Position, scannen |
| credit (reward, voucher or gift card on a receipt) | Gutschrift; not "Prämie", which is also an insurance premium, and not "Guthaben", which is a Wise balance. The printed label is not translated |
| discount or credit, get €20.00 off | Rabatt oder Gutschrift, 20,00 € sparen |
| total (receipt), charged | Summe, abgebucht |
| receipt inbox, combine, discard | Neue Belege, zusammenfügen, verwerfen |
| sales tax (added on top) | Verkaufssteuer |
| transport (category) | Transport |
| packing, lists, shopping list | Packen, Listen, Einkaufsliste |
| not decided (packing), anyone (shopping) | noch nicht verteilt, egal wer |
| cart | Einkaufswagen; "Wagen" alone could be the car |
| plan (tab), plan (event) | Plan, Programmpunkt |
| stay, booking cost | Unterkunft, Buchungskosten |
| arrive at, leave a stay | Anreise, Abreise |
| travel leg, car or flight | Strecke, Auto oder Flug |
| leaves, arrives (leg) | Start, Ankunft |
| void, restore | stornieren, wiederherstellen |
| archive, read-only | archivieren, nur ansehen |
| sync, offline, conflict | synchronisieren, offline, Konflikt |
| invitation, access | Einladung, Zugriff |
| activity (log), check for updates | Letzte Änderungen, auf Änderungen prüfen; "Aktivität" is only for a plan |
| exchange rate, trip currency | Wechselkurs, Reisewährung; "Ein USD ist so viele EUR wert" |
| link, unlink | verknüpfen, Verknüpfung lösen |
| transaction, statement (Wise) | Transaktion, Kontoauszug |
| the fairy | die Fee |
