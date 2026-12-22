# Acceptance

- A stale edit, removal or void is refused, shown next to the server's copy, and applied once after confirmation.
- After an item was added again, a second stale edit and a second stale removal that both expect version 1 change nothing, for a shopping item and a repayment.
- An edit saved from a form still open on a refused change is kept and compared, not sent.
- Saving trip settings, the exchange rate or a person keeps what someone else changed in the other fields. The same field changed twice is compared, and a rate nobody typed is not written.
- An open comparison closes when a newer version arrives. “On server” never shows edits that are only on this device.
- Queued changes that refer to a restored item follow it. Viewers and archived trips cannot send refused changes.
- In the synthetic photo tier every receipt is extracted with the right total. The clean tier does not get worse.
- Preparing one very tall page takes about as much memory as in v0.18.0, and long till receipts are still levelled.
- A crash sends one report with a known error class and nothing else, and the crash screen works when the report fails.
- An update after a start without the server reopens the section that was open.
- Type check, unit suite, build and the full Playwright matrix pass in CI on the tagged commit.
- Independent code and security reviews approve the shipped tree.

**Not done: a test on two real devices.** Conflicts were exercised between one browser and changes written to the server, and between two browser contexts on one machine.

**Not done: a real receipt photo.** Deskewing was scored on synthetic receipts only.
