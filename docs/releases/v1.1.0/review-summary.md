# Code review

**Pending.** No code of this release has been reviewed. The plan was reviewed twice before anything was built.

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
