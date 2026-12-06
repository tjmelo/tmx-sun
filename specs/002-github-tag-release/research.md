# Phase 0 Research: GitHub Tag Release

## Decision: Tag trigger

Use `push.tags: ['v*']`.

**Rationale**: GitHub receives malformed `v...` tags so the workflow can report an
actionable syntax failure. It avoids an additional manual dispatch path and keeps the
spec's event model.

**Alternatives considered**:
- Trigger with a precise regex: GitHub Actions tag filters do not support arbitrary
  SemVer regex safely, and malformed tags would bypass the workflow.
- Manual `workflow_dispatch`: rejected because the required trigger is a pushed tag.

## Decision: SemVer syntax

Validate the leading `v` and the SemVer 2.0 grammar:
`vMAJOR.MINOR.PATCH` with optional dot-separated prerelease identifiers and optional
dot-separated build metadata. Reject leading zeroes in numeric core and numeric
prerelease identifiers.

**Rationale**: This follows the documented repository convention and the edge cases in
the specification.

**Alternatives considered**:
- Accept any `v*` string: too permissive for release identity.
- Use a package SemVer parser: it would add a dependency for a workflow concern that
  Bash validation can handle deterministically.

## Decision: Exact commit checkout

Resolve `${tag}^{commit}` and then check out the resolved SHA explicitly.

**Rationale**: It prevents the run from drifting to a later branch head and makes the
tagged commit the immutable target for lint, build, and Release creation.

**Alternatives considered**:
- Checkout `github.ref_name`: GitHub expression state is close but could be ambiguous
  for tag resolution and does not expose an independently verified SHA.
- Check out the default branch: explicitly rejected.

## Decision: Existing CI checks

Use Node 24 via `.nvmrc`, `actions/setup-node`, frozen Yarn installation,
`yarn test:release`, `yarn lint`, and `yarn build`.

**Rationale**: These are the repository's documented quality gate and existing CI
commands.

**Alternatives considered**:
- Add a test framework: no test suite exists and the specification scopes validation
  to lint and production build.
- Build with deployment scripts: `predeploy`/`deploy` are out of scope.

## Decision: Release API

Preflight by tag, then create a draft with GitHub-generated notes.

**Rationale**: A tag-specific preflight provides an actionable conflict before mutation.
The GitHub Release API supports `draft`, `generate_release_notes`, `tag_name`, and
`target_commitish`.

**Alternatives considered**:
- Create before checking: rejected because it could race or produce a duplicate conflict.
- Update an existing release: explicitly rejected; existing Releases must remain unchanged.

## Decision: Permissions

Set workflow/job permission to `contents: write`.

**Rationale**: GitHub Release creation is under the contents permission. It is the
narrow repository permission needed for tag checkout and Release mutation.

**Alternatives considered**:
- Default repository permissions: too broad and environment-dependent.
- `contents: read` plus create via an external token: rejected; no extra credential
  or secret is needed and a write-only scope is clearer.

## Decision: Retry and conflict handling

Retry only clearly transient preflight or creation transport/API failures with a
small bounded backoff. Re-read after a conflict or ambiguous response. Never update
or publish an existing release; never loop a successful mutation.

**Rationale**: Bounded retries reduce transient failures while conflict checks preserve
uniqueness and existing content.

**Alternatives considered**:
- Unlimited retry: may obscure persistent failures and extend runner cost.
- Retry every error: can create duplicate or race ambiguity.
- Silent idempotent update: rejected because reprocessing must not modify a prior release.

## Decision: Local release command runtime

Implement `scripts/release.mjs` as Node.js ESM and expose it with the `release` entry
in `package.json` scripts. Use Node built-ins only; invoke Git and Yarn with
`spawnSync`/`execFileSync` argument arrays and inherited stdio. Use
`node:readline/promises` for the interactive bump and confirmation prompts.

**Rationale**: The repository already uses Node ESM and Yarn, so a separate runtime
or dependency would add unnecessary maintenance surface. Built-in prompts keep the
command interactive without third-party packages.

**Alternatives considered**:
- Add a prompt or SemVer dependency: rejected by the dependency-free requirement.
- Use shell scripts: rejected because the requested entry point is a Node script and
  shell portability/quoting would be less predictable.
- Make the command noninteractive or accept bump flags: rejected because the requested
  UX is an interactive major/minor/patch choice.

## Decision: Repository safety preflight

