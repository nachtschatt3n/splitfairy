# v0.24.2 candidate: windows and tabs opened in quick succession

H22. The nightly run on v0.24.1 found it: one of 100 network interruptions failed, because the "Add person" window had closed by itself.

Closing a window steps back in the browser's history. That step lands a little later. Until then:

- A window opened next stays open. Before, the step closed it.
- A tab chosen next stays, and so does a window opened on it. Before, the step put the old tab back.
- Going to another tab and back keeps the right address.
- A back press that lands together with the step is followed, unless a tab was chosen meanwhile. Then that tab stays.
- A history change that the browser refuses does not switch the back button off.

The fault is older than v0.24.1. Nothing that had been saved was lost by it. No text, stored data or server code changes. Gates are in the [acceptance](acceptance.md).
