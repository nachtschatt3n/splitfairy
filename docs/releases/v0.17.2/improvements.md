# Follow-up owner

H16 owns: confirming the deployed image answers `get_trip` with money first, measured against the real
trip rather than a fixture, and telling the session operating the assistant when it is live so the
original failing question can be re-asked.

Record defects and automate a regression for each reproducible failure. Recheck at the next release.

**Found by the pre-deploy baseline, and fixed in this release:** the assistant reported
`Hotel DFW 74,53 € (7.950 USD)` — reading `entryTotal` as whole dollars when it is integer cents, a
**100× overstatement** of a real foreign amount. Neither the tool description nor the skill said which
unit `entryTotal` uses. Both now say it explicitly, with the worked example. The ledger was always
correct; only the agent's reading of it was wrong, which is exactly the class of defect a tool
description exists to prevent.

**Also found by that baseline, and NOT ours to fix:** a stay's `note` field contains a booking PIN and
booking reference numbers in plain text, and `get_trip` carries them to every agent that reads the trip.
That is operator-entered trip data, not a code defect, but it is worth the operator knowing that the
default payload includes it.

**New from this release, and queued:** the `workbox-build` half of the `glob` override in
`package.json` does not take — `package-lock.json` still pins `glob@15.0.3` and `minimatch@11.0.13`
beneath it, and `npm ls glob` exits non-zero. Dev-only and pruned from the image, so nothing shipped is
affected, and deliberately not fixed here because regenerating the lockfile bumps 182 packages, 40 of
them runtime, including three majors and a downgrade. It needs a targeted change: dedupe
`workbox-build` onto the top-level `glob` without re-resolving everything else, then confirm
`npm ls glob` is clean.

**Also from this release:** three measurements in the first drafts of this record were produced by
re-implementing production logic in a throwaway script, and all three were wrong — the byte offset
(replicated the pre-fix section ordering), the dependency count (compared only keys present in both
lockfiles, missing three hoisted packages), and the serialisation figure. Measure by calling the real
code, or by serialising the real object, and say which of the two a number came from.

**Also from this release, found by CI and not by any reviewer:** the release-record checker was never a
CI step, and the suite that proves its checks can fail depended on a git identity and on tags that a
runner does not have. Both are fixed here (`record:check` runs in `verify`; the checkout takes
`fetch-depth: 0`; the fixture configures its own identity and names a tagless checkout as the cause).
The underlying mistake was mine and simpler: the gate was run, then the file it judges was edited in the
same commit, and the stale result was quoted as current. **Re-run the record checks after the last edit,
not before it** — and prefer a gate that runs in CI over one that runs in a shell.

**Open, deliberately not fixed in this release:** `apps/server/src/mcp.ts`'s `SECTIONS` docblock still
states the retracted defect story as fact — "It reported the trip had no expenses when it had four". The
records retracted that in favour of the path-dependent account, so the shipped tree and its record
disagree. It is an internal source comment that no agent or user ever reads, and correcting it would move
the bound source blob a second time and break the `sed '19,29d'` equivalence proof the mutation table
rests on, since the docblock sits outside the `ENTITY_GUIDE` literal. Fix it in the next release that
touches that file for its own reasons. Found by round 9, out of that round's delta, and recorded rather
than carried silently.

**Open, and not resolvable from here:** `acceptance.md` reports the v0.17.1 payload as 37,528 bytes in
one table and 37,493 in another, 35 apart, from two separate measurement runs of the same payload. The
record now says that the gap is unexplained and that no conclusion rests on it, which is accurate but is
not a reconciliation. Re-measure both from one run and keep a single figure, or drop the redundant
column. The likeliest cause — a placeholder host that changed length between runs — has already produced
one wrong figure in this record's drafts.

**Also open: `checkFindingTotals` is dormant, not satisfied.** No record in the tree claims a
`**N blocking findings**` total any more, so the check returns before comparing anything on all 56 files
and only its own test can make it fire. The checker now says so in its output rather than printing
"totals add up", which stops a dormant check from reading as a passing one — but a check that cannot fire
on real data is still only a test fixture's property. Either a record should claim a total the table
proves, or the check should be retired. Decide it at the next release rather than carrying another
check that cannot fail. This record deliberately does not number that series: three of its members are
checks inside the checker and one is the round 1 ordering regression test, the count has been stated
inconsistently in a commit message and this file, and four tallies in this record have already been
wrong. Describing them is enough.

Carried in and still open, not bundled here because this release is one file of runtime change:

- **Gate the trip-settings "Turn off" control for foreign entry outside MCP `add_expense`.** The
  control does not control: `mcp.ts` refuses a foreign amount when `trip.foreignRate` is unset, the
  REST path does not check at all. A money-path guard, so it needs its own adversarial pass rather
  than riding a release about serialisation.
- **Deskew receipt images before sending them to the model**, with the photo tier of
  `npm run receipts:score` as the measure. Receipt capture is lane D, which the committed
  [master plan](../../roadmap/master-plan.md) places in v0.20.0 — not v0.18.0, which carries lanes A
  and C. An earlier draft of this line said "v0.18.0 lane D" and was wrong on both halves.
- **The receipt review screen has no mutation-killing test.**
