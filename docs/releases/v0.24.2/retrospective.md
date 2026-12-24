# Retrospective

- The nightly run failed about three hours after the release of v0.24.1. Nobody looked at it for more than twelve hours, because the observation of production covered only the app and its log. The nightly run belongs to the observation.
- One failure in 100 was a real fault. Hundreds of repeats on a fast machine passed. Holding back the step that arrives late showed the fault at once.
- The retrospective of v0.24.1 had noted that tests loaded a page while a window was still stepping back. The tests were made to wait. Nobody asked what happens to a person who does not.
