# Tasks: GitHub Tag Release

**Input**: Design documents in `specs/002-github-tag-release/` (`spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/`, and `quickstart.md`)

**Scope**: Implement the complete `yarn release` producer and tag-triggered draft-release workflow. Do not publish packages/releases, deploy the application, alter hosting or remote configuration, or change application source/dependencies.

**Tests**: The request explicitly includes tests. Use Node's built-in `node:test` runner; do not add a test framework or runtime dependency.

## Phase 1: Setup

**Purpose**: Provide reusable isolated Git fixtures for safe local-command tests.

- [X] T001 [P] Create a temporary Git repository fixture helper in `tests/helpers/git-repository.mjs` for initializing commits, branches, upstreams, tags, and clean/dirty worktrees without touching the working repository

## Phase 2: Foundational

**Purpose**: Establish the required changelog input before implementing the release command.

- [X] T002 Add `CHANGELOG.md` with a top-level `## [Unreleased]` heading and a substantive initial entry based on the release-preparation feature in `specs/002-github-tag-release/spec.md`

## Phase 3: User Story 1 - Prepare and trigger a draft release (Priority: P1) 🎯 MVP

**Goal**: `yarn release` safely prepares and confirms a versioned release commit/tag, then the pushed tag causes validation of that exact commit and creation of one draft GitHub Release.

**Independent Test**: In a disposable clone with a clean synchronized upstream and nonempty Unreleased notes, exercise major/minor/patch, review and decline once, then confirm a separate run. Verify package/changelog changes, commit contents, annotated tag target, commit-before-tag push order, and recovery output. In a test repository, push a valid tag and verify the workflow builds its exact commit and creates one draft with generated notes and the deployment-gate notice.

### Tests for User Story 1

- [X] T003 [P] [US1] Add Node built-in tests for interactive bump choices, SemVer version selection/bump results, changelog extraction, and check-before-file-write behavior in `tests/release-command.test.mjs`
- [X] T004 [P] [US1] Add workflow contract tests for valid tag parsing, resolved-SHA checkout, lint/build ordering, draft-only metadata, and absence of publish/deploy steps in `tests/tag-release-workflow.test.mjs`

### Implementation for User Story 1

- [X] T005 [US1] Implement the dependency-free Node ESM release entry flow and fail-closed repository preflight—clean worktree, attached branch, configured upstream, fetch and exact synchronization, writable `package.json`/`CHANGELOG.md`, and no automatic pull/rebase/stash/reset/clean—in `scripts/release.mjs`
- [X] T006 [US1] Implement leading-`v` SemVer parsing and precedence selection, canonical tie handling, require package version `0.0.0` when no version tags exist, package/tag consistency checks, three stable bump calculations, and local/upstream next-tag collision rejection in `scripts/release.mjs`
- [X] T007 [US1] Implement the required nonempty `## [Unreleased]` parsing and dated changelog transfer, preserving the notes and leaving a new empty Unreleased section; run `yarn test:release`, `yarn lint`, and `yarn build` before changing either release file in `scripts/release.mjs`
- [X] T008 [US1] Implement the separate bump and final-confirmation prompts, complete release summary, commit limited to `package.json` and `CHANGELOG.md`, annotated tag creation, commit-then-tag non-forced push, and exact tag-push recovery command in `scripts/release.mjs`; never invoke deploy, package publication, GitHub Release publication, or hosting operations
- [X] T009 [US1] Expose `yarn release` as `node scripts/release.mjs` in `package.json` without adding prompt, SemVer, Git, or test dependencies
- [X] T010 [P] [US1] Configure the `v*` tag trigger, `contents: write`-only permission, SemVer validation, tag-to-commit resolution, explicit checkout of the resolved SHA, Node/Yarn setup with frozen-lockfile install, and release-test/lint/build gates in `.github/workflows/tag-release.yml`
- [X] T011 [US1] Implement exact-tag existing-Release preflight and single draft creation with generated notes, SemVer-derived prerelease state, and a body stating the draft is not production deployment approval and Moon, Earth, and every active remote must meet the React singleton gate in `.github/workflows/tag-release.yml`

**Checkpoint**: A confirmed local release produces a pushed annotated tag only after its release commit; a valid tag creates a draft only after the exact tagged commit passes lint and build.

## Phase 4: User Story 2 - Reject invalid or conflicting release candidates (Priority: P2)

**Goal**: Unsafe local states, invalid/unresolvable tags, failed tagged checks, and existing Releases fail visibly without creating or changing a release.

**Independent Test**: In disposable Git fixtures and a test repository, exercise dirty/detached/untracked-upstream/diverged states, version mismatches, malformed and unresolved tags, failed tagged checks, an existing Release, and ambiguous API outcomes. Verify no release commit/tag/push occurs for unsafe local states and no existing Release is modified or duplicated.

### Tests for User Story 2

- [X] T012 [P] [US2] Add negative-path command tests for dirty worktrees, detached or unsynchronized branches, missing upstream/fetch failure, package/tag mismatch, empty changelog, declined confirmation, and tag-push recovery in `tests/release-command.test.mjs`
- [X] T013 [P] [US2] Add workflow failure tests for malformed or unresolved tags, failed tagged lint/build, existing-Release conflicts, bounded transient retries, and no duplicate/update behavior in `tests/tag-release-workflow.test.mjs`

