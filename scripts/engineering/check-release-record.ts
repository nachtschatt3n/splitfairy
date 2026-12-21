// Release records cite commits, blobs and counts. Every one of those drifts the moment the thing it
// describes changes, and v0.17.2 was blocked by seven consecutive reviews for exactly that — a
// superseded candidate SHA, a blob hash from a scratch copy a later edit invalidated, a commit left
// behind by a squash merge, a test count carried forward past the test that changed it.
//
// Hand-checking cross-file consistency demonstrably does not work. This checks the mechanical part.
//
//   npm run record:check            every release record
//   npm run record:check v0.17.2    one release
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

// stderr ignored: probing an unknown ref is a normal part of this check, and git's "fatal:" chatter
// drowns the findings.
const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
const errors: string[] = []
const note = (file: string, message: string) => errors.push(`${file}: ${message}`)
/** Checks that deliberately did not run. Printed with the summary: a skip nobody sees is a silent pass. */
const skipped: string[] = []

/**
 * True when HEAD is already on `main`. A scope table answers "what does this release contain", which is
 * only answerable while the release is still in flight: once it has merged, `<tag>..HEAD` grows with
 * every unrelated merge, and the table would be told to list PRs that are not part of the release. That
 * stays wrong until the tag lands and `shipped()` exempts the record — which is exactly the window the
 * release job runs in.
 *
 * Anchoring on HEAD's own subject was tried first and was wrong three ways, all found by review: it
 * deleted from the set BOTH directions read, so a record that correctly listed HEAD's PR was reported
 * as listing one out of range; it emptied the set entirely for a single-PR release, which then reported
 * "no PRs were found"; and it lapsed on the very next commit to main, so the deadlock it was written for
 * came back for the rest of the merge window.
 *
 * Unresolvable `origin/main` reads as in-flight, so the check runs. Failing closed is the right default
 * for a gate: a missing ref must not be a way to switch it off.
 */
const onMain = () => ['refs/remotes/origin/main', 'refs/heads/main'].some(ref => {
  try { git('rev-parse', '--verify', ref) } catch { return false }
  try { git('merge-base', '--is-ancestor', 'HEAD', ref); return true } catch { return false }
})

/**
 * Hex that is plausibly a git commit reference. Deliberately narrow, because the first version of this
 * check flagged CI run ids (all digits) and 16-character content-hash prefixes as "not an object" and
 * produced more noise than signal: git short refs in this project are 7-12 characters and full ones are
 * 40, anything between is something else, and a token with no letter in it is a number.
 */
const SHA = /(?<![0-9a-f:])\b((?=[0-9a-f]*[a-f])(?:[0-9a-f]{7,12}|[0-9a-f]{40}))\b(?![0-9a-f])/g
/** Things that look like SHAs but are not: image digests and the hex inside them. */
const inDigest = (text: string, at: number) => /sha256:[0-9a-f]*$/.test(text.slice(Math.max(0, at - 80), at))

function checkCommits(file: string, text: string) {
  const head = git('rev-parse', 'HEAD')
  for (const match of text.matchAll(SHA)) {
    const sha = match[1]
    if (inDigest(text, match.index!)) continue
    // A blob or tree hash is legitimate and is checked separately; only verify things that are commits.
    let type = ''
    // Unknown is not necessarily wrong: a record may quote a hash from a tool, a registry or another
    // repository. Only a reference this repository CAN resolve is worth holding to account.
    try { type = git('cat-file', '-t', sha) } catch { continue }
    if (type !== 'commit') continue
    const full = git('rev-parse', sha)
    if (full === head) continue
    try { git('merge-base', '--is-ancestor', sha, 'HEAD') }
    catch {
      // A record may legitimately discuss a commit squashing removed, as long as it says so, so that a
      // reader is not sent to check something unreachable.
      const nearby = text.slice(Math.max(0, match.index! - 240), match.index! + 240)
      if (/pre-squash|not an ancestor|no longer an ancestor|squash/i.test(nearby)) continue
      note(file, `cites commit ${sha}, which is NOT an ancestor of HEAD — squashing or rebasing left it behind, so a reader cannot check anything against it. Cite the blob hashes or the round number instead, or say in the text that it is pre-squash`)
    }
  }
}

