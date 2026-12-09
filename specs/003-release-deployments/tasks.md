# Tasks: Release-Triggered Dual Deployment

**Input**: Design documents from `/specs/003-release-deployments/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/

**Tests**: Release workflow and deployment-gate tests are included because the specification defines independent test criteria for every story and the plan requires `yarn test:release` coverage.

**Organization**: Tasks are grouped by user story so each phase is independently implementable and testable.

**Current status**: No production deployment is enabled. Moon and Earth currently advertise React 18.3.1, and Netlify/GitHub external activation requirements are not yet verified. Blocked tasks remain explicitly blocked below.

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Establish the repository automation inputs and test paths required by the feature.

- [X] T001 Inspect the existing tag workflow, deploy script, release tests, and Vite federation settings in `.github/workflows/tag-release.yml`, `package.json`, `scripts/release.mjs`, `tests/tag-release-workflow.test.mjs`, and `vite.config.ts`
- [X] T002 [P] Add the deployment feature test inputs and fixtures directories for workflow contracts and remote attestations in `tests/deployment-gate.test.mjs` and `tests/fixtures/`
- [X] T003 [P] Confirm the Node built-in test runner setup and identify the existing `yarn test:release` integration point for `tests/deployment-gate.test.mjs` in `package.json`
- [X] T004 [P] Add a pinned Netlify CLI project dependency in `package.json` and `yarn.lock` for the specified `netlify deploy --prod --dir dist` provider invocation

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Create the canonical inventory and shared fail-closed gate used by all deployment paths.

**CRITICAL**: No user story implementation may enable a target before this phase is complete.

- [X] T005 Add the canonical active-remote registry schema and initial Mercury, Moon, and Earth entries in `config/active-remotes.json`
- [X] T006 Update `vite.config.ts` to consume `config/active-remotes.json` for federation remote names and build-time production URL inputs rather than maintaining a separate remote list
- [X] T007 Implement host route/import and registry parity validation in `scripts/check-remote-compatibility.mjs`, failing closed for unknown, duplicate, inactive-mounted, or missing active remotes
- [X] T008 Implement live uncached attestation and federation-entry retrieval with HTTPS/origin checks in `scripts/check-remote-compatibility.mjs`
- [X] T009 Implement attestation schema, freshness, identity, digest, host-major, React-major, React DOM-major, and singleton verification in `scripts/check-remote-compatibility.mjs`
- [X] T010 Implement a single machine-readable gate verdict for `open` or `blocked`, including affected remotes and safe non-secret failure categories in `scripts/check-remote-compatibility.mjs`
- [X] T011 Add registry and route parity fixtures plus gate unit tests in `tests/deployment-gate.test.mjs`
- [X] T012 [P] Update `scripts/deploy.mjs` to become the only repository-owned local production entry point for GitHub Pages and invoke the shared compatibility verifier before provider action
- [X] T013 Replace the direct `deploy` script body in `package.json` with the guarded `node scripts/deploy.mjs` entry point and retain `predeploy: yarn build`

**Checkpoint**: Registry and verifier exist, but neither target is enabled and the gate remains closed for current Moon/Earth evidence.

---

## Phase 3: User Story 1 - Start Both Production Deployments from a Release Tag (Priority: P1) 🎯 MVP

**Goal**: A successfully pushed `v*` tag validates and builds one exact revision, then starts both production target attempts for that tag and SHA while keeping their outcomes independent.

**Independent Test**: In a safe test environment with gate fixtures open and both destinations configured with isolated doubles, push or simulate one valid release tag and verify both targets receive the same tag and commit and ordinary pushes/draft creation do not start deployment.

### Tests for User Story 1

- [X] T014 [P] [US1] Extend `tests/tag-release-workflow.test.mjs` to assert that only pushed `v*` tags trigger the deployment flow and branch pushes or draft-release creation do not
- [X] T015 [P] [US1] Add workflow-contract tests in `tests/tag-release-workflow.test.mjs` for exact tag-to-SHA resolution, exact-SHA checkout, frozen install, test/lint/build, artifact tag/SHA/run association and checksum verification, and no default-branch rebuild
- [X] T016 [P] [US1] Add workflow-contract tests in `tests/tag-release-workflow.test.mjs` that assert `deploy-release` depends on `validate-tag`, follows the gate, and does not depend on `draft-release`

### Implementation for User Story 1

- [X] T017 [US1] Split `.github/workflows/tag-release.yml` into explicit `validate-tag`, `draft-release`, and `deploy-release` jobs while preserving the existing pushed-tag `v*` trigger
- [X] T018 [US1] Implement exact tag validation and commit resolution outputs in `.github/workflows/tag-release.yml` and verify the checked-out commit equals the resolved SHA
- [X] T019 [US1] Run `yarn install --frozen-lockfile`, `yarn test:release`, `yarn lint`, and `yarn build` in `validate-tag` for the resolved exact SHA in `.github/workflows/tag-release.yml`
- [X] T020 [US1] Upload `dist/` with a SHA-256 manifest binding artifact contents to tag, full commit SHA, and workflow run in `.github/workflows/tag-release.yml`
- [X] T021 [US1] Make `draft-release` depend only on successful `validate-tag`, preserve draft-only behavior, and document that draft creation is neither approval nor a deploy prerequisite in `.github/workflows/tag-release.yml`
- [X] T022 [US1] Implement `deploy-release` to check out the same SHA, re-verify tag-to-SHA identity, download only the artifact from the same workflow run, and verify its manifest and contents in `.github/workflows/tag-release.yml`
- [X] T023 [US1] Invoke the shared gate in `deploy-release` immediately before target operations and add an always-run report step for validation/gate-blocked cases in `.github/workflows/tag-release.yml`
- [X] T024 [US1] Add independent GitHub Pages and pinned Netlify CLI provider steps after an open gate verdict in `.github/workflows/tag-release.yml`, continuing after a first-target failure and passing Netlify credentials/site ID only through environment variables
- [X] T025 [US1] Configure least-required workflow permissions and least-required job permissions in `.github/workflows/tag-release.yml`, with `contents: read` as default and explicit write only where needed

**Checkpoint**: With isolated provider doubles and an open gate, one tag/SHA starts both target attempts and ordinary/draft events remain excluded.

---

## Phase 4: User Story 2 - Keep Incompatible Host Builds Out of Production (Priority: P1)

**Goal**: Every CI and local production path must fail closed when any active remote lacks current, affirmative React 19 and React DOM 19 singleton evidence.

**Independent Test**: For one or more fixtures representing Moon/Earth React 18.3.1 or missing/stale/conflicting evidence, process a valid tag and invoke `yarn deploy` separately; neither provider mutates a target and each attempt identifies the gate closure.

### Tests for User Story 2

- [X] T026 [P] [US2] Add positive and negative gate fixtures in `tests/deployment-gate.test.mjs` covering React 18 in React or React DOM, missing evidence, stale/future/expired timestamps, malformed schema, unavailable endpoint, digest mismatch, singleton false, and off-origin redirect
- [X] T027 [P] [US2] Add registry drift tests in `tests/deployment-gate.test.mjs` covering a new active remote, missing URL, unknown alias, duplicate alias, inactive entry that is still mounted, and route/import mismatch
- [X] T028 [P] [US2] Add direct `yarn deploy` tests in `tests/deployment-gate.test.mjs` proving a closed gate exits nonzero before `gh-pages` is spawned and no bypass flag exists
- [X] T029 [P] [US2] Add workflow tests in `tests/tag-release-workflow.test.mjs` proving validation failure, gate closure, or gate evaluation error calls neither GitHub Pages nor Netlify
- [X] T030 [P] [US2] Extend `yarn test:release` to execute `tests/deployment-gate.test.mjs` alongside the existing release and tag-workflow tests in `package.json`

### Implementation for User Story 2

- [X] T031 [US2] Complete the gate integration in `scripts/check-remote-compatibility.mjs` and ensure its only success verdict is open for every active remote with matching live evidence
- [X] T032 [US2] Ensure `scripts/deploy.mjs` calls the shared verifier and builds first, then spawns `gh-pages -d dist` only after an open verdict
- [X] T033 [US2] Add a tag-workflow gate step to `.github/workflows/tag-release.yml` that evaluates tagged source/production configuration immediately before either target action and exposes affected remotes safely
- [X] T034 [US2] Preserve the hard closed state for Moon and Earth in tests and status reporting even if deployment credentials are present until their remote owners publish valid React 19 evidence

### External remote-attestation blockers (remain BLOCKED)

- [ ] T035 [US2] (BLOCKED: remote attestation adoption) Require TMX Mercury, or any active remote owner, to publish the versioned attestation and live-entry digest contract for its deployed production endpoint; see `specs/003-release-deployments/contracts/react-singleton-gate.md`
- [ ] T036 [US2] (BLOCKED: Moon/Earth React 19 adoption) Verify that TMX Moon and TMX Earth each migrate to React 19 and React DOM 19 singleton sharing and publish fresh valid attestations; README or build status alone is not evidence
- [ ] T037 [US2] (BLOCKED: production remote configuration) Provision and verify all `VITE_REMOTE_*_PATH` values for the exact production endpoints and confirm tagged builds use the same canonical registry entries

**Checkpoint**: The gate and direct deploy guard are implemented and tested; production remains blocked until T035-T037 are externally resolved and gate evidence passes.

---

## Phase 5: User Story 3 - Diagnose and Recover from Deployment Failures (Priority: P2)

**Goal**: GitHub Pages and Netlify report separate success, failure, blocked, or uncertain outcomes, and retries always reuse the original tag/SHA without recreating a release tag.

**Independent Test**: Use isolated target doubles for success, missing credentials, rejected credentials, unavailable service, and timeout; verify partial/uncertain outcomes are separately named, secrets are redacted, and a retry resolves only to the original tag/SHA.

### Tests for User Story 3

- [X] T038 [P] [US3] Add per-target result tests in `tests/deployment-gate.test.mjs` for Pages success/Netlify failure, Pages failure/Netlify success, missing/rejected credentials, timeout/uncertain, and both target success
- [X] T039 [P] [US3] Add secret-redaction assertions in `tests/deployment-gate.test.mjs` proving target tokens, auth headers, and credential-bearing commands do not appear in summaries or surfaced errors
- [X] T040 [P] [US3] Add same-tag retry tests in `tests/tag-release-workflow.test.mjs` proving reruns re-use the original tag and SHA and do not create, move, delete, or force-push a tag

### Implementation for User Story 3

- [X] T041 [US3] Implement target-specific result capture for GitHub Pages and Netlify in `.github/workflows/tag-release.yml`, including `blocked`, `succeeded`, `failed`, and `uncertain` states
- [X] T042 [US3] Implement an always-run final Actions summary in `.github/workflows/tag-release.yml` containing tag, full SHA, gate result/affected remotes, and independent target states
- [X] T043 [US3] Make provider timeout and ambiguous acknowledgement map to `uncertain`, never success, in `.github/workflows/tag-release.yml`
- [X] T044 [US3] Add safe missing/rejected credential categories and redaction to all target steps and error summaries in `.github/workflows/tag-release.yml`
- [X] T045 [US3] Verify and document same-tag/SHA retry behavior in `.github/workflows/tag-release.yml` and `specs/003-release-deployments/quickstart.md`

**Checkpoint**: Partial and uncertain deployments are visible for each target, retries preserve the original tag/SHA, and secret values are excluded from logs and summaries.

---

## Phase 6: External Activation and Production Enablement (Blocked Prerequisites)

**Purpose**: Record account, permission, and provider configuration that maintainers must verify outside repository source.

**CRITICAL**: These tasks do not make production deployment available merely because workflow code exists.

- [ ] T046 [P] (BLOCKED: GitHub Pages permission) Maintain a safe pre-activation check in repository automation or documentation showing repository Actions permissions, the selected identity, required `gh-pages` write access, branch protection, and Pages source configuration
- [ ] T047 [P] (BLOCKED: GitHub Pages provisioning) Confirm with an authorized maintainer that the repository/deployment identity can update the existing `gh-pages` branch and that GitHub Pages serves the intended branch
- [ ] T048 [P] (BLOCKED: Netlify site association) Verify the actual primary Netlify account/site association and intended production site identifier with an authorized maintainer
- [ ] T049 [P] (BLOCKED: Netlify authorization) Create/provision an approved least-privilege Netlify deployment token and store it as `NETLIFY_AUTH_TOKEN` in a protected repository secret context
- [ ] T050 [P] (BLOCKED: Netlify site settings) Store and verify `NETLIFY_SITE_ID` and required production settings as approved repository variables or protected configuration; do not assume `tmx-sun.netlify.app` alone proves the association
- [ ] T051 [P] (BLOCKED: hosting activation) Exercise GitHub Pages and Netlify with isolated or disposable credentials and test doubles before changing any production activation setting

---

## Phase 7: Documentation and Cross-Cutting Quality

**Purpose**: Publish operational guidance and complete repository quality checks without enabling deployment implicitly.

- [X] T052 [P] Document the canonical registry, gate verdict, fail-closed behavior, direct `yarn deploy` protection, and current Moon/Earth closure in `README.md`
- [X] T053 [P] Update `specs/003-release-deployments/quickstart.md` with exact test commands, workflow ordering checks, redaction checks, retry procedure, and the external activation checklist
- [X] T054 [P] Document target-specific failure categories and same-tag/SHA recovery in `specs/003-release-deployments/contracts/tag-deployment-workflow.md`
- [X] T055 [P] Document the live attestation adoption requirement and fail-closed evidence fields in `specs/003-release-deployments/contracts/react-singleton-gate.md`
- [X] T056 Add workflow and gate test comments or fixtures that explicitly identify the current React 18 Moon/Earth state and keep production deployment disabled by default
- [X] T057 Run `yarn test:release`, `yarn lint`, and `yarn build` and correct repository automation or test failures
- [X] T058 Review `.github/workflows/tag-release.yml`, `scripts/check-remote-compatibility.mjs`, `scripts/deploy.mjs`, and `package.json` for any compatibility-gate bypass, secret exposure, draft-to-deploy dependency, or unverified target assumption
- [X] T059 Add executable negative assertions that deployment automation does not publish packages, change Vite remote URLs, or invoke remote-application deployments in `tests/tag-release-workflow.test.mjs` and `tests/deployment-gate.test.mjs`
- [X] T060 Require an explicitly provisioned protected production environment and verified Netlify site ID before provider operations in `.github/workflows/tag-release.yml`; missing activation configuration must block publication without overriding the shared compatibility gate

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies; it can start immediately.
- **Foundational (Phase 2)**: Depends on Setup; it blocks every user story because the shared gate and direct-deploy guard are prerequisites.
- **User Story 1 (Phase 3)**: Depends on the foundational registry/verifier, workflow test contract, and artifact association.
- **User Story 2 (Phase 4)**: Depends on the foundational verifier and can proceed alongside US1 after Phase 2. Current remote attestation adoption tasks T035-T037 remain external blockers.
- **User Story 3 (Phase 5)**: Depends on US1 target orchestration and independent provider steps, plus US2 gate result states.
- **External Activation (Phase 6)**: Depends on the implementation and test phases but remains blocked by external GitHub/Netlify actions and remote evidence.
- **Polish (Phase 7)**: Depends on the desired implementation stories and their tests; external activation tasks are not prerequisites for documentation or repository quality checks.

### User Story Dependencies

- **US1 (P1)**: No dependency on US2 implementation details beyond the shared gate interface, but it cannot produce a real deployment until US2 evidence opens the gate.
- **US2 (P1)**: No dependency on US3; it blocks both US1 and direct `yarn deploy` until evidence and host inventory pass.
- **US3 (P2)**: Integrates with US1 provider orchestration and US2 gate outcomes; it cannot be production-activated until external hosting configuration is verified.

### Within Each User Story

- Add/expand tests before implementation for each contract.
- Registry and verifier precede workflow gate integration.
- Exact-SHA validation precedes artifact download, gate evaluation, and provider attempts.
- Gate evaluation precedes provider calls.
- GitHub Pages and Netlify steps capture independent states and continue after one target fails.
- Retry logic re-verifies the original tag/SHA and never mutates release tags.

### External Blocker Dependencies

- T035-T037 are blocked on remote owners adopting attestation and production endpoint configuration.
- T046-T051 are blocked on external maintainer provisioning and verification of GitHub Pages and Netlify.
- No blocked external task is considered complete by repository changes alone.
- Until remote attestation adoption and target activation prerequisites pass, no workflow or direct deployment task enables production.

---

## Parallel Execution Examples

### User Story 1

```text
T014 workflow trigger tests
T015 exact-SHA/artifact tests
T016 workflow dependency tests
T017/T018 workflow job split and exact-SHA resolution
T020/T021 artifact and draft sibling work
T024/T025 independent provider attempts and permissions
```

### User Story 2

```text
T026 evidence matrix fixtures
T027 registry drift fixtures
T028 direct deploy guard tests
T032 guarded deploy implementation
T033 tag-workflow gate integration
```

### User Story 3

```text
T038 per-target outcome tests
T039 secret-redaction tests
T040 same-tag retry tests
T041/T042 target result and summary implementation
T043/T044 uncertain and credential categories
```

### External Activation

```text
T046/T047 GitHub Pages permissions and branch/source verification
T048/T049 Netlify site association and secret provisioning
T050/T051 Netlify settings and isolated activation testing
```

---

## Implementation Strategy

### MVP First (User Story 1)

1. Complete Setup and Foundational, including the canonical registry and shared fail-closed verifier.
2. Implement and test exact-tag validation, artifact association, and the independent dual-target workflow.
3. Stop before production activation: with Moon/Earth evidence still React 18.3.1, the gate must remain closed.
4. Validate US1 in an isolated environment with open gate fixtures and provider doubles.

### Incremental Delivery

1. Complete Setup and Foundational.
2. Add US1 workflow ordering and independent target attempts.
3. Add US2 gate enforcement and direct `yarn deploy` protection.
4. Add US3 per-target reporting and same-tag/SHA retry guidance.
5. Complete documentation and repository checks.
6. Complete external activation tasks only after remote attestation adoption and provider configuration are independently verified.

### Suggested MVP Scope

The MVP is User Story 1 plus the shared gating foundation: exact tagged revisions, a validated `dist/` artifact, and workflow ordering that can attempt GitHub Pages and Netlify independently. Even in MVP completion, production remains blocked by the current React 18 Moon/Earth state and missing external activation evidence.

---

## Notes

- [P] tasks are parallelizable only when they modify independent files or independent test fixtures.
- User-story tasks require the [US1], [US2], or [US3] label.
- Setup, Foundational, External Activation, and Polish tasks do not use a user-story label.
- Every task description contains an exact repository or feature path.
- Blocked tasks remain unchecked and name the external adoption or provisioning dependency.
- Format is validated below; all tasks begin with `- [ ]`, include a sequential T-number, use [P] only for parallel work, and use story labels only in user-story phases.
