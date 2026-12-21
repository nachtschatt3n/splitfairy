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
  // A CI runner has no git identity, so `commit-tree` below dies with "empty ident name" — a failure that
  // says nothing about the checker. Set one on the clone, never globally: a test must not reach outside
  // its own fixture.
  execFileSync('git', ['-C', work, 'config', 'user.email', 'record-check@splitfairy.invalid']);
  execFileSync('git', ['-C', work, 'config', 'user.name', 'record check fixture']);
  // actions/checkout defaults to depth 1 with no tags, so the clone inherited neither and both the
  // ancestry and the scope case failed with "fatal: Needed a single revision" — a cryptic message for
  // what is really a CI misconfiguration. ci.yml sets fetch-depth: 0 for exactly this; say so plainly if
  // that is ever dropped, rather than letting the cases fail as if the checker were at fault.
  const shallow = execFileSync('git', ['-C', work, 'rev-parse', '--is-shallow-repository'], { encoding: 'utf8' }).trim();
  const tags = execFileSync('git', ['-C', work, 'tag', '--list'], { encoding: 'utf8' }).trim();
  if (shallow === 'true' || !tags) {
    throw new Error(`the record-check fixture needs full history and tags (shallow=${shallow}, tags=${tags ? 'present' : 'none'}) — check the repository out with fetch-depth: 0`);
  }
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

