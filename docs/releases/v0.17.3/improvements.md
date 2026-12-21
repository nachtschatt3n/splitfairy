# Follow-up owner

Lane J owns the following evidence before sign-off: measured viewport and safe-area insets in the
device matrix, a `duo-outer` project that failed before the fix, hardware acceptance for the reserved
camera region and the Dynamic Island, and the right-to-left edge case.

Record defects and automate a regression for each reproducible failure. Recheck at the next release.

Carried in from v0.17.1 and v0.17.2 and still open: gate the trip-settings "Turn off" control for foreign entry
outside MCP `add_expense`, and deskew receipt images before sending them to the model. Neither
belongs in a presentation-only release — the first is a money-path guard needing its own adversarial
pass, the second is the receipt pipeline. They are listed here so they are not lost, not to be bundled.
