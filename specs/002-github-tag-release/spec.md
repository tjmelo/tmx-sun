# Feature Specification: GitHub Tag Release

**Feature Branch**: `002-github-tag-release`

**Created**: 2026-12-05

**Status**: Draft

**Input**: Maintainership shall run `yarn release`, interactively choose a SemVer major, minor, or patch bump, and have a dependency-free Node script safely update `package.json` and a nonempty Unreleased section in `CHANGELOG.md`, create an annotated tag, and push the release commit and tag so the existing tag-triggered GitHub Action validates the tagged commit and creates a draft release only. Keep package publication and deployment out of scope, preserve the React singleton deployment gate, and make the process safe and recoverable.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Prepare and trigger a draft release (Priority: P1)

As a repository maintainer, I want to run `yarn release`, choose a SemVer bump, and confirm the resulting push so that the repository updates its version and changelog, pushes an annotated tag, and triggers the existing GitHub Actions workflow to prepare a draft release.

**Why this priority**: This is the primary release-preparation path and replaces manual editing of package metadata, tag creation, and remote pushes.

**Independent Test**: Run `yarn release` from a safe repository state, choose a bump, confirm the final summary, and verify that the package version and changelog are committed, the tag is annotated, both are pushed, and the tagged revision produces a draft GitHub Release.

**Acceptance Scenarios**:

1. **Given** the repository passes all release preconditions, **When** the maintainer runs `yarn release` and selects a major, minor, or patch bump, **Then** the tool derives the next version, updates `package.json` and `CHANGELOG.md`, and presents the exact pending release summary before any remote push.
2. **Given** the tool presents the pending release summary, **When** the maintainer declines or cancels final confirmation, **Then** no commit or remote push occurs and the working changes may remain uncommitted for recovery or cancellation.
3. **Given** the maintainer accepts final confirmation, **When** the tool creates the release commit and annotated tag, **Then** it pushes the commit first and the tag second and the existing tag-triggered workflow validates the tagged commit and creates a draft release with generated notes.
4. **Given** the tag push fails after the commit push succeeds, **When** the maintainer reviews the failure, **Then** the tool leaves the local commit and annotated tag intact and prints an actionable command to push that exact tag without recreating or duplicating the release commit.
5. **Given** the draft is created, **When** a maintainer reviews its release text, **Then** it is clearly identified as a draft and explicitly states that it is not production deployment approval; the React 19 host must not be deployed until every active remote, including Moon and Earth, supports the same React singleton major.
6. **Given** a valid version tag points to a commit whose checks fail, **When** the tag event is processed, **Then** the workflow reports failure and does not create a draft release.
7. **Given** the worktree is clean and its attached branch is synchronized with its configured upstream and the Unreleased changelog section is nonempty, **When** lint and build pass, **Then** the command updates release files only after both checks complete and before asking for final commit/tag/push confirmation.

### User Story 2 - Reject invalid or conflicting release candidates (Priority: P2)

As a repository maintainer, I want invalid tags and release conflicts to fail visibly so that a malformed or ambiguous release candidate is never mistaken for a prepared release.

**Why this priority**: A clear failure state protects the accuracy of release records and avoids suggesting that an unvalidated revision is ready.

**Independent Test**: Exercise unsafe repository states, malformed version tags, tags that do not resolve to a commit, and tags that already have a release; verify each case does not create or alter a release.

**Acceptance Scenarios**:

1. **Given** a pushed tag does not follow the accepted version format or does not resolve to a commit, **When** release validation runs, **Then** it fails with an actionable explanation and creates no release.
2. **Given** a GitHub Release already exists for the tag, **When** the workflow processes the tag, **Then** it reports the conflict and leaves the existing release unchanged.
3. **Given** the workflow needs to create a draft release, **When** its access is reviewed, **Then** it has only the repository permissions required to validate the tagged revision and create that draft.

### Edge Cases

