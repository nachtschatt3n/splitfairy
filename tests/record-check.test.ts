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
//
// The repository under judgement is SYNTHETIC and built here from nothing. It used to be a clone of this
// one, judged on the live v0.17.2 record, and that broke five ways: the git identity, the tags, the
// presence of origin/main and the position of main were all inherited from whichever host ran it, and the
// moment v0.17.2 was tagged the checker would rightly have called it history and failed every case. The
// live records have their own CI step, `npm run record:check`; this file is only about the checker.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// The working tree's checker, run in place, so a fix not yet committed is the one being tested.
const script = resolve('scripts/engineering/check-release-record.ts');
const tsx = resolve('node_modules/tsx/dist/cli.mjs');

const previousTag = 'v1.0.0';
const version = 'v1.1.0';
const release = `docs/releases/${version}`;

// Nothing from the host's git may reach the fixture: not GIT_DIR or GIT_INDEX_FILE from a hook that is
// running this suite, not a global commit.gpgsign or core.hooksPath, not an identity a CI runner lacks.
// The dates are fixed so every commit hash is the same on every run: SHA in the checker ignores a hash
// with no letter in it, and a hash that varies would make the citation cases depend on luck.
const env: NodeJS.ProcessEnv = {
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))),
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'record check fixture',
  GIT_AUTHOR_EMAIL: 'record-check@splitfairy.invalid',
  GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z',
  GIT_COMMITTER_NAME: 'record check fixture',
  GIT_COMMITTER_EMAIL: 'record-check@splitfairy.invalid',
  GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
};

