# Code review

**Changes required** for the first finished build, then **approved** at pre-squash commit `99957f5`, with one minor finding that is recorded in the [follow-ups](improvements.md). Recognising credits was built again after that. Its review asked for changes at pre-squash commit `89da6fb`, and the corrections were **approved** at pre-squash commit `2322edd`, with one remark about these records. An independent reader compared the records with the code and the measured outputs. A wrong count and two outdated sentences were corrected.

| Severity | Finding | Fix |
|---|---|---|
| High | If the plan's people changed while an expense waited offline, resubmitting it gave a family that no longer shared anything a part of the credit. | The conflict screen does not resubmit it and says where to go. |
| High | A refund slip with nothing but a credit could no longer be confirmed, although v1.0.0 could. | Such a line stays an item. |
| Medium | With one family on the trip a credit blocked Confirm. | It belongs to the payer. |
| Low | Labels with a hyphen, such as "Gift-Card", were not recognised, and ordinary discounts called "BONUS" were. | Corrected, with the labels as tests. |
| Low | No test held the promise that the model is asked as in v1.0.0. | A test runs v1.0.0 from its tag and compares the requests. |
| Low | A choice of the trip picture that failed late was not reported. The names of two buttons did not match their text. | Reported, and the text is the name. |

**An earlier version was dropped.** It asked the model for credits and used rules that removed lines. Its reviews found that these rules could lose a real voucher or a purchase without a question. That was corrected and approved, but the [measurement](../../engineering/receipt-reading.md#credits) after it showed a wrong total, so none of it ships.

Not covered: the reviewers did not run the model or Playwright. CI runs Playwright, and the measurement covers the model.

## Answers to the reviews of the plan

Everything is applied except where a line says otherwise.

### First review

1. Self-check drops a credit: applied, with the three tests.
2. Payer changed after posting: applied by blocking the change.
3. Shared credit pays an absent family: applied, in proportion. The answer is not cleared when items change, because it can no longer reach a family without items and the amounts are shown.
4. Cents with several credits: applied, goods first and no tolerance.
5. Older app shares silently: applied, separate field.
6. Invented credit lowers the total: applied, two equal choices.
7. Voucher before the total: applied, it is a credit wherever it is printed.
8. Payer family without weight: applied, fixed amount.
9. 500 lines and a malformed list: applied.

### Second review

1. Self-check: applied, including the skipped second reading.
2. Mixed targets: applied, in proportion instead of by weight.
3. No `owner` and no retargeting: applied with two special targets. The question is not asked again when the payer changes, because the answer means "the payer" and follows visibly.
4. One button for a difference: applied.
5. Effect on the buttons, and the German words: applied. The amounts appear once the rest is complete, because they cannot be calculated earlier.
6. Credits under "Paid by", payer named: applied.
7. Rule for the total: applied, unchanged in the prompt, and three fixtures added.
8. Criteria that cannot be tested: applied. The operator reads the texts.
9. Stricter measurement and two steps: applied.
10. Version, D16 and H20: applied, H20 included.
11. Skill and second old release: applied, both dropped.