- The repository has no existing version tags: the release tool derives the first bump from the package base `0.0.0`.
- The repository has existing SemVer tags: the tool derives the bump base from the greatest applicable SemVer precedence version, not tag date or enumeration order, and confirms consistency with `package.json`; a mismatch must be reported rather than silently overwritten.
- `package.json` or `CHANGELOG.md` cannot be updated, or the repository has unresolved merge or detached-head state: the tool stops before creating a commit or tag and explains the corrective action.
- The working tree is dirty, the current branch has no upstream, or local history is behind or diverged from its configured remote: the tool stops before mutation or push and explains the unsafe state.
- The maintainer does not accept final confirmation: no commit, annotated tag, or remote push is created.
- A tag points to a commit other than the repository's current default-branch tip; validation and build results must still refer to the commit named by the tag, not a later branch revision.
- The version has a SemVer prerelease identifier; it is accepted when it follows the repository's documented version-tag convention, and its release remains a draft.
- A build or lint check fails after the tag event; no release is created, and the failed check is visible to the maintainer.
- Reprocessing or retrying an event encounters a draft release already associated with that tag; it must not create duplicates or silently replace release content.
- A successful draft exists while Moon or Earth still advertises React 18; the draft remains preparation only and cannot authorize deploying the React 19 host.
- A tag push fails after a successful commit push: the tool reports both outcomes, preserves local recovery state, and provides the exact remaining `git push <upstream-remote> <tag>` action.
- A commit push succeeds but the tag already exists remotely: the tool reports the conflict and does not overwrite or force-push the tag.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The repository MUST provide a `yarn release` command that interactively offers exactly the major, minor, and patch SemVer bump choices.
- **FR-002**: When no release tags exist, the release tool MUST use `package.json` version `0.0.0` as the bump base. When release tags exist, the tool MUST derive the next version from the latest applicable SemVer tag or report an actionable version-source mismatch.
- **FR-003**: The release tool MUST update the top-level `package.json` version and an appropriate `CHANGELOG.md` entry in the release commit.
- **FR-004**: The release tool MUST create a `vMAJOR.MINOR.PATCH` annotated tag naming the release commit and MUST preserve the tag and commit if a remote push fails.
- **FR-005**: Before any commit, tag, or remote operation, the release tool MUST verify that the working tree is clean, the repository is in a normal attached branch state, required files are writable, local history is synchronized with the configured remote, and no existing local or remote release tag conflicts with the selected version.
- **FR-006**: Before any remote push, the release tool MUST display the selected bump, current and next versions, changelog summary, release commit details, and exact tag name, then require explicit final confirmation.
- **FR-007**: After final confirmation, the release tool MUST push the release commit before pushing the annotated tag and MUST not force-push or overwrite an existing tag.
- **FR-008**: If the commit push succeeds and the tag push fails, the tool MUST report the partial-success state and print the exact safe retry command to push the existing annotated tag, without recreating the commit or tag.
- **FR-009**: The repository MUST provide a GitHub Actions workflow that starts in response to a newly pushed version tag using the `vMAJOR.MINOR.PATCH` convention, with optional SemVer prerelease and build metadata.
- **FR-010**: The workflow MUST validate that the tag is a valid version tag and resolves to a commit before preparing a release.
- **FR-011**: The workflow MUST check out and validate the exact commit identified by the tag, rather than the current default-branch head.
- **FR-012**: The workflow MUST run the repository's lint and production-build checks against the tagged commit, and MUST create no release unless both checks pass.
- **FR-013**: After successful validation, the workflow MUST create exactly one GitHub Release associated with the tag as a draft and MUST populate it with GitHub-generated release notes.
- **FR-014**: The workflow MUST NOT publish the release automatically, deploy the application, or change any production hosting, remote URL, or deployment configuration.
- **FR-015**: The draft's visible release text MUST state that creating a draft is not production deployment approval and that the React 19 host remains gated until every active remote supports the React 19 singleton contract; it MUST specifically identify Moon and Earth as requiring compatibility confirmation before deployment.
- **FR-016**: If a release already exists for the tag, the workflow MUST report the conflict without creating a duplicate or modifying the existing release.
- **FR-017**: Validation failures MUST be visible against the tag event and MUST explain which tag or build check failed.
- **FR-018**: The workflow MUST request only the repository permissions needed to validate the revision and create a draft release.
- **FR-019**: The release command MUST NOT run `deploy`, publish a package, publish a GitHub Release, or invoke any production deployment or hosting operation.
- **FR-020**: The `yarn release` entry point MUST invoke a Node.js script that uses Node built-ins only; it MUST add no dependency for prompts, SemVer, or Git operations.
- **FR-021**: The release tool MUST require a `CHANGELOG.md` level-two `## [Unreleased]` section containing non-whitespace content before the next level-two heading or end of file; it MUST move that content under the new dated version heading and leave a new empty Unreleased section.
- **FR-022**: The release tool MUST run `yarn test:release`, `yarn lint`, then `yarn build` successfully before modifying `package.json` or `CHANGELOG.md`; a failed check MUST leave both release files untouched by the command.
- **FR-023**: The final confirmation summary MUST include the selected bump, base and next versions, changelog summary, planned commit details, exact tag, upstream destination, and push order. Declining confirmation MUST create no commit, tag, or push.
- **FR-024**: When tag push fails after commit push, the recovery command MUST be a direct non-forced push of the existing tag to the configured remote, such as `git push origin v1.2.3`.
- **FR-025**: If applicable tags exist, the version source MUST be the tag with greatest SemVer precedence; the command MUST NOT infer latest version from tag dates or tag-list order, and MUST report package/tag mismatch rather than choosing silently.
- **FR-026**: The command MUST require a clean working tree on an attached branch with a configured upstream and exact synchronization after fetching that upstream. It MUST NOT auto-pull, rebase, stash, reset, or clean.
- **FR-027**: CI and the tag workflow MUST run `yarn test:release` before lint/build; the local release command MUST run the same focused test suite before modifying release files.

