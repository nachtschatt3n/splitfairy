# Follow-ups

- Look for a base image with the corrected C library and then remove `.trivyignore.yaml`, at the latest on 31 January 2027. Look by the middle of January: Debian rates the fault as minor, so a fix may take longer, and then every image build stops.
- Let a person choose light or dark, if someone asks for it (M04 in the [work queue](../../roadmap/backlog.md)).
- Show the release number next to the build (M05).
- After a start without a connection, going from a trip to the trip list still shows the sign-in page while the connection is missing. Once it returns, the app now recovers by itself.
- The Wise suggestions, in v0.23.0, have to compare amounts in the new currencies.
- When the server is away for longer than the browser tries, live updates stop until the trip is opened again. The app still asks every 15 seconds.
- The comparison refuses a stay's offline edit as a whole when only its cost is in doubt. The other changes have to be typed again.
- A start on a personal device that fails slowly can put the next person back on the sign-in page. A reload brings them back. Compare the account before leaving, as elsewhere.
- A trip that is created late can close a dialog the next person has open, and an unfinished request can keep their buttons disabled until it ends.
- The check before sending a photo or document comes just before the file is prepared. Pass the account along with the request, as changes do.
- If the scan could not tell the currency and amounts were typed in an older version, the question is still about the paper.
