# Retrospective

Written before the release, on 25 December 2026. The rollout that evening went through on the first try, 88 minutes after the final push.

- **Reviewing the plan paid off.** Four reviews of the plan found that it was too large for one release, that the button had no place on a phone, and that colours and widths give away amounts. All of that was changed on paper.
- **A test drawing came before the build.** The picture was tried in three browser engines first. It showed that one of two ways to load it does not work in Chromium and WebKit.
- **"Left out" is not "invisible".** Leaving out the mark for Wise still showed it through the height of the form, and the first fix showed something else. Compare whole pictures of two states, scrolled too, instead of searching for words.
- **Run the browser tests again after a small late change.** Marking the name of a trip took a few characters and broke a test that had passed an hour before.
