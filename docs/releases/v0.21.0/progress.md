# Handover

L02–06 are built on `feat/german`, which contains `release/v0.20.0` up to pre-squash commit `251389b`. The limits that release adds have codes and German texts too. Nothing is integrated yet, and no candidate commit or digest exists.

At pre-squash commit `c4e9896` the [code review](review-summary.md) required changes, the [security review](security-summary.md) approved, and a rollback rehearsal passed. All findings of the three are fixed. The final verdict of the code review is pending, and the security review has not seen the fixes.

Two readings of pre-squash commit `23df4d9` came before, one of the German wording and one of the code. The most important findings, all fixed: "Bezahlt" on a transfer that is still open, "noch offen" for items nobody has been given yet, an invitation email that pointed to a code it does not contain, and an amount hint that suggested what the field refuses.

Locally, type check, unit tests and build pass, and so do the mocked browser suite and the real-server suite at phone and desktop size, with one cached Chromium. The changed labels were looked at in screenshots 375 px wide, in light mode only. WebKit, Firefox and tablets are left to CI. No real phone was used.

CI on the integrated commit and deployment are outstanding until [metrics](metrics.json) says released.
