# Incident response

1. Record when the problem began, what users and data are affected, and the running image digest. Keep raw logs, backups and identifiers in restricted storage.
2. Contain the affected channel. For access incidents, review grants, revoke affected access or tokens as authorized and account for open connections and previously downloaded data. For ledger or storage incidents, preserve the current data and pause affected writes if necessary.
3. Reproduce the issue with synthetic inputs. Choose a compatible rollback or a tested fix, and verify recovery on the affected channels. Check ledger totals and attachment references when restoring data.
4. Record the timeline, customer impact, cause, remediation and outstanding work. Keep committed evidence sanitized and obtain authorization before external communications or live changes.
