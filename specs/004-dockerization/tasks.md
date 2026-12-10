# Tasks: Local Docker Support

**Input**: `specs/004-dockerization/spec.md` and `specs/004-dockerization/plan.md`

**Prerequisites**: reviewed plan, approved spec, existing Vite build, and Node 24/Corepack environment

**Tests**: No new automated test suite is requested; validate through Docker/Compose smoke checks and existing repository quality gates.

**Organization**: Setup, foundational container hygiene, and separate user-story phases preserve independent implementation and validation.

## Phase 1: Setup

**Purpose**: Establish local Docker build hygiene without changing application behavior.

- [X] T001 Create repository-root `.dockerignore` excluding `node_modules`, `dist`, `.git`, Docker metadata, editor files, logs, coverage, and local development/environment secrets while retaining `.env.production` in the build context

---

## Phase 2: Foundational

**Purpose**: Add shared static-serving configuration required by every local container path.

**⚠️ CRITICAL**: No user-story implementation can produce the final container until this phase is complete.

- [X] T002 [P] Add repository-root `nginx.conf` that serves existing static files normally and falls back to `/index.html` for `/`, `/tmx-mercury`, `/tmx-moon`, `/tmx-earth`, `/tmx-venus`, and unknown SPA paths
- [X] T003 [P] Configure nginx cache behavior in `nginx.conf` so hashed static assets are cached appropriately while `index.html` remains non-cached or normally cached

**Checkpoint**: Static build output and SPA fallback behavior are defined for the container runtime.

---

## Phase 3: User Story 1 - Run TMX Sun locally in a container (Priority: P1) 🎯 MVP

**Goal**: Produce the existing Vite static bundle and serve it locally through nginx on host port 3000.

**Independent Test**: Run `docker compose up --build -d`, open `http://localhost:3000`, and verify `/`, `/tmx-mercury`, `/tmx-moon`, `/tmx-earth`, `/tmx-venus`, and emitted static assets respond correctly.

- [X] T004 [P] [US1] Create the Node 24 Alpine build stage in `Dockerfile`, enable Corepack, install the frozen Yarn dependencies, copy the source under build context, and run `yarn build`
- [X] T005 [P] [US1] Add the nginx Alpine runtime stage in `Dockerfile`, copy `dist/` and `nginx.conf`, and expose container port 80
- [X] T006 [US1] Create `compose.yml` with one local service, `Dockerfile` build context, and `3000:80` port mapping
- [X] T007 [US1] Verify the container build and port mapping start only local static hosting and do not invoke `scripts/release.mjs`, `scripts/deploy.mjs`, workflows, or any deployment command

**Checkpoint**: The P1 container serves the production SPA locally and preserves direct-route and asset behavior.

---

## Phase 4: User Story 2 - Configure remote URLs for a container build (Priority: P2)

**Goal**: Support optional build-time federation remote overrides while preserving `.env.production` defaults for omitted or empty values.

**Independent Test**: Build once without overrides and confirm `.env.production` URLs remain in `dist/`; rebuild with distinct explicit values and confirm those values replace all supplied remote entries.

- [X] T008 [P] [US2] Declare `VITE_REMOTE_TMX_MERCURY_PATH`, `VITE_REMOTE_TMX_MOON_PATH`, and `VITE_REMOTE_TMX_EARTH_PATH` as optional build arguments in `Dockerfile`
- [X] T009 [US2] Implement conditional shell export logic in `Dockerfile` so only non-empty arguments override Vite variables and omitted or empty arguments fall through to `.env.production`
- [X] T010 [US2] Expose shell/Compose `.env` values as optional service build arguments in `compose.yml` without replacing Dockerfile fallback behavior
- [X] T011 [US2] Document build-time-only override syntax and rebuild requirements in `README.md`, including the three `VITE_REMOTE_*` variable names
- [X] T012 [US2] State in `README.md` that Docker and Compose are local-only, changing remote URLs requires a rebuild, and runtime environment mutation is not supported

**Checkpoint**: P2 builds support explicit overrides and reliably preserve existing defaults when values are omitted or empty.

