# Local environment

CI runs on `ubuntu-latest`. A developer machine is usually macOS. Four places where the two differ
have each cost real time, because every one of them first presented as a product failure rather than
as a missing or different tool.

This document exists so the next person recognises the shape in minutes instead of hours.

## Required tools

| Tool | Why | Install |
|---|---|---|
| `flock` (util-linux) | `scripts/backup.ts` takes an advisory directory lock by spawning it. Homebrew keeps util-linux **keg-only**, so it is absent from the default PATH even once installed. | `brew install util-linux` |
| GNU `sha256sum` (coreutils) | The release workflow uses `sha256sum --check`. macOS ships `/sbin/sha256sum`, which is **not** GNU and rejects `--check`. | `brew install coreutils` |
| `bash` ≥ 4 | `/bin/bash` on macOS is 3.2.57, where `set -e` does **not** exit on a failing `[[ ]]`. | `brew install bash` |

Without them, `npm test` still passes: the tests that need them skip, each naming what is missing.
Install all three to run the suite CI actually runs.

## The four divergences

**1. `flock` is keg-only.** Three test files call `createBackup`, which spawns `flock` by bare name.
Missing, it surfaces as `spawnSync flock ENOENT` from inside a backup test — which reads as a backup
defect. `tests/support/tools.ts` appends the keg directory to PATH for the test process. It appends
rather than prepends deliberately: macOS ships no `flock` at all, so this can only add the missing
tool, never shadow a system binary the rest of the suite relies on.

**2. `sha256sum` is not GNU.** macOS has a `sha256sum` on PATH, which is the trap — the tool is found,
so the failure is a usage error (`usage: sha256sum [-bctwz]`) deep inside an extracted workflow
script, not a "command not found" anyone would read as environmental.

**3. `/bin/bash` is 3.2, and `set -e` behaves differently.** This one is worse than a failure. Two
release-gate tests extract the guard scripts out of `.github/workflows/ci.yml` and run them. Under
bash 3.2 a failing `[[ ]]` does **not** stop the script, so a guard that correctly refuses a bad
input appears to pass it. The test was not merely failing on macOS — it was validating the wrong
interpreter. `workflowBash()` therefore *rejects* bash below 4 instead of falling back to it.

```bash
# bash 3.2 (/bin/bash on macOS)        # bash 5 (ubuntu-latest, brew)
set -e; [[ b == a ]]; echo REACHED     set -e; [[ b == a ]]; echo REACHED
# -> REACHED, exit 0                   # -> exit 1
```

**4. `/var` is a symlink to `/private/var`.** `createBackup` canonicalises its directories with
`realpath`, as a backup tool should. On macOS `tmpdir()` returns `/var/folders/...`, so a raw
`mkdtemp` path never equals the canonical path the product reports back, and any test asserting on
path identity silently misses. On Linux `tmpdir()` is `/tmp` and the two happen to agree, which is
why CI never saw it.

This is the one that had been recorded as a *product* defect — "backup retention reporting" — for
two releases. It was not. `createBackup` warns on a retention failure exactly as intended; the test
could not match its own path. Tests that hand a temp directory to code which canonicalises paths must
canonicalise it too:

```ts
work = await realpath(await mkdtemp(join(tmpdir(), 'sf-')));
```

## The rule for skipping

A missing tool may skip a test **locally**, with the reason named in the output. It may **never**
skip in CI. `requireInCi` in `tests/support/tools.ts` throws when `process.env.CI` is set and a
capability is absent, so a runner image that loses a tool fails the build instead of quietly
retiring a release guard. Verify that property after changing the helper:

```bash
CI=1 npx vitest run tests/release-gate.test.ts   # must FAIL, never report a skip
```

Probes are capability-based, not platform-based: a macOS machine with the three tools installed runs
the full suite, and a Linux machine missing one is caught just the same.
