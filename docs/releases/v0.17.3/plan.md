# v0.17.3 candidate — iPhone Duo

**Blocked, not started.** J01 needs an iPhone Duo simulator or device, and none is available. v0.17.4 and later versions have shipped, so this work will take a later version number. The plan below still applies.

Lane J: adapt the trip shell to the iPhone Duo outer display, where the system places its own
controls down the **trailing edge** and apps that have not adapted get a black bar there instead.
New lane letter, because A–H are in use; J rather than I, since `I01` and `101` are hard to tell
apart in grep output and in prose.

J01 measure what Safari actually reports on the device. J02 a regression viewport in the browser
matrix. J03 the trailing-edge rail. J04 keep clear of the reserved camera region. J05 logical
properties, so the edge is a variable. J06 acceptance on hardware.

Presentation only: no schema change, no API change, no money path, no migration. It is deliberately
kept out of [v0.18.0](../v0.18.0/plan.md), which already carries invitations (A09–12) and account
isolation (C01–08). Gates and evidence in [acceptance](acceptance.md); tooling in
[local environment](../../engineering/local-environment.md).

## What the device does

The outer display is 5.4 inches, 1398×2034 physical pixels, about **466×678 points** — wider and
shorter than the 393×852 of an iPhone 15. Apple moves the status bar, Dynamic Island, toolbar and tab
bar to the trailing edge there to preserve vertical space, and keeps them there on the inner display
in landscape so the experience does not jump as the device opens. The inner display in portrait keeps
ordinary horizontal bars.

Three details that a naive "move the nav to the right" would get wrong:

- **The edge is not always the right one.** In Split View on the inner display each app puts its
  controls on its own *outer* edge, so the left-hand app has controls on the **left**.
- **The camera is a reserved region** on the outer display, always present, vertically aligned with
  the controls on that edge. A rail that puts a tappable button under it is wrong.
- Controls stay on the same side in right-to-left languages, which is the opposite of what logical
  properties do by default.

## What we can and cannot use

Both of Apple's Duo documents are native-only. `ReservedRegion`, `ArrangementView` and
`ToolbarItemVisibilityPriority` have no web equivalent, and neither document mentions Safari, CSS or
the web at all. What this PWA has is the viewport, the orientation, `env(safe-area-inset-*)` — live
already, since `index.html` sets `viewport-fit=cover` — and a standalone manifest injected by
`vite-plugin-pwa`, so an installed Splitfairy runs full-screen and receives those insets.

**Do not build on the Viewport Segments or Device Posture APIs.** Safari 27.1 ships them behind a
feature flag that is off by default. Code keyed on them works on the machine of whoever enabled the
flag and nowhere else — a worse failure than not supporting the device, because it tests clean.

## J01 — Measure first (blocking)

**No layout code before this step.** The central unknown is whether Safari on the Duo reports a
non-zero `env(safe-area-inset-right)` on the outer display, and what viewport it reports. Nothing in
Apple's documentation answers it, because the documentation never mentions the web, and every later
step depends on the answer.

On the Xcode 27 Duo simulator, outer display, both as an installed PWA and as a Safari tab, record:
`innerWidth`/`innerHeight`, `100dvh`, all four safe-area insets, `orientation`, the computed
`aspect-ratio`, and whether enabling the segment flags changes any of them. Write the numbers into
the [device matrix](../../testing/device-matrix.md) — measured, with the date and the OS build, not
inferred from this document.

If the inset is non-zero, key the rail on it: that is the system telling us it has reserved the edge,
and it survives a device we have never seen. If it is zero, fall back to a shape query — a short
viewport at phone width — and record in the matrix that the signal is a proxy, so the next person
knows it is a guess with a measurement behind it rather than a fact.

## J02 — A viewport that fails

A `duo-outer` Playwright project at the measured size, WebKit, running `ux.spec.ts`, alongside
`iphone-landscape` and the iPad profiles. State its limit in the config where someone will read it:
**Playwright cannot emulate safe-area insets**, so this project proves the shape and the reachability
of every control, and proves nothing about the inset. The inset is J06's job, on hardware.

## J03–J05 — The rail

`.mobile-nav` is already a flex container of icon-and-label buttons, so this is CSS, not JSX: the rail
is the same six controls on a vertical axis, with `.content` trading `padding-bottom` for padding on
the same edge. Use logical properties (`inset-inline-end`, `padding-inline-end`) so the Split View
and right-to-left cases become one variable rather than a second stylesheet — and because the
right-to-left rule is inverted, pin the side explicitly there instead of letting the logical default
flip it.

Order the rail as Apple orders a toolbar: primary navigation at the top of the axis, and keep the
`.nav-alert` badge on Settle visible rather than letting it overflow, since it is the one control that
carries state. Follow the system's placement; do not invent a third pattern.

## J06 — Acceptance on hardware

The simulator cannot show whether the rail collides with the Dynamic Island or sits under the camera.
Both themes, 44px targets, no horizontal overflow, every control reachable one-handed, and the fold
transition observed rather than assumed — Safari switches back to a single viewport when the device
opens flat or closes, so the app will be resized, not reloaded.

## Out of scope

A two-pane layout for the inner display. That is Apple's split-view and arrangement-view pattern, and
on the web it is a navigation redesign rather than a layout tweak — it needs its own release and its
own acceptance. This release makes the device usable; it does not make it special.
