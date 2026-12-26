# Security review

**Approved** at pre-squash commits `467d93d` and `6d29e0e`.

- `@fastify/static` 11 answered 37 of 40 raw requests exactly as version 10. The other three asked for files planted with a leading dot, and it no longer serves those. Encoded paths, traversal and the private source maps were among the requests.
- In the lockfile only that library changed.
- Low, corrected: in a picture for feedback, a note equal to a label of the app stayed readable. The whole description is covered now.