---

## Phase 5: Polish & Cross-Cutting Concerns

**Purpose**: Complete documentation and validate compatibility, release, and deployment boundaries.

- [X] T013 [P] Add the Docker prerequisite, build/run/stop, host URL, override, and rebuild workflow to `README.md`
- [X] T014 [P] Verify `Dockerfile`, `compose.yml`, `nginx.conf`, and `README.md` make no changes to `vite.config.ts`, `config/active-remotes.json`, remote registry, React shared singleton settings, or `.env.production`
- [X] T015 [P] Build and inspect the default container output to prove the three `.env.production` remote URLs are preserved when overrides are omitted or empty
- [X] T016 [P] Build and inspect the override container output to prove distinct explicit `VITE_REMOTE_*` values are embedded for supplied arguments
- [X] T017 [P] Run HTTP checks against `http://localhost:3000/`, known routes, an emitted `dist/` asset, and an unknown SPA path; confirm routes return the SPA entry, assets are served normally, and unknown paths leave existing app behavior intact
- [X] T018 Run `yarn test:release`, `yarn lint`, and `yarn build` and confirm all existing release gates and production build behavior pass
- [X] T019 Run `docker compose down` cleanup and verify no Docker/Compose operation changes release, deploy, workflow, or React 19 compatibility-gate decisions

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies.
- **Foundational (Phase 2)**: Depends on Setup; blocks container runtime implementation.
- **User Story 1 (Phase 3)**: Depends on Foundational.
- **User Story 2 (Phase 4)**: Depends on the Docker build stage from User Story 1; should be independently testable by build-result inspection.
- **Polish (Phase 5)**: Depends on both user stories and cannot validate Docker behavior before containers are runnable.

### User Story Dependencies

- **User Story 1 (P1)**: No dependency on User Story 2, but must provide the runnable build before P2 override validation.
- **User Story 2 (P2)**: Builds on the P1 Dockerfile and Compose service; does not alter P1's default behavior.

### Within Each User Story

- Dockerfile stages and nginx configuration may be authored in parallel.
- Compose must reference the completed Docker build context and runtime port.
- Build-argument declarations precede conditional export implementation.
- Compose argument exposure and README override documentation may proceed after Dockerfile argument names are fixed.

---

## Parallel Opportunities

- T002 and T003 can be completed together in `nginx.conf`.
- T004 and T005 can be completed together in `Dockerfile`.
- T008 can precede T009 but T008 and T013 may proceed independently once variable names are known.
- T015 and T016 require separate builds but can be performed as separate parallel validation activities.
- T014 and T017 can validate preserved boundaries and HTTP behavior independently after the container is runnable.

---

## Parallel Example: User Story 1

```text
Task: "Create the Node 24 Alpine build stage in Dockerfile"
Task: "Add the nginx Alpine runtime stage in Dockerfile"
Task: "Add SPA fallback and static serving to nginx.conf"
Task: "Create the Docker build-context exclusions in .dockerignore"
```

---

## Parallel Example: User Story 2

```text
Task: "Declare all three remote build arguments in Dockerfile"
Task: "Expose optional remote values as Compose build arguments in compose.yml"
Task: "Document remote overrides and rebuild requirements in README.md"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Setup and `.dockerignore`.
2. Complete Foundational nginx SPA/static behavior.
3. Complete User Story 1 Dockerfile and Compose service.
4. Stop and validate the P1 container at `http://localhost:3000`.

### Incremental Delivery

1. Deliver P1 local static hosting.
2. Add P2 build-time remote override support.
3. Add README and complete default/override, HTTP, release, lint, build, and boundary validation.

---

## Notes

- [P] tasks use different files or independent validation work and have no dependency on incomplete tasks.
- [US1] and [US2] labels identify user-story-specific work; setup, foundational, and polish tasks remain unlabeled.
- Suggested MVP scope is User Story 1.
- Preserve `yarn test:release`, `yarn lint`, `yarn build`, existing `.env.production`, federation configuration, and the fail-closed React 19 compatibility gate.
