# Tasks: Docker Hub Release Image

**Input**: Design documents from `/specs/005-docker-hub-release-image/`

**Prerequisites**: `plan.md` (required), `spec.md` (required), existing `.github/workflows/tag-release.yml`, `scripts/check-remote-compatibility.mjs`, `Dockerfile`, and release test suite

**Tests**: Contract and integration coverage is required by this plan. Tests are listed before implementation within each user story.

**Scope**: Add a sibling tag-triggered Docker Hub publication job and extend workflow/gate contract tests only. Do not edit application source, `yarn release`, the Dockerfile, deployment targets, README, compose configuration, or existing feature specifications.

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Establish the feature task baseline without changing implementation.

- [X] T001 Review the reviewed plan and acceptance requirements in `specs/005-docker-hub-release-image/plan.md` and `specs/005-docker-hub-release-image/spec.md`
- [X] T002 [P] Inventory the existing tag job contract in `.github/workflows/tag-release.yml` and `tests/tag-release-workflow.test.mjs`
- [X] T003 [P] Inventory live gate inputs and behavior in `scripts/check-remote-compatibility.mjs`, `config/active-remotes.json`, and `tests/deployment-gate.test.mjs`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Confirm the shared contracts that every publication story depends on.

**⚠️ CRITICAL**: No implementation task can begin until these prerequisite contracts are defined.

- [X] T004 Extend `tests/tag-release-workflow.test.mjs` with a shared stable-release-tag regex contract that accepts `vMAJOR.MINOR.PATCH` only and rejects prerelease/build-metadata tags
- [X] T005 Extend `tests/tag-release-workflow.test.mjs` with a shared exact-tag/SHA identity contract requiring tag resolution, event SHA comparison, and checked-out `HEAD` equality
- [X] T006 Extend `tests/tag-release-workflow.test.mjs` with a shared least-privilege contract preserving top-level `contents: read` and no Docker-job package, deployment, or repository-write permission
- [X] T007 Extend `tests/deployment-gate.test.mjs` with a shared remote-configuration contract asserting the three `VITE_REMOTE_*` values must be present and identical for gate evaluation and Docker build

**Checkpoint**: Stable-tag, exact-SHA, permissions, and identical-remote-configuration contracts are defined.

---

## Phase 3: User Story 1 - Publish an eligible release image (Priority: P1) 🎯 MVP

**Goal**: From a stable validated tag and an immediately open live gate, build the existing Dockerfile from the exact commit and publish `vMAJOR.MINOR.PATCH` plus `latest` to Docker Hub without invoking deployment.

**Independent Test**: In test fixtures or workflow contract mocks, use a stable tag/SHA pair, open gate verdict, valid remote variables, and mocked Docker/registry commands; verify exact-SHA build inputs and both image references are used, with no real registry push or deployment.

### Tests for User Story 1 — Write these first and verify they fail

- [X] T008 [P] [US1] Add workflow-contract assertions in `tests/tag-release-workflow.test.mjs` that `publish-docker-hub` is a sibling of `deploy-release`, depends only on `validate-tag`, and does not depend on draft/release creation
- [X] T009 [P] [US1] Add workflow-contract assertions in `tests/tag-release-workflow.test.mjs` that the publication job checks out `needs.validate-tag.outputs.commit_sha`, re-verifies `TAG_NAME^{commit}` equals the event/tag SHA, and rejects mismatches
- [X] T010 [P] [US1] Add workflow-contract assertions in `tests/tag-release-workflow.test.mjs` for exact stable-tag detection and for skipping prerelease/build-metadata/invalid tags before login, build, or push
- [X] T011 [P] [US1] Add workflow-contract assertions in `tests/tag-release-workflow.test.mjs` that the existing Dockerfile is built exactly once with explicit build arguments for only `VITE_REMOTE_TMX_MERCURY_PATH`, `VITE_REMOTE_TMX_MOON_PATH`, and `VITE_REMOTE_TMX_EARTH_PATH`
- [X] T012 [P] [US1] Add workflow-contract assertions in `tests/tag-release-workflow.test.mjs` that publication produces both `vMAJOR.MINOR.PATCH` and `latest` for the same image digest and reports image-only success

