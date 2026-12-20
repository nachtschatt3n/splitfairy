# Security evidence

Pending independent security review of the candidate.

The deliberate change in trust surface is the server rule on where a foreign reading may be stored.
v0.17.0 refused one on anything but a single-item expense without a receipt, because no screen could
correct a stored reading afterwards. This release allows it on a receipt-backed expense of any
shape, on the ground that voiding such an expense releases its receipt back to review, where it is
read and posted again. The reviewer should test that correction path rather than accept the
argument.

A receipt's currency is read from a vision model's answer. It is matched against a fixed pair of
known currencies and falls back to the trip's own on anything unrecognised or contradictory, so an
unexpected answer cannot introduce a third currency.
