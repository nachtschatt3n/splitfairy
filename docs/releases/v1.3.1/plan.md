# v1.3.1 candidate: two English texts and a library

Builds on v1.3.0. Gates are in the [acceptance](acceptance.md).

- **L07.** When a change to an expense is refused, "Review my change" and the comparison describe it in words, with amounts such as €46.00. English showed the stored record with amounts in cents. German has had the words since v0.21.0. If the shares cannot be worked out, for example because somebody left the trip, both languages now list the amounts that were typed. A picture for feedback covers the whole description.
- **L08.** When a device is full, English says "This device has no room left. Your change was not kept." It showed the browser's own words, such as `QuotaExceededError`.
- **H23.** `@fastify/static` 11, which serves the files of the app. It no longer serves files whose name begins with a dot. The app has none.

No stored data, permission, calculation or wording in German changes. The server changes only in that library.