### Implementation for User Story 1

- [X] T013 [US1] Add `publish-docker-hub` as a sibling job in `.github/workflows/tag-release.yml` with `needs: validate-tag`, top-level least-privilege access, and no deployment/draft dependency
- [X] T014 [US1] Implement exact stable-tag and tag-to-SHA re-validation at the start of `publish-docker-hub` in `.github/workflows/tag-release.yml`, including checkout from `needs.validate-tag.outputs.commit_sha`
- [X] T015 [US1] Capture the three repository remote variables once in `.github/workflows/tag-release.yml` and reject missing or ambiguous values before any registry operation; require the explicit immutable-tag provisioning variable
- [X] T016 [US1] Re-run `scripts/check-remote-compatibility.mjs` in `publish-docker-hub` immediately before registry operations in `.github/workflows/tag-release.yml`, using the same three effective remote values and requiring parsed `verdict: open` plus process success
- [X] T017 [US1] Configure protected `DOCKER_USERNAME` and `DOCKER_PASSWORD` secret inputs only after open gate verification in `.github/workflows/tag-release.yml`; never pass credentials in build arguments or command arguments
- [X] T018 [US1] Implement Docker login via password stdin after gate success in `.github/workflows/tag-release.yml`, scoped to `docker.io/$DOCKER_USERNAME/tmx-sun`
- [X] T019 [US1] Implement one existing-Dockerfile build from the exact validated checkout in `.github/workflows/tag-release.yml`, excluding `.env.production` from only the release build context, passing only the three identical remote build arguments plus safe tag/SHA/config-hash OCI labels, and preserving local Compose fallback behavior
- [X] T020 [US1] Implement version-tag and `latest` reference preparation in `.github/workflows/tag-release.yml` and confirm that both ultimately identify the same built image digest
- [X] T021 [US1] Add an image-publication-only success summary in `.github/workflows/tag-release.yml` identifying `TAG_NAME` and full commit SHA without claiming application deployment

**Checkpoint**: With contract fixtures and mocked registry commands, an open-gate stable release can be proven to build and publish one exact-commit image under version and latest tags without real Docker Hub or deployment activity.

---

## Phase 4: User Story 2 - Keep publication blocked by the live compatibility gate (Priority: P1)

**Goal**: Fail closed for closed, stale, contradictory, unavailable, malformed, or missing-configuration gate outcomes and perform no login, build, or push.

**Independent Test**: Run gate/workflow contract fixtures for closed, errored, unavailable, stale, contradictory, ambiguous, missing-variable, and mismatched-variable cases; verify zero Docker commands and a blocked/failed summary.

### Tests for User Story 2 — Write these first and verify they fail

- [X] T022 [P] [US2] Extend `tests/deployment-gate.test.mjs` for closed gate, missing remote evidence, stale/conflicting evidence, network failure, and malformed/ambiguous verdicts as publication blockers
- [X] T023 [P] [US2] Extend `tests/tag-release-workflow.test.mjs` to assert missing or empty `VITE_REMOTE_*` values stop publication before Docker login/build/push
- [X] T024 [P] [US2] Extend `tests/tag-release-workflow.test.mjs` to assert the publication gate step occurs after exact-SHA re-validation but immediately before credential/login/build/push steps
- [X] T025 [P] [US2] Extend `tests/tag-release-workflow.test.mjs` to assert credentials, reruns, or a successful tag check cannot bypass a closed or unevaluable gate

### Implementation for User Story 2

