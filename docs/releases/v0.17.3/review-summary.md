# Code review pending

Planned reviewer is Claude. Bind the independent review to the candidate commit and digest. Record
model, findings, fixes, regression results and blockers.

Two things for the reviewer to attack specifically. First, whether the rail is keyed on a measured
signal or on a device-shaped guess dressed as one — and whether the code says which it is. Second,
whether anything reaches for the Viewport Segments or Device Posture APIs, which are behind a Safari
feature flag and therefore pass on the author's machine and fail everywhere else.
