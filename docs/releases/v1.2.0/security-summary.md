# Security review

**Not started.** An independent review of the shipped tree is required before the release. It should look at these points in particular:

- **Access.** Only browser sessions send and read. Only the administrator reads reports and pictures. An unknown and a foreign report get the same answer.
- **Large bodies.** The sender is known before a large body is read, and the limits count for each account.
- **The picture.** It is decoded within the existing limits and encoded again. No name, amount, note or photo is in it, also not as a shape, a colour or an attribute.
- **Wise.** No report, picture or log line tells that somebody has links.
- **Request IDs.** An ID sent by a client is ignored, and an ID in a report leads to a log line without a trip, a name or an address.
- **The copy for GitHub.** It has no sender, no text of the person and no picture.