### Implementation for User Story 2

- [X] T014 [US2] Complete terminal conflict and ambiguous-create handling in `.github/workflows/tag-release.yml`: leave existing Releases unchanged, re-read after uncertain create responses, bound only transient retries, and never retry a known conflict or successful mutation

**Checkpoint**: Every tested unsafe or conflicting candidate exits with a visible reason and leaves release metadata and existing Releases unchanged.

## Phase 5: Polish & Cross-Cutting Concerns

**Purpose**: Document the operator workflow and verify the completed release feature without performing a production release or deployment.

- [X] T015 [P] Document `yarn release`, the bump/confirmation flow, tag-triggered draft outcome, review responsibility, and React singleton deployment gate in `README.md`
- [X] T016 [P] Expand disposable-clone and test-repository success, cancellation, precondition, recovery, malformed-tag, failed-build, and existing-Release scenarios in `specs/002-github-tag-release/quickstart.md`
- [X] T017 Run `yarn test:release`, `yarn lint`, and `yarn build`; resolve failures in the relevant files without pushing a tag, publishing a release/package, or deploying

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: T001 creates the isolated Git fixture used by command tests.
- **Foundational (Phase 2)**: T002 establishes the mandatory initial changelog input; complete before the release-command story.
- **User Story 1 (Phase 3)**: Depends on T001–T002. The local CLI and workflow are separate implementation tracks after their respective tests are defined.
- **User Story 2 (Phase 4)**: Depends on the command and workflow paths from US1; adds negative-path coverage and the workflow's conflict/retry guarantees.
- **Polish (Phase 5)**: Depends on both stories; docs can be updated in parallel, then run the combined verification task.

### User Story Dependencies

- **US1 (P1)**: Can proceed after setup and foundational tasks. It is the MVP and contains both the release producer and successful draft consumer path.
- **US2 (P2)**: Extends US1's command/workflow with explicit negative-path coverage and immutable conflict handling; complete after US1.

### Within Each User Story

- Write the built-in Node tests before implementing the behavior they exercise.
- Complete repository preflight and version-source validation before release-file mutation.
- Run lint before build, and both checks before changing `package.json` or `CHANGELOG.md`.
- Complete release-file preparation before final confirmation; after confirmation, preserve the order commit → annotated tag → commit push → tag push.
- Resolve and check out the tag's commit before workflow lint/build; release lookup/creation follows successful checks.

## Parallel Opportunities

- T001 and the workflow-test work can be prepared independently because they touch separate paths; T002 is a separate changelog prerequisite.
- T003 and T004 can be authored in parallel after T001.
- After tests are in place, the local command tasks T005–T009 and workflow task T010 can proceed as separate tracks; tasks editing the same file remain ordered.
- T012 and T013 can be authored in parallel after US1 behavior exists.
- T015 and T016 update separate documentation files and can proceed in parallel.

## Parallel Examples

### User Story 1

Once `tests/helpers/git-repository.mjs` exists, author `tests/release-command.test.mjs` and `tests/tag-release-workflow.test.mjs` in parallel. Afterward, the `scripts/release.mjs` implementation and `.github/workflows/tag-release.yml` happy-path implementation can proceed independently; keep edits to each individual file in listed order.

### User Story 2

Author the local failure matrix in `tests/release-command.test.mjs` and the invalid/conflict workflow cases in `tests/tag-release-workflow.test.mjs` in parallel. Then implement the workflow conflict/retry changes in `.github/workflows/tag-release.yml`.

## Implementation Strategy

### MVP First (User Story 1)

1. Complete test fixture and changelog prerequisites.
2. Implement and verify the local `yarn release` path and successful tag-triggered draft path.
3. Validate independently in a disposable clone/test repository: correct bump and changelog, explicit confirmation before Git mutations, annotated tag, ordered pushes, exact tagged commit checks, and one draft with generated notes and the gate notice.
4. Do not treat a draft as deployment approval; production remains gated on React singleton compatibility across every active remote, including Moon and Earth.

### Incremental Delivery

1. Deliver US1 as the release-preparation MVP.
2. Add US2 negative-path and conflict/retry coverage without changing successful release semantics.
3. Update operator documentation, then run the specified tests, lint, and build.

## Completion Criteria

- **Total tasks**: 17
- **Setup**: 1 task (T001)
- **Foundational**: 1 task (T002)
- **US1**: 9 tasks (T003–T011)
- **US2**: 3 tasks (T012–T014)
- **Polish**: 3 tasks (T015–T017)
- **Independent test criteria**: US1 verifies safe local release preparation and a successful exact-tag draft workflow; US2 verifies unsafe local states and invalid/conflicting tag events have no release side effects.
- **Parallel opportunities**: Test suites, local CLI versus workflow, negative-path test suites, and separate documentation files can proceed in parallel as specified above.
- **Suggested MVP**: US1 only.
- **Format validation**: Every task uses an unchecked checkbox, sequential `T###` ID, only applicable `[P]`/`[US#]` labels, and an exact repository path.
