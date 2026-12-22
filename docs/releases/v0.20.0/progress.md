# Handover

D13–15, E10, F10 and F12 are integrated on `release/v0.20.0`, and both reviews approved. CI on the merged commit and deployment are outstanding until [metrics](metrics.json) says released.

Peak of the server process in the Linux image with 512 MB and one CPU, in MB, at pre-squash commits `02a8a0b` and `511a939`:

| | Before | After |
|---|---|---|
| one ordinary receipt | 302 | 181 |
| one very long receipt | 344 | 212 |
| the worker busy during six uploads | 430 | 284 |
| the most costly pages accepted | not measured | 383 |

In the last case the container also filled up with file cache and reached its limit, which Linux handled by dropping cache. Nothing was killed.
