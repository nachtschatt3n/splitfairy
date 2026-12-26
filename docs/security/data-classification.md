# Data classification

| Data | Handling |
| --- | --- |
| Source code, docs and generated fixtures | Suitable for Git. Use synthetic identities and content in examples and tests. |
| Trip records, participant details, invitations and communications | Share within their authorized audience. Keep production samples and raw exports in private storage. |
| Links to Wise transactions | Private to the member who made them, also within the trip. Never put them in trip data, events, exports or logs. |
| Key for Wise | Secret of one person. Encrypted in a file of its own, never in answers, logs, exports or the app's backups. |
| Feedback and its pictures | For the installation administrator only. The text can contain anything the sender wrote. Never quote it, the sender or the picture in an issue, a log or a commit. "Copy for GitHub" leaves all three out. |
| Crash reports and how the app is used | For the installation administrator only. They name nobody, but with few people a time, a device, a rare size or a rarely used function can show who it was. The class, the line in the source and the build may go into an issue. Leave out the time, the browser and the device. |
| Receipts, attachments, photos, cached trip data and database backups | Restrict access like the trip data they contain. Use isolated environments for restoration. |
| OAuth or API credentials, mail credentials, session material and authentication secrets | Store in the appropriate private secret store. Keep out of Git, logs and evidence. |
| Raw code and security reviews, private operational configuration and incident evidence | Keep private. Commit sanitized conclusions, check results and non-sensitive references. |