/** `| `path` | `hash` |` rows binding a record to a git object. */
function checkBlobs(file: string, text: string) {
  for (const row of text.matchAll(/^\|\s*`([^`]+\.(?:ts|tsx|json))`\s*\|\s*`([0-9a-f]{40})`/gm)) {
    const [, path, claimed] = row
    if (!existsSync(path)) { note(file, `binds ${path}, which does not exist at HEAD`); continue }
    const actual = git('rev-parse', `HEAD:${path}`)
    if (actual !== claimed) note(file, `binds ${path} to blob ${claimed.slice(0, 12)}…, but HEAD has ${actual.slice(0, 12)}… — the record was written before the file settled`)
  }
}

/**
 * A per-review findings table must add up to whatever total the prose claims.
 *
 * The first version of this matched a row's count with one anchored pattern and silently matched
 * NOTHING on the table it was written for, because a cell reads "changes-required, 3" rather than "3".
 * A check that cannot fail is the defect this whole release was blocked on, so this one takes the LAST
 * integer in the verdict cell — which is the count in every shape the records use, including
 * "**runtime clean, 0** / records 6" — and reports when it finds no rows at all rather than passing.
 */
/** How many records actually claimed a findings total, so a dormant check cannot read as a satisfied one. */
let totalsClaimed = 0

function checkFindingTotals(file: string, text: string) {
  // matchAll, not match: with first-match-only a second and contradictory claim in the same file was
  // never compared at all, while the summary line reported that the totals added up.
  const claims = [...text.matchAll(/\*\*(\d+) blocking findings[^*]*\*\*/g)]
  if (!claims.length) return
  totalsClaimed += claims.length
  const counts: number[] = []
  for (const row of text.matchAll(/^\|\s*[^|]+\|([^|]+)\|/gm)) {
    const numbers = [...row[1].matchAll(/\d+/g)].map(n => Number(n[0]))
    if (numbers.length) counts.push(numbers[numbers.length - 1])
  }
  if (counts.length < 3) {
    for (const claimed of claims) note(file, `claims ${claimed[1]} blocking findings but no per-review table was found to check it against`)
    return
  }
  const sum = counts.reduce((total, n) => total + n, 0)
  for (const claimed of claims) {
    if (sum !== Number(claimed[1])) note(file, `claims ${claimed[1]} blocking findings but its own table sums to ${sum} (rows: ${counts.join('+')})`)
  }
}

/**
 * PRs named in a scope table must be exactly those merged since the previous tag.
 *
 * This was unreachable dead code in its first version — the SECOND check-that-cannot-fail in this file,
 * which is the defect the file exists to prevent. Two causes, both now fixed: the caller gated it on the
 * release being tagged while the release list excludes every tagged release, so the condition was never
 * true; and it derived the previous tag from `<version>^`, which is not a ref for a release that has not
 * been tagged yet. The previous tag of an in-flight release is the newest tag reachable from HEAD.
 */
function checkPullRequests(file: string, text: string) {
  if (!/What this release actually contains/.test(text)) return
  let previous = ''
  try { previous = git('describe', '--tags', '--abbrev=0', 'HEAD') }
  catch { note(file, 'has a scope table but no reachable tag to measure it against'); return }
  const merged = new Set([...git('log', '--oneline', `${previous}..HEAD`).matchAll(/\(#(\d+)\)/g)].map(m => m[1]))
  const listed = new Set([...text.matchAll(/^\|\s*#(\d+)\b/gm)].map(m => m[1]))
  // The freeze comes FIRST, before any guard that can report. On main the range is no longer this
  // release's scope in either direction: it holds whatever merged after it, and when the release arrived
  // as a merge commit — whose subject is `Merge pull request #N from ...`, not `(#N)` — it may hold no PR
  // numbers at all, so the empty-set guard below would report "no PRs were found" on a correct record and
  // print no skip while doing it. An earlier version ran this check second and kept the listed-direction
  // live on main; both were wrong for the same reason.
  if (onMain()) { skipped.push(`${file}: scope table NOT measured — HEAD is on main, where ${previous}..HEAD is no longer this release's scope`); return }
  if (!merged.size) { note(file, `has a scope table but no PRs were found in ${previous}..HEAD to check it against`); return }
  for (const pr of merged) if (!listed.has(pr)) note(file, `omits PR #${pr}, merged since ${previous}`)
  for (const pr of listed) if (!merged.has(pr)) note(file, `lists PR #${pr}, which is not in ${previous}..HEAD`)
}

