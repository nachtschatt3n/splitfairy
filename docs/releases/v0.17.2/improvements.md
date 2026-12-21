# Follow-up owner

H16 owns: confirming the deployed image answers `get_trip` with money first, measured against the real
trip rather than a fixture, and telling the session operating the assistant when it is live so the
original failing question can be re-asked.

Record defects and automate a regression for each reproducible failure. Recheck at the next release.

Carried in and still open, not bundled here because this release is one file of runtime change:

- **Gate the trip-settings "Turn off" control for foreign entry outside MCP `add_expense`.** The
  control does not control: `mcp.ts` refuses a foreign amount when `trip.foreignRate` is unset, the
  REST path does not check at all. A money-path guard, so it needs its own adversarial pass rather
  than riding a release about serialisation.
- **Deskew receipt images before sending them to the model** (v0.18.0 lane D), with the photo tier of
  `npm run receipts:score` as the measure.
- **The receipt review screen has no mutation-killing test.**
