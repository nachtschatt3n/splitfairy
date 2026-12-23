# Retrospective

- Every release since v0.17 had independent reviews, each of its own changes. Faults that lay between features, or were older than the reviews, stayed. A review of the whole app belongs before each major release.
- The offline tests cut the connection. None left a request without an answer, which is what a weak signal does.
- The first fix of three lanes out of three was sent back. One fix had opened a new fault worse than the one it closed: a packing item for one family was first sent to everyone.
- The form for repayments needed five corrections. The first ones treated single cases. It held once every unconfirmed repayment was tracked on its own. When a second correction of the same place is needed, look at the model behind it first.
- Two browser tests loaded a page while a closed dialog was still stepping back in history. The record of v0.24.0 had noted a test that passed only when repeated, for the same symptom. A test that needs a second try has a cause, and it should be found then.
