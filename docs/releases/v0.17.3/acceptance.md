# Open acceptance criteria

Lane J ships when the trip shell is usable on the iPhone Duo outer display with its controls on the
system's own edge, and when the evidence says so from hardware rather than from a simulator.

Gates:

- **Measured, not inferred.** The viewport, `100dvh` and all four safe-area insets recorded from the
  Duo outer display, as an installed PWA and as a Safari tab, with the OS build and date, in the
  [device matrix](../../testing/device-matrix.md). This gate blocks every other one.
- **A failing viewport first.** The `duo-outer` Playwright project reproduces the cramped layout
  before the CSS lands, and passes after. A project that never failed proves nothing.
- **No regression elsewhere.** `iphone-webkit`, `iphone-landscape`, `ipad-portrait`, `ipad-landscape`
  and the desktop projects unchanged.
- **Reserved regions respected.** No tappable control under the outer camera or the Dynamic Island,
  checked on hardware.
- **Both edges.** The rail renders on the correct edge in a right-to-left locale, where the system
  rule is the opposite of the logical-property default.
- **Both themes, 44px primary controls, no horizontal overflow, no serious accessibility violation**,
  per the existing screen-evidence rules.
- **The fold observed.** The device opened flat and closed again while the app is in the foreground,
  confirming it resizes rather than reloads and loses no unsaved entry.

Use the [test gates](../../testing/strategy.md) and [shared evidence](../integration.md). Record
reruns against the exact release, review dispositions and deployment read-back. No acceptance claim
is made from the simulator alone.
