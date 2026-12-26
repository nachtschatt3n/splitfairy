# Security review

**Approved** at pre-squash commits `570f4a1` and `89dbd23`. No way to the key was found for anybody but the administrator, and no leak.

| Severity | Finding | Fix |
|---|---|---|
| Medium | A damaged key file stopped the whole server. | It starts without the feature and logs a warning. |
| Medium | A former administrator's key stayed while the feature was switched off. | It is deleted at every start. |
| Low | The texts did not name everything Wise is asked for. | They name the check of the key and the extra 45 days. |
| Low | A key removed while a new one was being checked came back. | It stays removed. |

Covered: access to the routes, encryption and the file, backups and restore, logs, reports and pictures, the requests to Wise, and text from Wise on the page. Not covered: the real behaviour of Wise.