Require a clean worktree, an attached branch, a configured upstream, a successful
fetch of its remote, and exact branch synchronization (neither ahead nor behind)
before release-file edits. Refresh remote tags as part of the preflight; Git fetch may
update remote-tracking refs but must not alter the worktree or local branch history.
Fail closed if Git cannot establish the state.

**Rationale**: A clean, synchronized starting point ensures the release commit is
based on the revision the maintainer reviewed and prevents accidental overwrite or
push to a detached/untracked branch.

**Alternatives considered**:
- Allow ahead-only local commits: rejected because the requested precondition is
  synchronized upstream history, not merely non-divergence.
- Silently pull/rebase: rejected because it mutates history and could change the
  version/changelog context without review.
- Assume `origin`: rejected; use the configured upstream remote, and print its
  resolved name in the exact recovery command.

## Decision: Version source and bump

Parse accepted leading-`v` SemVer release tags and choose the greatest SemVer
precedence version deterministically; ignore build metadata when comparing
precedence. If there are no applicable version tags, accept only package version
`0.0.0` as the initial base. When tags exist, require `package.json` to agree with the
selected base; stop with an actionable mismatch instead of guessing. Offer only
major, minor, and patch and generate a stable next version. For tags tied in
precedence, prefer the canonical tag without build metadata; if multiple remaining
tags still tie, fail as ambiguous. Compare the selected tag's SemVer without its
leading `v` to the package version exactly.

**Rationale**: Semantic precedence gives a reproducible "latest" independent of tag
creation dates or local tag listing order. The no-tag rule makes the initial release
explicit and prevents a stale package version from becoming an accidental base.

**Alternatives considered**:
- Pick the most recently created tag: rejected because tag dates can be rewritten or
  differ from version order.
- Pick the first tag returned by Git: rejected because enumeration order is not a
  versioning rule.
- Silently use package version when tags exist: rejected because it can conceal a
  missed or inconsistent release tag.

## Decision: Unreleased changelog contract and check ordering

Require a `## [Unreleased]` heading with non-whitespace content before the next
level-two heading. Complete repository lint and production build before writing
either release file. Then transfer the Unreleased entry to a dated
`## [X.Y.Z] - YYYY-MM-DD` section and restore an empty Unreleased heading.

**Rationale**: The changelog becomes the human-authored release summary and a
nonempty section prevents empty releases. Checks before metadata edits ensure a
failed quality gate leaves the worktree untouched by the release command.

**Alternatives considered**:
- Permit an empty Unreleased section: rejected because a release must have meaningful
  user-facing changes.
- Edit version/changelog before checks: rejected because failed checks would leave
  partially prepared release files.
- Auto-generate changelog text from commits: rejected; the requirement is to release
  reviewed Unreleased content, not infer user-facing notes.

**Repository observation**: No `CHANGELOG.md` is present at planning time. The
implementation must add the documented changelog structure with substantive
Unreleased content as a prerequisite, or the command correctly refuses to release.

## Decision: Confirmation, Git mutation, and recovery

After the checks and file updates, show the selected bump, base/next versions,
changelog summary, planned commit, and tag, then require explicit affirmative
confirmation. On confirmation, commit only the two release files, create an
annotated tag, push the commit to its upstream, then push the tag. Never force-push.
If commit push succeeds and tag push fails, preserve the local commit/tag and print
the exact retry command using the actual upstream remote and tag, such as
`git push origin v1.2.3`.

**Rationale**: This separates file preparation from irreversible Git/remote actions
and provides a safe, precise recovery for the only partial-push state.

**Alternatives considered**:
- Push tag before commit: rejected because the workflow could validate a tag before
  the release commit is available on the branch.
- Recreate the commit/tag after failure: rejected because it changes the release
  identity and risks duplication.
- Force-push or overwrite a conflicting tag: explicitly prohibited.

## Decision: CLI-to-workflow boundary

The CLI prepares and pushes a version commit plus annotated tag. The existing
`.github/workflows/tag-release.yml` remains the tag-event validator and draft-release
producer. It checks out the exact tagged commit, runs frozen install/lint/build, and
creates a draft only after validation. The workflow never publishes the draft or
deploys the host. Draft prose retains the React singleton gate and explicitly does
not authorize deployment.

**Rationale**: Local release preparation and remote draft validation have distinct
responsibilities. The CLI must not imply that pushing a tag is proof of successful
validation or production readiness.

**Alternatives considered**:
- Have the CLI create/publish the GitHub Release: rejected; draft creation belongs to
  the validated tag workflow.
- Treat a successful draft as deployment approval: rejected; React singleton
  compatibility remains a separate production gate.
