# Quickstart Validation

This guide validates both the local `yarn release` producer and the tag-triggered
draft workflow. Use disposable Git repositories and a dedicated test fork/repository
for push-triggered checks. Do not create test tags or Releases in the production
repository, and do not perform a production deployment.

## Prerequisites

- Node version supported by the repository and Yarn installed.
- A disposable clone with the planned release command and a nonempty
  `## [Unreleased]` section in `CHANGELOG.md`.
- A disposable Git remote with an attached branch configured to track an upstream.
- Node built-in tests can exercise release logic against temporary local bare remotes
  without invoking the real `yarn release` command or contacting production.
- Repository Actions enabled only for the separate workflow scenarios below.
- Push access to a test tag in the repository.
- Node 24 available on the runner through `.nvmrc`.
- Access to review the repository's Actions runs and Releases.

## Local release command: safe success path

1. In a disposable clone, ensure the branch is clean and synchronized with its
   upstream. Confirm package version and tags agree (or use package version `0.0.0`
   with no applicable tags).
2. Record hashes of `package.json` and `CHANGELOG.md`, then run `yarn release`.
3. Select each bump type in separate disposable runs: major, minor, and patch.
4. Confirm the command runs `yarn test:release`, `yarn lint`, and `yarn build` before it edits either file.
5. Review the displayed source/next version, changelog summary, commit message, tag,
   upstream, and push order. Decline confirmation first; verify no commit/tag/push
   occurred. Repeat and confirm in a reset disposable clone.

**Expected**:
- The selected bump produces the expected stable SemVer result and exact `v` tag.
- `package.json` and `CHANGELOG.md` are updated together; Unreleased becomes empty
  and its previous content is retained under the dated version heading.
- No version/changelog edit occurs before both lint and build pass.
- Declining leaves only prepared release-file edits and causes no commit, tag, or push.
- Confirming creates one release commit containing only those two files, an annotated
  tag pointing at that commit, then pushes the commit before the tag without force.

## Local release command: preflight and recovery cases

Run each case in a disposable clone and restore it between scenarios:

- Dirty tracked or untracked file, detached HEAD, missing upstream, fetch failure,
  behind/ahead/diverged branch: expect a nonzero exit before release-file edits.
- Missing/empty Unreleased section or package/tag version mismatch: expect an
  actionable error and no release-file edit.
- No applicable tags with package version `0.0.0`: patch/minor/major base is
  `0.0.0`, yielding `0.0.1`, `0.1.0`, or `1.0.0`.
- Force lint or build to fail: verify neither release file is modified.
- Decline or interrupt final confirmation: verify no commit, tag, or push.
- Reject a conflicting local or remote next-version tag before committing.
- Simulate tag push rejection after commit push: verify the local commit/tag remain
  intact and the command prints the concrete retry command, e.g.
  `git push origin v1.2.3`, using the actual upstream remote and selected tag.
- Simulate commit-push rejection separately: verify the local commit and annotated tag
  remain intact, the run exits unsuccessfully, and output does not claim that either
  remote push succeeded.
- Check that equal-precedence tags with build metadata choose the unique canonical
  tag without build metadata, while unresolved equal-precedence candidates fail with
  a clear ambiguity message.
- Check a missing, malformed, duplicate, or whitespace-only Unreleased heading fails
  before lint/build and leaves both release files byte-for-byte unchanged.

**Expected**:
- No case force-pushes, overwrites a tag, auto-pulls/rebases, stashes, resets, or
  cleans user changes.
- The retry command pushes the existing annotated tag only; it does not recreate
  release objects.
- The command itself does not create a GitHub Release, publish a package, or deploy.

The automated local tests are run with:

```sh
yarn test:release
```

These tests use Node's built-in test runner and temporary Git repositories. They do
not substitute for the live test-repository evidence below.

See [release-command.md](contracts/release-command.md) for the full CLI contract and
[data-model.md](data-model.md) for state and changelog rules.

## Valid stable tag

1. In a dedicated test repository, push a previously unused tag on a known buildable commit:
   `git tag vX.Y.Z <commit-sha>`
   `git push origin vX.Y.Z`
2. Open the tag event run.
3. Confirm the run resolves `vX.Y.Z` to `<commit-sha>`, runs frozen install,
   `yarn test:release`, `yarn lint`, and `yarn build`.
4. Confirm exactly one Release exists for `vX.Y.Z`.

**Expected**:
- Release is `draft`.
- Release tag is `vX.Y.Z`.
- The workflow resolved `vX.Y.Z` to `<commit-sha>` and ran checks on that exact commit.
- Generated notes are present.
- The body explicitly says the draft is not deployment approval and identifies the
  React 19/Moon/Earth singleton gate.

## Valid prerelease and build-metadata tags

Repeat with tags such as `v1.2.3-alpha.1` or `v1.2.3+build.5`.

**Expected**:
- Prerelease identifiers are accepted, remain a draft, and set the Release prerelease flag.
- Build metadata is accepted when otherwise SemVer-valid; metadata alone does not set the
  prerelease flag.
- The create request sets `generate_release_notes: true`. Verify this request option in the
  workflow configuration; do not expect it as a field in the Release API response.
- Verify the returned Release `body` contains GitHub-generated notes and, after the gate notice is
  added, still contains those notes plus the React singleton deployment-gate notice.

The workflow's request/response checks can be validated statically or with a mocked API response.
Do not push a test tag or create a Release in the production repository merely to exercise this
check.

## Malformed tag

Push a previously unused malformed tag such as `v1.02.3`.

**Expected**:
- Run fails visibly with a tag-format explanation.
- No lint/build steps are used as evidence for validity.
- No Release is created.

## Tag that does not resolve

Git tags, by definition, normally resolve. For an unresolved case, test workflow
validation with a synthetic ref or a tag object that fails `^{commit}` resolution,
without adding such a tag to a production branch history.

**Expected**:
- Run fails with a commit-resolution explanation.
- No lint/build or Release mutation occurs.

## Failed tagged build

Test on an intentionally failing commit or lint/build fixture in an isolated branch
and push a valid test tag.

**Expected**:
- Run checks out that exact commit.
- The failing lint or build command is visible.
- No Release is created.

## Existing Release conflict

Create or retain a valid Release for a test tag, then rerun or reprocess that tag event.

**Expected**:
- Run reports the conflict.
- Existing Release name, body, target, and draft/published state remain unchanged.
- No duplicate Release is created.

## No deployment verification

Review the workflow and run logs.

**Expected**:
- No `yarn deploy`, Netlify, GitHub Pages, remote URL, or hosting mutation occurs.
- Publishing is never set by the workflow.
- The React gate notice does not claim deployment clearance.
- The workflow only prepares draft release metadata and does not deploy or alter production
  configuration.
- The draft is not approval to deploy the React 19 host; Moon, Earth, and every active
  remote must first confirm React 19 singleton compatibility.
