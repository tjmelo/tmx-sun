# Implementation Plan: GitHub Tag Release

**Branch**: `002-github-tag-release` | **Date**: 2026-12-05 | **Spec**: [spec.md](spec.md)

## Summary

Add a dependency-free Node.js release command exposed as `yarn release`. It guides a
maintainer through a major/minor/patch selection, verifies the repository and
Unreleased changelog preconditions, runs release tests, lint, and build before editing
release files, then prepares a version/changelog change for review and explicit
confirmation before commit, annotated tag, and non-forced pushes. Coordinate that producer with the
existing tag-triggered GitHub Actions workflow, which validates the exact tagged
commit and creates a draft GitHub Release only. Neither path publishes a package or
deploys the application; the React singleton deployment gate remains in force.

## Technical Context

**Language/Version**: Node.js ESM (Node >=22.22.0 for the local command); YAML, Bash, GitHub Actions expressions, Node 24 for CI

**Primary Dependencies**: Node.js built-ins only for `scripts/release.mjs`; Yarn; existing `actions/checkout@v4`, `actions/setup-node@v4`, GitHub Releases API, repository `yarn.lock`

**Storage**: `package.json`, `CHANGELOG.md`, Git refs, GitHub Actions logs, and draft GitHub Release metadata

**Testing**: `yarn test:release` for interactive command preflight/version/changelog/confirmation/failure scenarios and tag-event validation; repository `yarn lint` and `yarn build`

**Target Platform**: Node.js supported developer environments; GitHub-hosted `ubuntu-latest` runner

**Project Type**: Repository release CLI plus GitHub Actions automation

**Performance Goals**: Local checks complete using existing lint/build commands; bounded, one-job workflow

**Constraints**:
- The release command uses Node.js built-ins only and adds no dependency.
- Offer exactly major, minor, and patch choices; require a nonempty `## [Unreleased]` section.
- Resolve the release base from the highest applicable version tag; use `package.json` `0.0.0` only when there are no version tags.
- Require a clean working tree, an attached branch with an upstream, and a synchronized local/upstream branch before editing release files.
- Run `yarn test:release`, `yarn lint`, and `yarn build` successfully before modifying `package.json` or `CHANGELOG.md`.
- Show a complete summary and require explicit confirmation before creating the release commit/tag or pushing.
- Create an annotated tag; push the commit first and tag second; never force-push or overwrite a tag.
- On tag-push failure after commit push, preserve local state and print the exact safe retry command, with the resolved remote and tag.
- Accept only `vMAJOR.MINOR.PATCH` with optional SemVer prerelease/build suffixes.
- Checkout and build the commit resolved from the tag, never `main` or the runner default.
- Draft only; never publish or deploy.
- Permissions limited to `contents: write` for checkout and draft Release creation.
- Existing Releases are immutable by this workflow.
- The React 19 host remains gated until every active remote, specifically including Moon and Earth, confirms React 19 singleton compatibility.

**Scale/Scope**: One local release script and one workflow run for each pushed tag matching `v*`

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

The repository constitution is still the unratified template. Therefore the actual
invariants in `AGENTS.md` govern: React singleton compatibility, existing lint/build
quality gates, and no production deployment without an explicit remote
compatibility cutover.

Gate evaluation:
- **Pass**: the command is dependency-free, repository-local automation; no application architecture is changed.
- **Pass**: existing Node/Yarn checks remain the validation source.
- **Pass**: draft Release is not a deployment action.
- **Pass**: permissions are narrow and workflow data is not persisted elsewhere.
- **Pass**: the React singleton compatibility gate remains a deployment gate and the draft explicitly does not satisfy it.

## Project Structure

### Documentation (this feature)

```text
specs/002-github-tag-release/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── release-command.md
│   └── tag-release-workflow.md
└── checklists/
    └── requirements.md
```

**Structure Decision**: Implementation is planned for `scripts/release.mjs`,
`package.json`, and `CHANGELOG.md`, coordinated with `.github/workflows/tag-release.yml`.
This planning task changes design artifacts only: it does not implement the script,
edit `package.json`, change the workflow, add dependencies, or touch deployment
configuration.

## Phase 0: Research

1. Use a single `push` trigger scoped to tags beginning with `v`.
   Malformed tags must enter the workflow and fail in a validation step so that failure
   is visible against the tag event.