/**
 * The review rounds a retrospective counts must match the rounds the review summaries record.
 *
 * Sibling-file drift is the single most repeated defect in this release: the summaries were updated and
 * the retrospective was not, four rounds running. Counting the round headings in each file is crude, but
 * it is mechanical, and a crude check that fires beats a careful reader who forgets.
 */
function checkRoundsAgree(version: string) {
  const read = (name: string) => { try { return readFileSync(join('docs/releases', version, name), 'utf8') } catch { return '' } }
  const rounds = (text: string) => new Set([...text.matchAll(/^##\s*Round\s*(\d+)\b/gm)].map(m => m[1]))
  const review = rounds(read('review-summary.md'))
  const security = rounds(read('security-summary.md'))
  const retro = rounds(read('retrospective.md'))
  // Any word after the number: rounds are labelled "3 code", "3 security" and "5 records".
  const retroRows = new Set([...read('retrospective.md').matchAll(/^\|\s*(\d+)\s+\w+\s*\|/gm)].map(m => m[1]))
  const recorded = new Set([...review, ...security])
  const inRetro = new Set([...retro, ...retroRows])
  if (!recorded.size && !inRetro.size) return
  // Both directions. The first version checked only summaries -> retrospective, so a round recorded in the
  // retrospective and missing from both summaries passed silently — which is exactly the drift it exists to
  // catch, running the other way, and it was found by a reviewer rather than by this check.
  for (const round of recorded) {
    if (!inRetro.has(round)) {
      note(join('docs/releases', version, 'retrospective.md'),
        `does not account for review round ${round}, which review-summary.md or security-summary.md records`)
    }
  }
  for (const round of inRetro) {
    if (!recorded.has(round)) {
      note(join('docs/releases', version, 'review-summary.md'),
        `and security-summary.md have no "## Round ${round}" section, though retrospective.md records that round`)
    }
  }
}

/**
 * A released record describes a moment that has passed: its branch commits were squashed away and its
 * blob bindings belong to the tree it shipped. Rewriting it to satisfy this check would destroy the
 * evidence it exists to preserve. So only records still in flight are held to account.
 */
const shipped = (version: string) => {
  // The tag is the durable signal, not the record's own status field: v0.16.9 shipped and was promoted
  // while its metrics.json still said in-progress, and that gap is tracked separately. Either marker is
  // enough to treat a record as history.
  try { git('rev-parse', '--verify', `refs/tags/${version}`); return true } catch { /* not tagged */ }
  try { return JSON.parse(readFileSync(join('docs/releases', version, 'metrics.json'), 'utf8')).status === 'released' }
  catch { return false }
}
const releases = readdirSync('docs/releases')
  .filter(name => /^v\d+\.\d+\.\d+$/.test(name))
  .filter(name => !shipped(name))
const wanted = process.argv.slice(2).filter(arg => !arg.startsWith('-'))
const selected = wanted.length ? releases.filter(name => wanted.includes(name)) : releases
if (wanted.length && !selected.length) { console.error('No such release: ' + wanted.join(', ')); process.exit(1) }

let checked = 0
for (const version of selected) {
  for (const name of readdirSync(join('docs/releases', version))) {
    const file = join('docs/releases', version, name)
    const text = readFileSync(file, 'utf8')
    checked++
    checkCommits(file, text)
    checkBlobs(file, text)
    checkFindingTotals(file, text)
    checkPullRequests(file, text)
  }
  checkRoundsAgree(version)
}

const totals = totalsClaimed === 0
  ? 'no record claims a findings total (nothing for that check to compare)'
  : totalsClaimed === 1 ? '1 claimed findings total adds up' : `${totalsClaimed} claimed findings totals add up`
// Skips print whether the run passed or failed: the one thing a gate must never do is go quiet.
if (skipped.length) console.log(skipped.join('\n'))
if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1 }
else console.log(`${checked} release-record files checked across ${selected.length} unshipped release${selected.length === 1 ? '' : 's'}; commits ancestral, blob bindings current, ${totals}`)
