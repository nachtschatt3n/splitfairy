// Capability probes for tests that shell out to the same tools the Ubuntu CI runner has.
//
// Three divergences exist between a developer's macOS machine and `ubuntu-latest`, and every one
// of them first presented as a mysterious product failure rather than as a missing tool:
//
//   1. `flock` ships with util-linux, which Homebrew keeps keg-only, so it is absent from the
//      default PATH even when installed. `scripts/backup.ts` spawns it by bare name.
//   2. `sha256sum` exists on macOS as /sbin/sha256sum but is NOT GNU coreutils: it rejects
//      `--check`, which the release workflow relies on.
//   3. /bin/bash is 3.2.57, where `set -e` does NOT exit on a failing `[[ ]]` conditional. CI runs
//      bash 5. A workflow guard built from `[[ ]]` therefore PASSES a test under /bin/bash while
//      doing nothing — the test would be validating the wrong interpreter, not merely failing.
//
// The rule these helpers encode: a missing tool may skip a test LOCALLY, with the reason named, so
// a real failure is never lost among environmental ones — and may NEVER skip in CI, where a silent
// skip would retire a release guard without anyone deciding to.

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter } from 'node:path';

const inCi = !!process.env.CI;

/** Fails the run outright when CI lacks a tool, instead of quietly skipping the test that needs it. */
function requireInCi(found: string | null, what: string, install: string): string | null {
  if (found || !inCi) return found;
  throw new Error(`CI must provide ${what}. Tests that need it may only be skipped locally. Install: ${install}`);
}

function firstExisting(candidates: string[]): string | null {
  return candidates.find(candidate => existsSync(candidate)) ?? null;
}

function onPath(name: string): string | null {
  // /bin/sh -c rather than shell:true, which concatenates argv unescaped and is deprecated.
  const found = spawnSync('/bin/sh', ['-c', `command -v "$1"`, 'sh', name], { encoding: 'utf8' });
  const path = found.stdout?.trim();
  return path && existsSync(path) ? path : null;
}

/**
 * A bash that shares CI's `set -e` semantics. Anything below 4.0 is rejected rather than used,
 * because bash 3.2 reports success for a workflow guard that never fires.
 */
export function workflowBash(): string | null {
  const candidates = [onPath('bash'), '/opt/homebrew/bin/bash', '/usr/local/bin/bash', '/bin/bash'];
  for (const candidate of candidates) {
    if (!candidate || !existsSync(candidate)) continue;
    const version = spawnSync(candidate, ['-c', 'echo ${BASH_VERSINFO[0]}'], { encoding: 'utf8' });
    if (Number(version.stdout?.trim()) >= 4) return candidate;
  }
  return requireInCi(null, 'bash 4 or newer (3.2 does not honour `set -e` for `[[ ]]`)', 'brew install bash');
}

/**
 * Directory holding a GNU `sha256sum`, for prepending to a child's PATH. macOS ships a BSD-flavoured
 * /sbin/sha256sum that wins on PATH and rejects `--check`, so this has to go in front of it.
 */
export function gnuCoreutilsBin(): string | null {
  const gnubin = firstExisting(['/opt/homebrew/opt/coreutils/libexec/gnubin', '/usr/local/opt/coreutils/libexec/gnubin']);
  if (gnubin && existsSync(`${gnubin}/sha256sum`)) return gnubin;
  // A system sha256sum is only usable when it is the GNU one.
  const system = onPath('sha256sum');
  if (system && spawnSync(system, ['--version'], { encoding: 'utf8' }).stdout?.includes('coreutils')) return '';
  return requireInCi(null, 'GNU coreutils sha256sum (the BSD one rejects --check)', 'brew install coreutils');
}

/**
 * Makes `flock` reachable by bare name for this test process, appending the keg-only util-linux
 * directory. Appending rather than prepending is deliberate: macOS ships no `flock` at all, so this
 * can only add the missing tool and can never shadow a system binary the rest of the suite uses.
 */
export function ensureFlock(): string | null {
  const found = onPath('flock');
  if (found) return found;
  const keg = firstExisting(['/opt/homebrew/opt/util-linux/bin', '/usr/local/opt/util-linux/bin']);
  if (keg && existsSync(`${keg}/flock`)) {
    if (!process.env.PATH?.split(delimiter).includes(keg)) process.env.PATH = `${process.env.PATH}${delimiter}${keg}`;
    return `${keg}/flock`;
  }
  return requireInCi(null, 'flock (util-linux)', 'brew install util-linux');
}

/** Reason string for `describe.skipIf`/`it.skipIf`, or '' when the capability is present. */
export function missing(capability: string | null, what: string): boolean {
  if (capability === null) console.warn(`SKIPPED: ${what} is not available on this machine — see docs/engineering/local-environment.md`);
  return capability === null;
}
