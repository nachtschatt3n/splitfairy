# Follow-up owner

The coordinator owns these. Record defects and automate a regression for each reproducible failure. Recheck at the next release.

Limits accepted with the plan:

- With few people, a size, a time or a function can show who it was. The overview is up to date when it is opened, so an administrator who opens it before and after a single report sees that report as the difference.
- One report for each device and day is what the app does. The server cannot check it without an ID, so it limits an account to 10 in 24 hours. A restart resets this.
- After a no on another device, an app that is still open counts on until its next start or its next sending. The server stores nothing of it.
- Anyone can send an invented crash. With real positions of the running build, somebody can fill the table within five days, and then new crashes are only logged. The administrator deletes one at a time.
- 500 invented reports from many addresses within five minutes keep a new real crash out of the overview and the log until the next write.
- A crash that cannot be sent is dropped. A day of use is dropped when no clear answer comes, so that it is never counted twice.
- After a rollback to v1.2.0, what the device had counted stays there, also after signing out. Nothing is sent. v1.3.0 deletes it for anyone else.
- A normal stop writes what was collected. A server that is killed loses the counts of the last few minutes, or everything since a running backup began.
- Collected reports do not wait for a backup that is started by hand.
- Positions in the code for Wise are dropped only for the build that the server runs. A position from an older build stays raw.
- An error in the few modules that load before the watcher, or a bundle that the browser cannot read, is not reported.

The follow-ups of [v1.2.0](../v1.2.0/improvements.md) stay open.