- [X] T026 [US2] Implement gate-result parsing and fail-closed conversion in `.github/workflows/tag-release.yml` for non-open, malformed, contradictory, stale, unavailable, or errored live verdicts
- [X] T027 [US2] Add an explicit blocked/skipped branch in `.github/workflows/tag-release.yml` that performs no Docker login, build, registry inspection requiring credentials, or push
- [X] T028 [US2] Implement missing/ambiguous remote configuration, gate/build configuration mismatch, and missing immutable-tag policy checks in `.github/workflows/tag-release.yml`, summarizing a safe configuration-blocked outcome
- [X] T029 [US2] Ensure reruns and credential presence cannot alter or bypass the gate branch in `.github/workflows/tag-release.yml`; keep `latest` and version tags untouched while blocked

**Checkpoint**: Closed/error/missing gate evidence proves zero registry mutations and no Docker credentials are consumed or disclosed.

---

## Phase 5: User Story 3 - Diagnose publication failures safely (Priority: P2)

**Goal**: Distinguish build, authentication, tag-conflict, push, partial, and success outcomes without secret disclosure or false full-success reporting.

**Independent Test**: Simulate build failure, rejected credentials, version conflict, version-push failure, latest-push failure, and successful two-tag verification using local mocks/fixtures only.

### Tests for User Story 3 — Write these first and verify they fail

- [X] T030 [P] [US3] Extend `tests/tag-release-workflow.test.mjs` to assert missing or rejected Docker secrets are reported under a safe authorization/configuration category and never printed
- [X] T031 [P] [US3] Extend `tests/tag-release-workflow.test.mjs` to assert build/authentication failures do not report complete publication and expose no secret-bearing command/output
- [X] T032 [P] [US3] Extend `tests/tag-release-workflow.test.mjs` to assert an existing conflicting version tag fails without push/overwrite and an immutable matching version tag remains unchanged on retry
- [X] T033 [P] [US3] Extend `tests/tag-release-workflow.test.mjs` to assert version-push/latest-push outcomes distinguish full success, version-only partial mutation, digest-verification uncertainty, and failure; latest-only mutation must be impossible because `latest` is attempted only after the immutable version tag is established

### Implementation for User Story 3

- [X] T034 [US3] Require the repository-side immutable version-tag policy and preflight the Docker Hub version tag in `.github/workflows/tag-release.yml`; fail on conflicting tags or ambiguous registry responses, reuse only a verified exact tag/commit/config match without pushing it, and never force-update or overwrite it
- [X] T035 [US3] Implement non-secret build/authentication outcome handling in `.github/workflows/tag-release.yml`, failing visibly on build or login errors without reporting image publication
- [X] T036 [US3] Implement version and `latest` push phases in `.github/workflows/tag-release.yml` as separate outcomes, reporting partial registry mutation and workflow failure if either required push differs
- [X] T037 [US3] Verify both registry references resolve to the same final image digest after pushes/retries in `.github/workflows/tag-release.yml`; report success only after both confirmations
- [X] T038 [US3] Add secret-safe summaries and final diagnostics in `.github/workflows/tag-release.yml` for skipped, configuration, gate, auth, build, conflict, partial, failure, and verified-success outcomes

**Checkpoint**: All external-operation failure classes prove distinct, secret-safe, and non-false-success reporting; immutable version-tag retries do not move Git or Docker version tags.

---

## Phase 6: Release/Gate Safety and Cross-Cutting Validation

**Purpose**: Prove the feature leaves local release, deployment, application, and Dockerfile behavior unchanged.

