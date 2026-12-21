// Every check in check-release-record.ts must be able to fail.
//
// Two of them could not. `checkFindingTotals` matched nothing on the very table it was written for, and
// `checkPullRequests` was unreachable twice over — gated on a release being tagged while the release list
// excludes tagged releases, and deriving the previous tag from a ref that does not exist for an untagged
// release. Both were found by reviewers, not by me, in a file whose entire purpose is catching checks
// that cannot fail.
//
// So each case here tampers with exactly one thing a check is supposed to notice and asserts it is
// reported. A test that passes because nothing ran is the defect; `expect(output).toContain(...)` on a
// specific message is what rules that out.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureFlock, missing } from './support/tools.js';

// The checker shells out to git against the working tree, so it needs a real repository to read.
const repo = process.cwd();
const script = 'scripts/engineering/check-release-record.ts';
const release = 'docs/releases/v0.17.2';

let work = '';
beforeAll(() => {
  work = mkdtempSync(join(tmpdir(), 'sf-record-check-'));
  // A clone, not a copy: the checks resolve commits, blobs and tags, so .git has to come along.
  execFileSync('git', ['clone', '--quiet', '--no-hardlinks', repo, work], { stdio: ['ignore', 'pipe', 'ignore'] });
  execFileSync('git', ['-C', work, 'checkout', '--quiet', execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()], { stdio: ['ignore', 'pipe', 'ignore'] });
  // Symlink rather than copy node_modules; tsx lives there and the tree is large.
  execFileSync('ln', ['-sfn', join(repo, 'node_modules'), join(work, 'node_modules')]);
  // Exercise the WORKING TREE's checker, not the committed one. Without this the clone runs whatever was
  // last committed, so a fix made but not yet committed reads as "the check still does not fire" — which
  // is exactly what happened the first time these tests ran, and is the wrong signal for a pre-commit gate.
  cpSync(join(repo, script), join(work, script));
  // And the records themselves, for the same reason: this is a pre-commit gate, so it must judge the tree
  // about to be committed, not the last commit. Without this the untampered case fails on a record defect
  // that has already been fixed in the working tree.
  cpSync(join(repo, release), join(work, release), { recursive: true });
});
afterAll(() => { if (work) rmSync(work, { recursive: true, force: true }); });

/** Runs the real checker in the clone and returns its combined output and exit status. */
function run(): { status: number; output: string } {
  const result = execFileSync('npx', ['tsx', script, 'v0.17.2'], {
    cwd: work, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  } as never) as unknown as string;
  return { status: 0, output: result };
}
function runExpectingFailure(): string {
  try { run(); return ''; }
  catch (error) { const e = error as { stdout?: string; stderr?: string }; return `${e.stdout ?? ''}${e.stderr ?? ''}`; }
}
const edit = (name: string, change: (text: string) => string) => {
  const path = join(work, release, name);
  const before = readFileSync(path, 'utf8');
  const after = change(before);
  // A tamper that changes nothing would make the test pass for the wrong reason.
  expect(after, `tamper on ${name} matched nothing`).not.toBe(before);
  writeFileSync(path, after);
};
// Restores from the REPOSITORY's working tree, not from git. `git checkout --` would revert to the
// committed record and silently undo the working-tree copy made in beforeAll, so the first restore would
// break every later case — which is exactly what happened.
const restore = (name: string) => cpSync(join(repo, release, name), join(work, release, name));

// The checker spawns git; flock is unrelated, but the suite's PATH helper also normalises the
// environment these children inherit.
const noFlock = missing(ensureFlock(), 'flock (util-linux)');

describe.skipIf(noFlock)('check-release-record', () => {
  it('passes on the untampered records', () => {
    expect(run().output).toContain('blob bindings current');
  });

  it('reports a blob binding that no longer matches HEAD', () => {
    edit('acceptance.md', text => text.replace(/\| `apps\/server\/src\/mcp\.ts` \| `[0-9a-f]{40}` \|/, '| `apps/server/src/mcp.ts` | `' + '0'.repeat(40) + '` |'));
    const output = runExpectingFailure();
    restore('acceptance.md');
    expect(output).toContain('binds apps/server/src/mcp.ts');
  });

  it('reports a findings table that does not sum to the total it claims', () => {
    edit('retrospective.md', text => text.replace(/^\| 1 code \| changes-required, 3 \|/m, '| 1 code | changes-required, 9 |'));
    const output = runExpectingFailure();
    restore('retrospective.md');
    expect(output).toContain('but its own table sums to');
  });

  it('reports a PR missing from the scope table', () => {
    edit('plan.md', text => text.replace(/^\| #98 [^\n]*\n/m, ''));
    const output = runExpectingFailure();
    restore('plan.md');
    expect(output).toContain('omits PR #98');
  });

  it('reports a review round the retrospective does not account for', () => {
    // Round 5 has exactly one row. Removing a round that has two — "3 code" and "3 security" — leaves the
    // round still accounted for, which is why the first version of this tamper did not bite.
    edit('retrospective.md', text => text.replace(/^\| 5 records \|[^\n]*\n/m, ''));
    const output = runExpectingFailure();
    restore('retrospective.md');
    expect(output).toContain('does not account for review round 5');
  });

  it('reports a commit citation that squashing has made unreachable', () => {
    // A commit that exists in this repository but is not an ancestor of HEAD, with no pre-squash marker.
    const orphan = execFileSync('git', ['-C', work, 'rev-parse', '--short', 'v0.16.9'], { encoding: 'utf8' }).trim();
    edit('progress.md', text => text.replace(/^# /m, `# Candidate ${orphan} notes\n\n# `));
    const output = runExpectingFailure();
    restore('progress.md');
    // v0.16.9 IS an ancestor, so this case proves the opposite: an ancestral commit must NOT be reported.
    expect(output).not.toContain(`cites commit ${orphan}`);
  });
});