2. Validate the leading-`v` SemVer shape in Bash using the repository shell and then
   resolve the tag as a commit with `git rev-parse "${tag}^{commit}"`.
   Reject lightweight or annotated tags that do not resolve, and reject if the resolved
   object is not a commit.
3. Check out the resolved commit in a second checkout step using the full 40-character
   commit SHA. Use Node 24 from `.nvmrc`, Yarn with `--frozen-lockfile`,
   `yarn test:release`, `yarn lint`, and `yarn build`, matching CI.
4. Preflight for an existing Release before creation. If found, fail the run and leave
   it unchanged. Use a read endpoint against the exact tag name.
5. Create exactly one release only after all validation steps pass, using
   `draft: true`, `generate_release_notes: true`, and `tag_name`. The tag is already
   present and was resolved to the exact commit used for validation; GitHub may ignore
   `target_commitish` for an existing tag, so do not treat that response field as the
   source of truth. Mark prerelease status based on SemVer prerelease syntax. Add the
   deployment-gate notice to the explicit body so it accompanies generated notes.
6. Bound transient API retries at the API call level. Never retry after the creation
   result is known. If creation is ambiguous or conflicts, re-read by tag, report the
   conflict/delivery state, and do not update or publish the existing release.
7. Implement the local command as `scripts/release.mjs`, invoked by the `release`
   package script. Use only Node built-ins (including `node:readline/promises`,
   `node:fs`, `node:child_process`, and `node:process`) and pass Git/Yarn arguments as
   argument arrays rather than through a shell.
8. Fetch the configured upstream and tags before comparing branch state or selecting
   a version. Require an attached branch, a configured upstream, a clean working tree,
   and zero ahead/behind commits relative to that upstream. Treat fetch errors,
   detached HEAD, missing upstream, dirty worktree, and divergence as fail-closed
   preconditions.
9. Select the greatest SemVer-precedence version among accepted leading-`v` release
   tags; ignore build metadata for precedence and fail on ambiguous duplicate
   precedence if it cannot be resolved deterministically. If no version tag exists,
   require and use the package's `0.0.0` version as the initial base. Require the
   package version to match the selected base; report an actionable mismatch instead
   of silently overwriting metadata.
10. Require a top-level `## [Unreleased]` changelog heading with non-whitespace
    content before the next level-two heading (or end of file). After successful
    checks, move that content under a dated version heading and leave a new,
    empty `## [Unreleased]` section at the top. Do not edit either release file before
    `yarn test:release`, `yarn lint`, and `yarn build` pass.
11. Prompt for exactly one of major/minor/patch and derive the next stable SemVer.
    Before quality checks, reject a local or fetched-upstream conflict for that exact
    next tag. After file preparation, display the chosen bump, current/next versions,
    extracted changelog summary, commit message `chore(release): vX.Y.Z`, and exact
    annotated tag. The user's negative answer or interruption creates no
    commit/tag/push; file edits may remain for inspection.
12. After confirmation, commit only `package.json` and `CHANGELOG.md`, create an
    annotated `vMAJOR.MINOR.PATCH` tag on that commit, and push the commit to its
    upstream remote before pushing the tag. Never use force options. If the tag push
    fails after the commit push, retain local commit/tag and print the exact retry
    command, for example `git push origin v1.2.3` with actual remote and tag values.

Research decisions and alternatives are documented in [research.md](research.md).

## Phase 1: Design

### Release command behavior

The CLI contract in [contracts/release-command.md](contracts/release-command.md)
defines prompts, preflight, version selection, changelog transformation, confirmation,
Git mutations, failure handling, and exclusions. Its mutation sequence is:

1. Require an interactive terminal; locate the repository root and read release inputs.
2. Verify a clean working tree, attached branch, configured upstream, and successful
   fetch/synchronization with the upstream; refresh remote tags before version lookup.
3. Require a valid top-level `package.json` version and a nonempty Unreleased section.
   Resolve the base from the greatest accepted SemVer tag; absent tags, use package
   version `0.0.0`. Reject package/tag disagreement.
4. Ask the maintainer to select exactly major, minor, or patch.
5. Run `yarn test:release`, `yarn lint`, then `yarn build`. A failure exits before
   changing the package or changelog.
