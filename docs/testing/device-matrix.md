# Screen evidence

Run all configured Playwright projects, including WebKit, Firefox, Chromium, iPad and landscape. The Android Chromium profile exercises usage, currency, viewer, organizer, split and offline workflows on an emulated Pixel 7. Separately record physical iPhone and Android camera, PWA restart, keyboard, offline and upgrade behavior. Verify both themes, 44px primary controls, legible inputs, no horizontal overflow, covered actions or serious accessibility violations.

## iPhone Duo — unmeasured

The Duo outer display belongs to the blocked [iPhone Duo plan](../releases/v0.17.3/plan.md), first numbered v0.17.3, and **no figure for it
has been measured yet**. Third-party specifications put it at about 466×678 points (5.4 inches,
1398×2034 physical pixels), but what Safari reports as the viewport, and whether it reports a
non-zero `env(safe-area-inset-right)` where the system reserves the trailing edge, is unknown: both
of Apple's Duo documents address only SwiftUI and UIKit and never mention the web.

Record here, from the device and not the simulator alone: `innerWidth`/`innerHeight`, `100dvh`, all
four safe-area insets, `orientation` and the computed `aspect-ratio`, for the outer display and the
inner display in both orientations, as an installed PWA and as a Safari tab, with the OS build and the
date. Note explicitly whether the layout ends up keyed on a measured inset or on a shape proxy, so the
next person knows which they inherited.

Do not key layout on the Viewport Segments or Device Posture APIs: Safari 27.1 ships both behind a
feature flag that is off by default, so code using them passes for whoever enabled it and fails for
everyone else.

