# Security review

The crash reports were reviewed first, together with an earlier question about the size of the screen alone. The general question about how the app is used came later and was reviewed by itself.

## Crash reports

**Security approved** at pre-squash commit `48d04ac`, with three minor findings. **Privacy: changes required** there, and both **approved** at pre-squash commit `57f66e7`.

| Severity | Finding | Fix |
|---|---|---|
| High | A normal stop lost the collected crashes and sizes when somebody kept an unused connection open. The plan promises that they are written. | They are written before the server waits for connections, and such a connection ends after 10 seconds. |
| Low | The log named a crash in the code for Wise, and the overview did not. Together they told what had failed. | The line is written after the lookup, and such a crash has none. |
| Low | One network could write any number of log lines. | Equal crashes share a line, and the number between two writes is limited. |
| Low | A report counted as one of the running build as soon as it named it. | Its position has to lead to a line of the source. |
| Low | After a no, an app still open on another device sends one more size. The server refuses it. | The privacy text says so. |
| Low | Two texts did not say that feedback names the window size, and that a token can read the answer. | Corrected. |

## How the app is used

**Privacy: changes required** at pre-squash commit `de140be`, and **approved** with security at pre-squash commit `7bc4b79`.

| Severity | Finding | Fix |
|---|---|---|
| High | The question did not name everything that was counted: whether the app is installed was missing. | It is no longer counted. |
| Low | The privacy text said that nothing that failed is counted. A change kept on the device counts before the server answers. | Corrected. |
| Low | The setting showed the answers before the explanation. | The explanation comes first. |
| Low | Some German and English sentences read badly. | The English ones are corrected. The German question stays as the operator approved it. |

The later change to the name of the page in a report was reviewed too, at pre-squash commit `ca6104d`, without a finding about security or privacy.

## Confirmed

- **The open route.** The body, the memory, the rows and the cost of the lookup are limited. Forged addresses, line breaks and file names did not get through.
- **What a crash says.** No message, account, address or trip in the request, the database or the log.
- **The yes.** Nothing was stored without it.
- **Source maps.** None could be fetched, and none contains the text of the source.
- **Access.** Only the administrator reads or deletes, and only with a browser session.

A careful forger can fill the table within five days. See the [follow-ups](improvements.md).
