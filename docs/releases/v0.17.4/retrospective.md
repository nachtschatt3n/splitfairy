# Retrospective

Carried from v0.17.2: a local pass is evidence about one machine, and a test that drives git inherits the host's git. The checker suite now owns its repository, which removes that class of failure instead of fixing it case by case.

Building the reopen feature against the real server exposed a defect the mocked tests had missed: answering an invitation made the app forget the last trip.
