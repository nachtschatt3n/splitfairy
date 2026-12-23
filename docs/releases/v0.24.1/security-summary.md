# Security review

**Approved.** The review of the joined release at pre-squash commit `aecf4d9` found no critical or high issue. The check of the fixes at pre-squash commit `fc431a8` approved them, security included.

Confirmed:

- **Accounts.** After a session ended and another account signed in on the same device, nothing of the first account was shown or sent under the second, also with two tabs and an upload on its way.
- **Upload IDs.** Sending the ID of someone else's file again changes nothing. A viewer and an outsider are refused. The same ID in another trip is another file.
- **Invitations.** At most 300 attempts, 100 sent emails, 15 to one address and 5 for one trip in 24 hours for each sender, and 20 to one address from everybody. Parallel requests do not get past a limit.
- **Rollback.** One database was opened and edited by v0.23.0, v0.24.0 and this version in turn. All 18 backups were restored and verified.

Known and accepted: a stranger can use up the sign-in codes of an address, and with open sign-up attachments have no limit per account. Both are in the [follow-ups](improvements.md).

Not covered: attacks on the running production system, and a real mail server.
