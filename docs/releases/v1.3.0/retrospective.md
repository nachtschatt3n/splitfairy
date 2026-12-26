# Retrospective

Released on 26 December 2026. The rollout needed nothing by hand.

- **The reviews of the earlier plan paid off again.** They had measured the source maps and the backup, so the build had no surprise there.
- **A promise about stopping needs a test with a client that does not leave.** Every test stopped a server that nobody was connected to.
- **A question belongs to the operator before it is built.** The narrow question about the screen size was built and reviewed, and then replaced by a general one.
- **A log and an overview are read together.** Each was harmless about Wise. The difference between them was not.
- **Stop only processes you started.** Two reviewers ended test servers of others, because they searched for a name instead of a process number.
- **A run across midnight finds tests that mix time zones.** One browser test took the date in UTC and failed in the first hour of the day. One comparison of two pages failed once because midnight came between them. It passed on the next run and was not changed.
- **A test that fails now and then can be right.** CI found a crash reported with the page "other". A button pressed in the first moment came before the page had its name. Slowing the test down did not show it. Pressing the button as soon as it exists did, every time.
- **A small fix late at night needs its review too.** The fix for that crash broke the name of an open form, all tests passed, and only the review noticed.
- **Release tools do not belong in a folder that is cleaned every night.** The scripts were gone at midnight, and a copy kept elsewhere was used.
