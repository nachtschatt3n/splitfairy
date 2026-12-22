# Handover

L02–06 are built on `feat/german`, which contains `release/v0.20.0` up to `18472c8`. The limits that release adds have codes and German texts too. Nothing is integrated yet, and no candidate commit or digest exists.

Two readings of pre-squash commit `23df4d9`, one of the German wording and one of the code, found no blocking defect. All of their findings are fixed. The most important ones: "Bezahlt" on a transfer that is still open, "noch offen" for items nobody has been given yet, an invitation email that pointed to a code it does not contain, and an amount hint that suggested what the field refuses. These readings came before the fixes, so they do not replace the reviews of the candidate.

Locally, type check, unit tests and build pass, and so do the mocked browser suite and the real-server suite at phone and desktop size, with one cached Chromium. The changed labels were looked at in screenshots 375 px wide, in light mode only. WebKit, Firefox and tablets are left to CI. No real phone was used.

Reviews and deployment are outstanding until [metrics](metrics.json) says released.