- [X] T039 [P] Add or update `tests/tag-release-workflow.test.mjs` to prove no Docker Hub credential, login, build, or push behavior is added to `scripts/release.mjs` or the `package.json` `release` script
- [X] T040 [P] Add or update `tests/tag-release-workflow.test.mjs` to prove `.github/workflows/tag-release.yml` adds no package publication and that `publish-docker-hub` invokes no GitHub Pages, Netlify, remote deployment, or hosting command
- [X] T041 [P] Add or update `tests/tag-release-workflow.test.mjs` to prove existing deployment behavior remains a separate `deploy-release` job and Docker publication success neither waits for nor alters it
- [X] T042 [P] Add or update `tests/tag-release-workflow.test.mjs` to prove no workflow step creates, moves, deletes, or force-pushes a Git tag and no retry substitutes a different commit
- [X] T043 Run `yarn test:release` for the extended workflow and live-gate contract suite in `tests/tag-release-workflow.test.mjs` and `tests/deployment-gate.test.mjs`
- [X] T044 Run `yarn lint` and `yarn build` against the feature changes; do not run a real Docker Hub push or production deployment
- [X] T045 Perform a mocked/local workflow safety review of `publish-docker-hub` in `.github/workflows/tag-release.yml`, covering stable tags, exact SHA, open/closed/error gates, missing variables, credentials, build, conflict, push partials, retries, and secret disclosure
- [X] T046 Run final contract validation and mark no real Docker Hub credentials, registry mutation, or application deployment as executed

**Checkpoint**: Quality gates pass, publication contracts are test-covered, local release and existing deployment behavior are unchanged, and no production registry/deployment operation was performed.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 Setup**: Can start immediately.
- **Phase 2 Foundational**: Depends on Phase 1; blocks all user-story implementation.
- **Phase 3 US1**: Depends on Phase 2; delivers the MVP publication path.
- **Phase 4 US2**: Depends on Phase 2 and should be completed before considering publication enabled, although its tests can run in parallel with US1 implementation.
- **Phase 5 US3**: Depends on the US1 publication skeleton and US2 fail-closed gate behavior.
- **Phase 6 Cross-Cutting**: Depends on all desired user-story implementation and is the final release/gate safety gate.

### User Story Dependencies

- **US1 (P1)**: Independent once foundational contracts exist; no dependency on US2/US3 implementation.
- **US2 (P1)**: Independent of US1 publication success but must be integrated into the publication job before it is enabled.
- **US3 (P2)**: Depends on US1 job skeleton and US2 gate ordering to classify registry outcomes safely.

### Within Each User Story

- Contract tests are completed before implementation.
- Exact identity/configuration work precedes live gate evaluation.
- Gate evaluation precedes credentials, login, build, and push.
- Build precedes version-push/latest-push/digest verification.
- Story checkpoints are validated independently without real Docker Hub or production deployment.

---

## Parallel Opportunities

- Phase 1: T002 and T003 can run in parallel.
- Foundational: T004-T007 can be added in parallel across the two existing test files.
- US1 tests: T008-T012 can run in parallel.
- US2 tests: T022-T025 can run in parallel.
- US3 tests: T030-T033 can run in parallel.
- Cross-cutting: T039-T42 can run in parallel.
- Workflow implementation within one file should remain serial; test-file updates may proceed concurrently with workflow implementation only after tests fail as expected.

---

## Parallel Example: User Story 1

```text
T008: Add sibling-job/dependency contract assertion
T009: Add exact-tag/SHA re-validation assertion
T010: Add stable-tag-only assertion
T011: Add Dockerfile and remote build-argument assertion
T012: Add version/latest shared-digest assertion
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1 and Phase 2.
2. Add and observe failing US1 contract tests.
3. Implement the exact-SHA stable-tag publication skeleton.
4. STOP and validate US1 independently with fixtures/mocks, no real Docker Hub push, and no deployment.

### Incremental Delivery

1. Complete Setup and Foundational contracts.
2. Deliver US1 exact-tag image publication.
3. Add US2 live-gate fail-closed behavior and verify zero registry operations.
4. Add US3 safe failure/partial/conflict reporting and digest verification.
5. Complete cross-cutting quality and behavior-preservation gates.

---

## Notes

- `[P]` tasks touch independent test or validation concerns and do not depend on incomplete tasks.
- `[US1]`, `[US2]`, and `[US3]` labels identify user-story phase tasks only.
- Every task description includes an exact file path where implementation or test changes occur.
- Validation must use workflow fixtures, Docker command mocks, and a test registry only; do not execute a real Docker Hub push or production application deployment.
