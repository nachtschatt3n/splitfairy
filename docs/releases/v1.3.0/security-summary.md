# Security review

**Not started.** An independent review of the shipped tree is required before the release. It should look at these points in particular:

- **The open route.** What anyone can write without an account, how much, and whether it can push out real crashes.
- **What a crash says.** No message, account, address, trip or hint of a link to Wise, in the request, the database or the log.
- **The yes.** Without it nothing is sent and nothing is counted.
- **No link to a person.** Neither table nor the trace in feedback joins a crash or a size with an account.
- **Source maps.** None is served.
- **Access.** Only the administrator reads or deletes, and only with a browser session.