### Key Entities

- **Interactive release tool**: The `yarn release` process that selects a SemVer bump, updates release metadata, creates a commit/tag, and pushes them safely.
- **Release commit**: A commit containing the `package.json` version and `CHANGELOG.md` updates that is pushed before the release tag.
- **Version tag**: A SemVer-formatted reference that identifies the exact commit proposed for release.
- **Annotated release tag**: The local or remote `vMAJOR.MINOR.PATCH` tag attached to the release commit and used to trigger draft release validation.
- **Tagged build validation**: The lint and production-build outcome for the commit identified by a version tag.
- **Draft GitHub Release**: An unpublished release record associated with the version tag, populated with generated notes and a clear deployment-gate notice.
- **React singleton deployment gate**: The compatibility condition that prevents production deployment of the React 19 host until all active remotes share the compatible React singleton major.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In 100% of tested safe runs, choosing major, minor, or patch produces the correct next version, updates both `package.json` and `CHANGELOG.md`, creates one release commit and one annotated tag, and requires final confirmation before any remote push.
- **SC-002**: In 100% of tested runs with no tags, a patch bump from the package base `0.0.0` produces `0.0.1`; minor produces `0.1.0`; major produces `1.0.0`.
- **SC-003**: In 100% of tested unsafe or conflicting repository states, `yarn release` performs no release commit, tag, or remote mutation and provides a corrective reason.
- **SC-004**: In 100% of tested tag-push failures after successful commit push, the tool preserves the local commit/tag and prints the concrete `git push <upstream-remote> <tag>` retry action (for example, `git push origin v1.2.3`).
- **SC-005**: 100% of tested valid new version tags whose tagged commits pass lint and build checks result in exactly one draft GitHub Release associated with the same tag and commit.
- **SC-006**: 100% of tested malformed tags, unresolved tags, and failed tagged builds result in no new draft release and a visible failure reason.
- **SC-007**: 100% of created draft releases contain generated notes and a visible statement that the draft does not authorize production deployment of the React 19 host while the singleton compatibility gate remains unmet.
- **SC-008**: No release command or tag-triggered release run publishes a GitHub Release, package, or application, or performs a production deployment.
- **SC-009**: Release-tool tests run in pull-request CI, before local release-file changes, and before tag-triggered release preparation.

## Assumptions

- The maintainer has a clean working tree and authority to push the release commit and tag to the configured remote.
- `yarn release` is the repository-native entry point and asks one interactive bump choice before showing a separate final push confirmation.
- A release tag is the leading-`v` SemVer tag naming the release commit; no prerelease or build metadata is created by the interactive bump tool unless separately implemented and specified.
- The package version and changelog are source-controlled files and should be committed together in the release commit.
- No existing tags means no local or remote tag with the accepted release-tag format; in that state `0.0.0` is the first-version base.
- Version tags use a leading `v` and the standard SemVer numeric major, minor, and patch components; valid SemVer prerelease and build metadata suffixes may also be present.
- The repository's existing lint and production-build commands define the required checks for a tagged revision.
- GitHub-generated release notes are the expected source of draft notes; maintainers can review the draft before any later release decision.
- At the time this specification is written, repository documentation identifies Moon and Earth as React 18 remotes that are incompatible with deploying the React 19 host. The broader gate remains contingent on confirming every active remote's compatibility at deployment time.
- Production deployment remains governed separately from release preparation; this feature does not alter or satisfy that deployment gate.