let work = '';
function git(...args: string[]): string {
  const result = spawnSync('git', args, { cwd: work, env, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`fixture: git ${args.join(' ')} exited ${result.status}: ${result.stderr}`);
  return result.stdout.trim();
}
function write(path: string, text: string) {
  mkdirSync(dirname(join(work, path)), { recursive: true });
  writeFileSync(join(work, path), text);
}
function commit(subject: string): string {
  git('add', '--all');
  git('commit', '--quiet', '-m', subject);
  return git('rev-parse', 'HEAD');
}

/** The release record as committed. Cases tamper with the working copy and put this back. */
const record: Record<string, string> = {};

beforeAll(() => {
  work = mkdtempSync(join(tmpdir(), 'sf-record-check-'));
  // Empty template: an installed one can carry hooks. sha1 named because the checker matches 40-digit
  // hashes, and git's default object format is not this fixture's to assume.
  git('init', '--quiet', '--template=', '--object-format=sha1', '--initial-branch=release');

  // The shipped release. Its record is stale on purpose, binding a blob that never existed: it can only
  // pass by being recognised as history.
  write('src/ledger.ts', 'export const total = 0;\n');
  write(`docs/releases/${previousTag}/acceptance.md`, `| \`src/ledger.ts\` | \`${'0'.repeat(40)}\` |\n`);
  const base = commit('Start the ledger (#10)');
  git('tag', previousTag);

  write('src/ledger.ts', 'export const total = (cents: number[]) => cents.reduce((a, b) => a + b, 0);\n');
  const feature = commit('Total a trip in whole cents (#11)');
  write('src/label.ts', "export const label = 'Total';\n");
  commit('Label the total (#12)');

  Object.assign(record, {
    'acceptance.md': `# Acceptance

| File | Blob |
| --- | --- |
| \`src/ledger.ts\` | \`${git('rev-parse', 'HEAD:src/ledger.ts')}\` |
`,
    'plan.md': `# Plan

## What this release actually contains

| PR | Change |
| --- | --- |
| #11 | Total a trip in whole cents |
| #12 | Label the total |
| #13 | This record |
`,
    'progress.md': `# Progress

Built on ${feature}.
`,
    // Round 2 is recorded only here and round 3 only in the security summary, so the untampered case
    // fails if the checker stops reading either file.
    'review-summary.md': '# Code review\n\n## Round 1\n\nThree findings.\n\n## Round 2\n\nTwo findings.\n',
    'security-summary.md': '# Security review\n\n## Round 1\n\nClean.\n\n## Round 3\n\nClean.\n',
    // The verdict cells are the shapes real records use, and the count is the LAST integer in each.
    'retrospective.md': `# Retrospective

There were **5 blocking findings** in total.

| Round | Verdict |
| --- | --- |
| 1 code | changes-required, 3 |
| 1 security | clean, 0 |
| 2 code | **runtime clean, 0** / records 2 |
| 3 security | clean, 0 |
`,
  });
  for (const [name, text] of Object.entries(record)) write(`${release}/${name}`, text);
  commit('Open v1.1.0 (#13)');

  // Main is where it is while a release is in flight: behind HEAD, at the last one shipped.
  for (const ref of MAIN_REFS) git('update-ref', ref, base);
});
afterAll(() => { if (work) rmSync(work, { recursive: true, force: true }); });

/** Runs the real checker in the fixture, over every release if none is named, and returns its exit status and combined output. */
function check(args: string[]): { status: number | null; output: string } {
  const result = spawnSync(process.execPath, [tsx, script, ...args], { cwd: work, env, encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}
// The status is asserted in both directions: a run that unexpectedly passes prints nothing a case is
// looking for, and any `not.toContain` on that would be vacuous.
function passing(args = [version]): string {
  const { status, output } = check(args);
  expect(status, output).toBe(0);
  return output;
}
function failing(args = [version]): string {
  const { status, output } = check(args);
  expect(status, output).toBe(1);
  return output;
}

/** Runs `body` with some record files changed, and puts them back however it ends. */
function tampered(changes: Record<string, (text: string) => string>, body: () => void) {
  try {
    for (const [name, change] of Object.entries(changes)) {
      const after = change(record[name]);
      // A tamper that changes nothing would make the test pass for the wrong reason.
      expect(after, `tamper on ${name} matched nothing`).not.toBe(record[name]);
      write(`${release}/${name}`, after);
    }
    body();
  } finally { for (const name of Object.keys(changes)) write(`${release}/${name}`, record[name]); }
}
const staleBlob = (text: string) => text.replace(/`[0-9a-f]{40}`/, `\`${'0'.repeat(40)}\``);
const withoutPr12 = (text: string) => text.replace(/^\| #12 [^\n]*\n/m, '');

// Both arms of onMain matter: a checkout of main has refs/heads/main where CI's workspace has
// refs/remotes/origin/main, and a one-armed check would cover only whichever the author ran in.
const MAIN_REFS = ['refs/remotes/origin/main', 'refs/heads/main'] as const;
/** Points `atHead` at HEAD and removes every other main ref for the duration of `body`. */
function withMain(atHead: readonly string[], body: () => void) {
  const saved = MAIN_REFS.map(ref => [ref, git('rev-parse', ref)] as const);
  try {
    // Exactly the arms under test are present, so neither can stand in for the other.
    for (const ref of MAIN_REFS) git('update-ref', ...(atHead.includes(ref) ? [ref, 'HEAD'] : ['-d', ref]));
    body();
  } finally { for (const [ref, sha] of saved) git('update-ref', ref, sha); }
}
function withTag(tag: string, body: () => void) {
  git('tag', tag, 'HEAD');
  try { body(); } finally { git('tag', '-d', tag); }
}

// Every case spawns git and node, so vitest's 5s default measures machine load, not the checker: one case
// timed out at 5.4s on a busy machine with nothing wrong.
describe('check-release-record', { timeout: 60_000 }, () => {
  it('passes on the untampered record, having compared something', () => {
    const output = passing();
    expect(output).toContain('6 release-record files checked across 1 unshipped release;');
    expect(output).toContain('blob bindings current');
    expect(output).toContain('1 claimed findings total adds up');
    // In flight, so nothing may be skipped either.
    expect(output).not.toContain('NOT measured');
  });

  it('skips a tagged release, whatever its record says', () => {
    // v1.0.0's record binds a blob that never existed. Judged, it would fail; tagged, it is history.
    const all = passing([]);
    expect(all).toContain('across 1 unshipped release;');
    expect(all).not.toContain(previousTag);
    expect(failing([previousTag])).toContain(`No such release: ${previousTag}`);
    // And the tag is what makes the difference, on a record that is reported until it lands. This is the
    // transition that would have failed every case here while the fixture was the live v0.17.2 record.
    tampered({ 'acceptance.md': staleBlob }, () => {
      expect(failing([])).toContain('binds src/ledger.ts');
      withTag(version, () => expect(passing([])).toContain('0 release-record files checked across 0 unshipped releases;'));
    });
  });

  it('reports a blob binding that no longer matches HEAD', () => {
    tampered({ 'acceptance.md': staleBlob }, () => {
      expect(failing()).toContain('binds src/ledger.ts to blob 000000000000…');
    });
  });

  it('reports a findings table that does not sum to the total it claims', () => {
    tampered({ 'retrospective.md': text => text.replace('**5 blocking', '**999 blocking') }, () => {
      expect(failing()).toContain('claims 999 blocking findings but its own table sums to 5 (rows: 3+0+2+0)');
    });
  });

  it('compares every findings total a record claims, not just the first', () => {
    // `text.match` is first-match-only, so a second and contradictory claim in the same file was never
    // compared while the summary line said the totals added up. Both claims must now be reported.
    tampered({ 'retrospective.md': text => text.replace('**5 blocking findings**', '**999 blocking findings**, or possibly **998 blocking findings**') }, () => {
      const output = failing();
      expect(output).toContain('claims 999 blocking findings');
      expect(output).toContain('claims 998 blocking findings');
    });
  });

  it('reports a PR missing from the scope table', () => {
    // Main is behind HEAD here, the ordinary state of a release in flight.
    tampered({ 'plan.md': withoutPr12 }, () => {
      expect(failing()).toContain(`omits PR #12, merged since ${previousTag}`);
    });
  });

  it('still measures the scope table when there is no main ref at all', () => {
    // CI checks out a detached HEAD and may have no main of either kind. An unresolvable main must read as
    // in flight: a missing ref is not a way to switch the gate off.
    withMain([], () => tampered({ 'plan.md': withoutPr12 }, () => {
      expect(failing()).toContain('omits PR #12');
    }));
  });

  it('reports a PR the scope table lists that is not in the range', () => {
    tampered({ 'plan.md': text => `${text}| #99 | Never merged |\n` }, () => {
      expect(failing()).toContain(`lists PR #99, which is not in ${previousTag}..HEAD`);
    });
  });

  it.each(MAIN_REFS)('does not measure the scope table for omissions on main (%s), and says that it did not', ref => {
    // The pair of the omission case: the SAME omission, on main, must not be reported — and the skip must
    // be announced, because a check that goes quiet is indistinguishable from one that passed.
    //
    // Being on main is a ref pointing at HEAD, with no commit and no tree change, so nothing else the
    // record is judged against moves underneath the case. The first version of the freeze anchored on
    // HEAD's subject instead; review showed that was wrong three ways, so it was replaced, not patched.
    withMain([ref], () => tampered({ 'plan.md': withoutPr12 }, () => {
      const output = passing();
      expect(output).toContain('scope table NOT measured');
      expect(output).not.toContain('omits PR #12');
    }));
  });

  it('announces a skipped check even on a run that fails', () => {
    // The case above only ever runs a PASSING invocation, so deleting the print is caught but MOVING it
    // into the success branch is not — and a run that reports errors while silently not running another
    // check is the worst of the two. This covers the failing half: both lines must appear together.
    withMain(MAIN_REFS, () => tampered({ 'acceptance.md': staleBlob }, () => {
      const output = failing();
      expect(output, 'the skip must still be announced when the run fails').toContain('scope table NOT measured');
      expect(output, 'and the failure itself must still be reported').toContain('binds src/ledger.ts');
    }));
  });

  it('stands down on main even when the range holds no PR numbers', () => {
    // A release delivered as a merge commit puts `Merge pull request #N from ...` in HEAD's subject, not
    // `(#N)`, so nothing in range matches and the empty-set guard would report "no PRs were found" on a
    // record that is correct — and print no skip while doing it. The freeze therefore has to come before
    // that guard. Simulated by tagging HEAD, which makes `<previous tag>..HEAD` empty.
    withTag('v9.9.9-fixture', () => {
      // Off main the guard does fire, so the case below is passing over a live check.
      expect(failing()).toContain('no PRs were found in v9.9.9-fixture..HEAD');
      withMain(MAIN_REFS, () => {
        const output = passing();
        expect(output).toContain('scope table NOT measured');
        expect(output, 'the empty-set guard must not pre-empt the freeze').not.toContain('no PRs were found');
      });
    });
  });

  it('reports a commit citation that squashing has made unreachable', () => {
    // A REAL orphan: commit-tree makes a commit object with no parent, so it exists in the repository and
    // is reachable by hash but is not an ancestor of HEAD. The first version of this test cited a commit
    // that WAS an ancestor and asserted not.toContain on an empty string, so it passed with checkCommits
    // commented out entirely.
    const orphan = git('commit-tree', 'HEAD^{tree}', '-m', 'orphan');
    expect(orphan, 'SHA only matches hex containing a letter, so an all-digit hash would be ignored').toMatch(/[a-f]/);
    // checkCommits exempts a citation whose surroundings say it is pre-squash; this one must not qualify.
    expect(record['progress.md']).not.toMatch(/ancestor|squash/i);
    tampered({ 'progress.md': text => `${text}\nSee ${orphan} for the earlier shape.\n` }, () => {
      const output = failing();
      expect(output).toContain(`cites commit ${orphan}`);
      expect(output).toContain('NOT an ancestor of HEAD');
    });
  });

  it('does not report an ancestral commit', () => {
    // The other half of the same check: a commit that IS reachable must pass, by its short hash too. The
    // untampered record already cites one in full.
    const ancestor = git('rev-parse', '--short=7', previousTag);
    // A hash the SHA regex ignores would make this pass without ever reaching the ancestry branch.
    expect(ancestor, 'SHA only matches hex containing a letter').toMatch(/[a-f]/);
    tampered({ 'progress.md': text => `${text}\nBranched from ${ancestor}.\n` }, () => {
      expect(passing()).toContain('commits ancestral');
    });
  });

  it('reports a review round the retrospective does not account for', () => {
    // Round 3 has exactly one row. Removing one of round 1's two would leave the round accounted for.
    tampered({ 'retrospective.md': text => text.replace(/^\| 3 security \|[^\n]*\n/m, '') }, () => {
      expect(failing()).toContain('does not account for review round 3');
    });
  });

  it('reports a round the retrospective records that the summaries do not', () => {
    // checkRoundsAgree was one-directional and so could not see a round recorded in the retrospective while
    // missing from both summaries — the drift it exists to catch, running the other way. Round 2 is in one
    // summary only: the check accepts a round recorded in either.
    tampered({ 'review-summary.md': text => text.replace(/^## Round 2$/m, '## Round two, spelled out') }, () => {
      expect(failing()).toContain('no "## Round 2" section');
    });
  });
});
