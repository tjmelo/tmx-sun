# Contract: Interactive Local Release Command

## Entry point and runtime

- Command: `yarn release`
- Planned package script: `node scripts/release.mjs`
- Runtime: the repository-supported Node.js ESM runtime
- Dependencies: Node built-ins only; do not add packages for prompts, SemVer, or Git
- Interaction: requires a TTY; ask for exactly one `major`, `minor`, or `patch` choice,
  followed later by an explicit final confirmation

## Preconditions

Before any release-file edit, commit, tag, or push, the command must:

1. Run from the repository root (or resolve and operate on it consistently).
2. Verify a clean working tree, including untracked files.
3. Verify `HEAD` is an attached local branch, not detached.
4. Require a configured upstream for that branch.
5. Fetch the configured upstream and tags, then verify the branch is exactly
   synchronized: neither ahead nor behind its upstream. Do not pull, rebase, stash,
   reset, or clean automatically.
6. Require valid `package.json` metadata and a `CHANGELOG.md` containing a top-level
   `## [Unreleased]` heading with non-whitespace content before the next level-two
   heading or end of file.
7. Reject a local or upstream tag conflict for the calculated next tag.

Precondition failures print an actionable explanation to stderr, exit nonzero, and do
not edit release files or create a release commit/tag/push. Git fetch may update
remote-tracking refs; it must not alter the worktree or local branch history.

## Version selection

- Consider leading-`v` release tags following the accepted SemVer convention.
- Select the greatest version by SemVer precedence; ignore build metadata when
  comparing precedence. Do not use tag date, ref enumeration order, or GitHub Releases
  as the version source.
- For equal-precedence tags, prefer the canonical tag without build metadata; if more
  than one candidate still ties, stop with an ambiguity error. Compare the selected
  tag version without its leading `v` exactly against `package.json`.
- If no applicable version tags exist, use `package.json` version `0.0.0` as the base.
- When tags exist, require `package.json` version to match the selected latest version;
  stop with an actionable mismatch instead of silently choosing one source.
- Apply the selected major, minor, or patch bump and generate a stable
  `MAJOR.MINOR.PATCH` version and `vMAJOR.MINOR.PATCH` tag.
- Once the bump is selected, check that exact tag against local and fetched upstream
  tags before running the quality commands.

## Quality checks and release-file edits

- Run `yarn test:release`, `yarn lint`, then `yarn build`, before changing either release file.
- Stop on the first failed command; leave `package.json` and `CHANGELOG.md` untouched
  by the release command.
- On success, update only the top-level `package.json` version and changelog:
  transfer the nonempty Unreleased content into a dated
  `## [X.Y.Z] - YYYY-MM-DD` entry and leave a new empty `## [Unreleased]` section.
- The changelog text is maintainer-authored; do not synthesize or discard it.

## Review and confirmation

After preparing the two files, display:

- Selected bump
- Base/current and next version
- Exact tag name
- Changelog summary
- Planned release commit message and files to be committed
- Commit message format: `chore(release): vX.Y.Z`
- Upstream remote/branch and ordered push operations

Require an explicit affirmative answer. A negative answer or interruption creates no
commit, tag, or push; the prepared file edits may remain for review. Do not attempt
automatic rollback.

## Git operations and recovery

After confirmation, in order:

1. Create a release commit containing only `package.json` and `CHANGELOG.md`.
2. Create an annotated tag for the release commit.
3. Push the release commit to the configured upstream branch using the equivalent of
   `git push <remote> HEAD:refs/heads/<upstream-branch>`.
4. Push the annotated tag to that same remote.

Use no force options. Do not replace an existing tag. Report the result of each stage.
If the commit push succeeds and the tag push fails:

- Preserve the local commit and annotated tag.
- Do not recreate either object.
- Print the exact safe retry command with concrete values, for example:
  `git push origin v1.2.3`.

If a later push fails, accurately report whether the commit and/or tag may already be
present remotely; never claim an atomic all-or-nothing push.

## Output and exclusions

- Success reports the selected version/tag and completed commit/tag pushes.
- Errors go to stderr with nonzero exit status.
- The command does not create or publish a GitHub Release; the tag workflow handles a
  validated draft separately.
- No package publish, `yarn deploy`, application deployment, hosting API call, remote
  URL change, or production configuration change is allowed.
- Pushing a tag is not production deployment approval. The React 19 host remains
  blocked until every active remote, including Moon and Earth, supports the same
  React singleton major.
