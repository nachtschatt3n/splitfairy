# Code review

**Changes required** at pre-squash commit `467d93d`, because of the first two findings. The corrections were **approved** at pre-squash commit `6d29e0e`. After that documents changed, and two browser tests that still expected the old texts.

| Severity | Finding | Fix |
|---|---|---|
| Medium | When somebody had left the trip, the description did not say who owed how much. The stored record had shown it. German had this gap since v0.21.0. | Both languages list the typed amounts. |
| Low | Decision 013 and a comment still said that English shows the stored record. | Corrected. |
| Low | A record that this version cannot read could end the page. No released version stores one. | It is shown as it is stored, and can be discarded. |
| Low | A full device can say "Your change was not kept" after "Discard". | Open, see the [follow-ups](improvements.md). |
| Low | The comparison can leave out the year. | Open. |
| Low | Percentages and shares are not listed when somebody has left. An adjustment of a stay can be read as the whole share. The amounts of a stay have no test. | Open. |

Not covered by the reviews: WebKit and Firefox, which CI runs.
