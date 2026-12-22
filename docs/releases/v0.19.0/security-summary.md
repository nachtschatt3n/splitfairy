# Security review

**Approved** at `04b4334`, and again for the later fixes at `cff25fc`.

Private items did not leak through comparisons, and the server refused every role, archive and ownership bypass tried when reapplying changes. The crash endpoint, which works signed out, logged only an allowlisted error class and held its size and rate limits. Decompression bombs were not decoded.

Follow-up: a receipt of eight very long pages can still need more memory than a small container has. This release more than halves it. Memory was measured on macOS, not in the Linux image.