// Cases that depend on where `main` points must PIN it, not inherit it. On a push to main the host
// checkout carries a local `main` at HEAD, so the clone's refs contain HEAD, `onMain()` is true, and an
// off-main case silently becomes an on-main case — which is how the case written to prove the omissions
// check fires stopped firing, with main's CI the first thing to notice. Fourth time this fixture has
// assumed its environment, after the git identity, the tags and the presence of origin/main.
const MAIN_REFS = ['refs/remotes/origin/main', 'refs/heads/main'] as const;
const readRef = (ref: string) => {
  try { return execFileSync('git', ['-C', work, 'rev-parse', ref], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
  catch { return ''; }
};
const setRef = (ref: string, sha: string) => {
  if (sha) execFileSync('git', ['-C', work, 'update-ref', ref, sha]);
  else { try { execFileSync('git', ['-C', work, 'update-ref', '-d', ref], { stdio: ['ignore', 'pipe', 'ignore'] }); } catch { /* already absent */ } }
};
/** Points `pointAt` at HEAD and removes every other main ref for the duration of `body`. */
function withMain(pointAt: readonly string[], body: () => void) {
  const saved = MAIN_REFS.map(ref => [ref, readRef(ref)] as const);
  try {
    const head = execFileSync('git', ['-C', work, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    for (const ref of MAIN_REFS) setRef(ref, pointAt.includes(ref) ? head : '');
    body();
  } finally { for (const [ref, sha] of saved) setRef(ref, sha); }
}


// Every case spawns git and npx against a full clone, so vitest's 5s default measures machine load, not the
// checker: one case timed out at 5.4s on a busy machine with nothing wrong.
describe.skipIf(noFlock)('check-release-record', { timeout: 60_000 }, () => {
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
    // The retrospective deliberately no longer claims a total — three rounds found arithmetic errors in that
    // tally, so it was removed rather than corrected a fourth time. The check still has to work for any
    // record that DOES claim one, so the tamper injects a claim that the existing table contradicts.
    edit('retrospective.md', text => text.replace(/^## What the reviews cost[^\n]*$/m,
      '## What the reviews cost\n\nThere were **999 blocking findings** in total.'));
    const output = runExpectingFailure();
    restore('retrospective.md');
    expect(output).toContain('but its own table sums to');
  });

  it('reports a PR missing from the scope table', () => {
    // Pinned off main: the omissions half only runs while the release is in flight, and inheriting the
    // host's idea of main turned this case into a no-op on main's own CI.
    withMain([], () => {
      edit('plan.md', text => text.replace(/^\| #98 [^\n]*\n/m, ''));
      const output = runExpectingFailure();
      restore('plan.md');
      expect(output).toContain('omits PR #98');
    });
  });

  it.each(['refs/remotes/origin/main', 'refs/heads/main'])('does not measure the scope table for omissions on main (%s), and says that it did not', ref => {
    // The pair of the case above: the SAME omission, on main, must not be reported — and the skip must be
    // announced, because a check that goes quiet is indistinguishable from one that passed.
    //
    // Being on main is simulated by pointing the clone's own origin/main at HEAD. No commit and no tree
    // change, so nothing else the records are judged against can move underneath the case. The first
    // version of this fix anchored on HEAD's subject and this case committed a squash-shaped subject to
    // match; review showed that anchor was wrong three ways — it deleted from the set both directions
    // read, emptied it for a single-PR release, and lapsed one commit after the merge — so the fix and
    // its test were replaced rather than patched.
    //
    // The ref has to be CREATED, not assumed: a clone copies refs/heads/*, and CI's checkout is a
    // detached HEAD with no local branches, so the clone has no origin/main at all. Assuming it was
    // there passed locally and failed in CI — the third time this fixture has assumed a developer's
    // machine, after the git identity and the tags.
    //
    // Both arms of onMain are exercised, because a checkout of main has refs/heads/main where CI's
    // workspace has refs/remotes/origin/main, and a one-armed check would have shipped covering only
    // whichever environment the author happened to run in.
    // Exactly the arm under test is present; the other is removed, so neither can stand in for it.
    withMain([ref], () => {
      edit('plan.md', text => text.replace(/^\| #98 [^\n]*\n/m, ''));
      try {
        const output = run().output;
        expect(output).toContain('scope table NOT measured');
        expect(output).not.toContain('omits PR #98');
      } finally { restore('plan.md'); }
    });
  });

  it('announces a skipped check even on a run that fails', () => {
    // The case above only ever runs a PASSING invocation, so deleting the print is caught but MOVING it
    // into the success branch is not — and a run that reports errors while silently not running another
    // check is the worst of the two. This covers the failing half: both lines must appear together.
    withMain(MAIN_REFS, () => {
      edit('acceptance.md', text => text.replace(/\| `apps\/server\/src\/mcp\.ts` \| `[0-9a-f]{40}` \|/, '| `apps/server/src/mcp.ts` | `' + '0'.repeat(40) + '` |'));
      try {
        const output = runExpectingFailure();
        expect(output, 'the skip must still be announced when the run fails').toContain('scope table NOT measured');
        expect(output, 'and the failure itself must still be reported').toContain('binds apps/server/src/mcp.ts');
      } finally { restore('acceptance.md'); }
    });
  });

  it('stands down on main even when the range holds no PR numbers', () => {
    // A release delivered as a merge commit puts `Merge pull request #N from ...` in HEAD's subject, not
    // `(#N)`, so nothing in range matches and the empty-set guard would report "no PRs were found" on a
    // record that is correct — and print no skip while doing it. The freeze therefore has to come before
    // that guard. Simulated by tagging HEAD, which makes `<previous tag>..HEAD` empty.
    const tag = 'v9.9.9-fixture';
    withMain(MAIN_REFS, () => {
      execFileSync('git', ['-C', work, 'tag', tag, 'HEAD']);
      try {
        const output = run().output;
        expect(output).toContain('scope table NOT measured');
        expect(output, 'the empty-set guard must not pre-empt the freeze').not.toContain('no PRs were found');
      } finally { execFileSync('git', ['-C', work, 'tag', '-d', tag], { stdio: ['ignore', 'pipe', 'ignore'] }); }
    });
  });

  it('compares every findings total a record claims, not just the first', () => {
    // `text.match` is first-match-only, so a second and contradictory claim in the same file was never
    // compared while the summary line said the totals added up. Both claims must now be reported.
    edit('retrospective.md', text => text.replace(/^## What the reviews cost[^\n]*$/m,
      '## What the reviews cost\n\nThere were **999 blocking findings**, or possibly **998 blocking findings**.'));
    const output = runExpectingFailure();
    restore('retrospective.md');
    expect(output).toContain('claims 999 blocking findings');
    expect(output).toContain('claims 998 blocking findings');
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
    // A REAL orphan: commit-tree makes a commit object with no parent, so it exists in the repository and
    // is reachable by hash but is not an ancestor of HEAD. The first version of this test used v0.16.9,
    // which IS an ancestor, called runExpectingFailure (which returns '' on success) and asserted
    // not.toContain — so it passed with checkCommits commented out entirely. A reviewer proved that by
    // mutation. It was the third check-that-cannot-fail in this release, and the second one I wrote while
    // trying to prevent them.
    // Two ways this tamper used to be unsound. It took .slice(0, 7), a different value every run, and
    // SHA ignores a short hash with no a-f character outright (the rule "a token with no letter in it is
    // a number"), so roughly one run in twenty-seven cited something the checker never looks at. And it
    // prepended to the TOP of progress.md, 312 characters from that file's own "squash-merged" — 72
    // characters from falling inside checkCommits' ±240 exemption and exempting itself. Full hash,
    // appended, and both conditions asserted rather than assumed.
    const orphan = execFileSync('git', ['-C', work, 'commit-tree', 'HEAD^{tree}', '-m', 'orphan'], { encoding: 'utf8' }).trim();
    expect(orphan, 'SHA only matches hex containing a letter, so an all-digit hash would be ignored').toMatch(/[a-f]/);
    edit('progress.md', text => `${text}\n## Fixture\n\nSee ${orphan} for the earlier shape.\n`);
    const cited = readFileSync(join(work, release, 'progress.md'), 'utf8');
    const at = cited.indexOf(orphan);
    expect(cited.slice(Math.max(0, at - 240), at + 240), 'the citation must not sit inside the pre-squash exemption window')
      .not.toMatch(/pre-squash|not an ancestor|no longer an ancestor|squash/i);
    const output = runExpectingFailure();
    restore('progress.md');
    expect(output).toContain(`cites commit ${orphan}`);
    expect(output).toContain('NOT an ancestor of HEAD');
  });

  it('does not report an ancestral commit', () => {
    // The other half of the same check: a commit that IS reachable must pass. Asserted with run(), which
    // requires exit 0, never with runExpectingFailure, whose empty return makes any not.toContain vacuous.
    const ancestor = execFileSync('git', ['-C', work, 'rev-parse', '--short', 'v0.16.9'], { encoding: 'utf8' }).trim();
    // Same hole as the orphan case: a hash the SHA regex ignores would make this pass without ever
    // reaching the ancestry branch it exists to exercise.
    expect(ancestor, 'SHA only matches hex containing a letter').toMatch(/[a-f]/);
    edit('progress.md', text => `# Notes\n\nBuilt on ${ancestor}.\n\n${text}`);
    const output = run().output;
    restore('progress.md');
    expect(output).toContain('commits ancestral');
  });

  it('reports a round the retrospective records that the summaries do not', () => {
    // checkRoundsAgree was one-directional and so could not see Round 6 recorded in the retrospective while
    // missing from both summaries — the drift it exists to catch, running the other way.
    // BOTH summaries must lose the heading: the check accepts a round recorded in either one, so editing a
    // single file leaves it satisfied — which is why the first version of this tamper did not bite.
    edit('review-summary.md', text => text.replace(/^## Round 6 .*$/m, '## Round six, spelled out'));
    edit('security-summary.md', text => text.replace(/^## Round 6 .*$/m, '## Round six, spelled out'));
    const output = runExpectingFailure();
    restore('review-summary.md');
    restore('security-summary.md');
    // The REVERSE direction fires here: the retrospective still has its round 6 row, so the complaint is
    // that the summaries lack the section — which is precisely the drift round 7 found and the direction
    // the original one-directional check could not see.
    expect(output).toContain('no "## Round 6" section');
  });
});
