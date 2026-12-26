# Retrospective

Released on 26 December 2026. The rollout needed nothing by hand.

- **A text that exists in one language is half the work for the other.** Both English texts had been in the catalogue since v0.21.0 and were not used.
- **A changed text can be expected anywhere.** Two older tests looked for the old one and failed in CI, after the related tests had passed locally. Run the whole mocked suite before pushing when a text of the app changes.
- **Raw data can say more than words.** Replacing the stored record hid amounts in one case. Compare what is lost before removing it.