6. Update package version and move the Unreleased entry into a dated version section.
   Show a summary including the exact planned commit and tag; wait for explicit yes.
7. On confirmation, commit the two release files, create an annotated tag, push commit
   then tag with no force. Preserve local artifacts after failures and print an exact
   manual recovery command if only the tag push failed.

The command never runs `yarn deploy`, package publication, GitHub Release publication,
or hosting operations.

### Workflow behavior

The workflow has one job and a failure-oriented sequence:

1. Trigger on a pushed tag whose name begins with `v`.
2. Checkout enough Git history for tag resolution.
3. Validate tag syntax and resolve `<tag>^{commit}`.
4. Checkout the resolved commit explicitly.
5. Setup Node 24 and install the frozen Yarn lockfile.
6. Run `yarn test:release`, `yarn lint`, then `yarn build`.
7. Preflight by tag for an existing GitHub Release.
8. Create the draft Release once, with generated notes and gate notice.

No step may perform a deployment, invoke `yarn deploy`, modify `.env` files, change
Vite remote URLs, publish the Release, or call a production hosting API.

### Entity and state model

- **Version tag**: immutable input key; valid only under the leading-`v` SemVer convention.
- **Resolved commit**: exact commit SHA used for checkout and validation; the Release
  is associated with the pushed tag that resolved to that SHA.
- **Validation result**: semver, resolution, lint, and build outcomes.
- **Draft Release**: one unpublished record associated with tag and resolved commit.
- **Deployment gate**: persistent external release-preparation notice, not a workflow state.

See [data-model.md](data-model.md).

### Contract

The workflow contract defines trigger scope, permissions, inputs/outputs, mutation
boundaries, and expected failure states in
[contracts/tag-release-workflow.md](contracts/tag-release-workflow.md).
The command contract's pushed annotated tag is the workflow's sole release input; a
successful local push does not imply workflow success. The workflow validates/builds
that exact tag commit and can only create a validated draft. Neither the CLI nor the
workflow publishes a package or deploys the host.

### Validation strategy

- **Tag syntax**: valid stable, prerelease, and build-metadata tags pass; malformed
  numeric components and missing components fail before checkout/build work.
- **Tag resolution**: annotated/lightweight tags that resolve to a commit pass; missing
  or non-commit refs fail with no Release mutation.
- **Exact commit**: verify two independent values: `git rev-parse "$tag^{commit}"` and
  the checkout commit SHA before lint/build.
- **Quality gates**: lint and build run only at the resolved SHA with the frozen
  lockfile. A failure stops later steps and prevents creation.
- **Release uniqueness**: preflight and create-time conflict handling ensure no existing
  Release is changed and no duplicate is created.
- **Draft semantics**: validate the API request enables generated notes, and the API
  result is `draft == true` with the expected tag name; validate the tag's resolved
  commit and checked-out SHA before release creation.
- **Gate notice**: verify that both prose stating "not production deployment approval"
  and the explicit Moon/Earth incompatibility context are present.
- **No deployment**: validate workflow text and release result contain no publish/deploy
  action and no hosting configuration change.
- **Retry**: exercise transient API retry behavior and ensure known conflicts are no-op
  failures rather than updates.
- **Command preflight**: dirty, detached, missing-upstream, fetch-failure, behind,
  ahead, and diverged states abort before release-file edits and Git release mutations.
- **Command order**: instrument checks and file writes to prove both lint and build
  run before either release file is modified.
- **Command recovery**: force commit-push and tag-push failures independently; verify
  no force operation, preservation of local commit/tag, and the exact printed tag
  retry command.

Runnable manual scenarios are in [quickstart.md](quickstart.md).

## Constitution Re-check

Post-design:
- No unresolved clarification remains.
- Implementation remains a dependency-free Node script plus existing workflow integration; no application code or production deployment behavior is included in this planning change.
- React 19 singleton compatibility remains an explicit non-clearance notice.
- The command uses only Node built-ins; the workflow remains the smallest repository-native automation satisfying the spec.
- Existing lint/build behavior is reused instead of creating a second test framework.
- Workflow draft creation remains downstream of successful validation of the exact pushed tag; no publish or deployment action is included.

## Complexity Tracking

No constitution violation is identified. No complexity exception is needed.
