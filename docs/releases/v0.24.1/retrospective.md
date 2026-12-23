# Retrospective

- Every release since v0.17 had independent reviews, each of its own changes. Faults that lay between features, or were older than the reviews, stayed. A review of the whole app belongs before each major release.
- The offline tests cut the connection. None left a request without an answer, which is what a weak signal does.
- The first fix of three lanes out of three was sent back. One fix had opened a new fault worse than the one it closed: a packing item for one family was first sent to everyone.
