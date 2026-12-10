# Feature Specification: Docker Hub Release Image

**Feature Branch**: `005-docker-hub-release-image`

**Created**: 2026-12-09

**Status**: Draft

**Input**: User description: "Publish TMX Sun's Docker image to Docker Hub as part of `yarn release`, using a tag-triggered GitHub Actions workflow after tagged checks and only when the live React 19 singleton compatibility gate is open. Keep `yarn release` as the version/tag producer; do not make it handle Docker credentials or build/push directly."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Publish an eligible release image (Priority: P1)

As a maintainer or image consumer, I want a successfully validated release tag to publish the corresponding TMX Sun image to Docker Hub only when the live React 19 singleton compatibility gate is open, so that consumers can retrieve an image tied to the exact release revision without creating another production deployment path.

**Why this priority**: Publishing a versioned image is the requested release outcome, while the existing compatibility gate remains a prerequisite and production deployment remains separate.

**Independent Test**: In an isolated test repository with Docker Hub test credentials and all active remotes returning valid, current React 19 singleton evidence, push a valid release tag and verify the image is built from that tag's exact commit and is published under both required tags.

**Acceptance Scenarios**:

1. **Given** `yarn release` has pushed a valid `vMAJOR.MINOR.PATCH` tag, the exact tagged commit passes `yarn test:release`, lint, and production build checks, and the live gate verdict is open, **When** the tag-triggered workflow reaches image publication, **Then** it builds and publishes the image for that exact commit to `docker.io/$DOCKER_USERNAME/tmx-sun` with both the version tag and `latest`.
2. **Given** the workflow builds the release image, **When** it resolves the build configuration, **Then** it uses the repository's existing Dockerfile and the configured `VITE_REMOTE_TMX_MERCURY_PATH`, `VITE_REMOTE_TMX_MOON_PATH`, and `VITE_REMOTE_TMX_EARTH_PATH` build-time inputs for that tagged revision.
3. **Given** the image is published successfully, **When** a consumer requests either the release version tag or `latest`, **Then** both tags identify the image built from the same validated release commit.
4. **Given** the release image is published, **When** the workflow completes, **Then** it reports image publication status without starting or claiming an application deployment.

### User Story 2 - Keep publication blocked by the live compatibility gate (Priority: P1)

As a maintainer, I want Docker Hub publication to fail closed whenever the live React singleton compatibility gate is closed or cannot produce a verdict, so that an image containing the React 19 host is not distributed while an active remote remains incompatible or unverified.

**Why this priority**: The image is a distribution of the same host whose release is subject to the existing React 19 compatibility invariant; publication must not weaken or bypass that invariant.

**Independent Test**: Process a valid tag with the gate closed due to an incompatible remote, then with gate evaluation unavailable or erroneous; verify in both cases that no Docker Hub login/push or published tag occurs and the workflow reports publication as skipped/blocked.

**Acceptance Scenarios**:

1. **Given** any active remote is incompatible, unverified, stale, unavailable, or otherwise causes a closed gate verdict, **When** a valid tagged revision passes its checks, **Then** image build/push publication is skipped and neither the version tag nor `latest` is published.
2. **Given** live gate evaluation errors, is unavailable, or returns an ambiguous result, **When** the publishing workflow evaluates the gate, **Then** it treats the result as closed, publishes nothing, and reports a safe gate-evaluation failure.
3. **Given** the gate is closed, **When** Docker Hub credentials are present or a maintainer reruns the workflow, **Then** credentials, retry, or manual workflow inputs do not bypass the gate.
4. **Given** current repository evidence leaves the React 19 gate closed, including any active remote without affirmative live compatibility evidence, **When** this feature is enabled, **Then** no Docker Hub release image is published until the live gate itself returns open.

### User Story 3 - Diagnose publication failures safely (Priority: P2)

As a maintainer, I want build, authentication, and push failures to be visible without exposing credentials, so that I can diagnose and retry a release without confusing a failed image publication with a successful one.

**Why this priority**: A release tag can pass application checks while the external image registry operation fails; the workflow must report that separate outcome safely.

**Independent Test**: With a test registry, simulate a Docker build failure, rejected credentials, and push failure; verify each run fails visibly, publishes no false success, and exposes no secret values.

**Acceptance Scenarios**:

1. **Given** the image build or either required tag push fails, **When** the publishing workflow finishes, **Then** the tag workflow reports failure with the affected publication stage and does not report the release image as fully published.
2. **Given** `DOCKER_USERNAME` or `DOCKER_PASSWORD` is missing or rejected, **When** registry authentication is attempted after checks and an open gate, **Then** publication fails visibly with a safe authorization/configuration category and neither secret value appears in logs or summaries.
3. **Given** a valid tag is retried after a transient registry failure, **When** publication runs again for the same immutable tag and commit, **Then** it does not move or force-update a release tag and only reports success after both required image tags are confirmed.

### Edge Cases

- A tag does not match the release producer's `vMAJOR.MINOR.PATCH` format, cannot resolve to a commit, or changes its commit association: no image is published.
- Any tagged release check fails: gate evaluation and image publication do not proceed.
- The live gate is blocked by one or more active remotes, has stale or conflicting evidence, cannot reach a remote, or fails to evaluate: no image is published.
- A `VITE_REMOTE_*` build-time input required by the tagged production configuration is missing or differs between gate evaluation and image build: fail or skip publication; do not substitute a different remote configuration.
- Docker Hub authentication succeeds but the build fails: neither required image tag is reported as published.
- One tag push succeeds and the other fails: report a partial registry mutation and a failed workflow; do not report the release image as fully published.
- Docker Hub already contains a version tag: do not silently replace it with an image from a different commit.
- The gate opens only after checks complete: the verdict used for publication must be a live evaluation for the tagged source/configuration, not an earlier cached or unrelated result.
- Docker Hub publication succeeds while the application is not deployed: this is a valid image publication outcome and does not imply production deployment approval or status.
- Secrets are absent, rejected, or accidentally included in command output: report a safe failure category and never print credential values.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The repository MUST retain `yarn release` as the local version, changelog, commit, and tag producer. It MUST NOT require Docker Hub credentials locally or build or push the image directly from that command.
- **FR-002**: The repository MUST provide a tag-triggered GitHub Actions publishing workflow for valid `vMAJOR.MINOR.PATCH` release tags produced by `yarn release`.
- **FR-003**: The publishing workflow MUST validate and check out the exact commit identified by the pushed tag, verify the tag-to-commit identity, and run the tagged release checks (`yarn test:release`, lint, and production build) successfully before image publication can proceed.
- **FR-004**: After tagged checks pass and immediately before registry publication operations, the workflow MUST evaluate the live React 19 singleton compatibility gate against the tagged source and its effective production remote configuration.
- **FR-005**: The publishing workflow MUST build and push no Docker Hub image unless the live gate returns an affirmative open verdict. A closed, failed, unavailable, stale, contradictory, or ambiguous verdict MUST fail closed and result in no image publication.
- **FR-006**: While the live React 19 singleton compatibility gate is closed, the workflow MUST skip image publication. The existing gate remains authoritative; Docker Hub credentials, image build success, release checks, a tag, or manual rerun MUST NOT open or bypass it.
- **FR-007**: When publication is permitted, the workflow MUST use the existing repository Dockerfile from the exact validated tag commit and MUST build with the configured `VITE_REMOTE_TMX_MERCURY_PATH`, `VITE_REMOTE_TMX_MOON_PATH`, and `VITE_REMOTE_TMX_EARTH_PATH` build-time inputs used by the tagged production configuration. The gate and published image MUST use equivalent remote configuration. A developer-local `.env.production` file MUST NOT enter the Docker build context or override the workflow-provided inputs.
- **FR-008**: The workflow MUST publish the image at `docker.io/$DOCKER_USERNAME/tmx-sun` using `DOCKER_USERNAME` and `DOCKER_PASSWORD` as Docker Hub credentials.
- **FR-009**: Each successfully published release image MUST have both the exact `vMAJOR.MINOR.PATCH` version tag and the `latest` tag, and both tags MUST refer to the same image built from the validated commit.
- **FR-010**: The workflow MUST NOT overwrite or force-update an existing release version tag to point to a different commit. It MUST report a conflict or publication failure instead. Because a workflow-side existence check alone cannot prevent a concurrent registry write, Docker Hub MUST enforce an immutable-tag policy for version tags before publication is enabled; the workflow MUST require the repository variable `DOCKER_HUB_VERSION_TAGS_IMMUTABLE=true` and fail closed when it is absent.
- **FR-011**: A Docker build, registry authentication, or push failure MUST fail the workflow visibly and MUST NOT be reported as a successful complete publication. If the two required tag pushes have different outcomes, the workflow MUST report the partial outcome without claiming full success.
- **FR-012**: The workflow MUST use least-privilege GitHub Actions permissions: source checkout requires read-only repository access, and no package-write, deployment, or unrelated repository permission may be granted for Docker Hub publication.
- **FR-013**: Docker Hub credentials MUST be supplied only through protected GitHub Actions secrets and MUST NOT appear in command output, workflow logs, summaries, image build arguments, or user-facing failure details.
- **FR-014**: Image publication MUST NOT deploy TMX Sun to GitHub Pages, Netlify, Docker-hosted infrastructure, or any other application hosting target, and MUST NOT invoke or alter any deployment operation.
- **FR-015**: The publishing workflow MUST identify the exact tag and commit in its safe outcome report and distinguish skipped/blocked publication from successful, failed, or partial registry publication.
- **FR-016**: A retry MUST remain associated with the same immutable release tag and commit; it MUST NOT create, move, delete, or force-push a Git release tag.

### Scope

- Publish a release-tagged TMX Sun Docker image to Docker Hub following successful tagged checks and an open live React 19 singleton gate.
- Publish the same built image with both its `vMAJOR.MINOR.PATCH` tag and `latest`.
- Use the existing Dockerfile and the configured Vite remote build-time inputs.
- Report safe and distinct validation, gate, build, authentication, and push outcomes.

### Superseded Scope Statements

- This feature supersedes the earlier exclusion of container-image publication in `specs/002-github-tag-release/spec.md`. The local release command remains the tag producer and does not perform registry authentication, image building, or pushing.
- This feature supersedes the local-only Docker publication boundary in `specs/004-dockerization/spec.md` only to allow gated Docker Hub release-image publication from GitHub Actions. Local Docker/Compose use remains supported, and the existing Dockerization behavior is otherwise unchanged.
- Neither supersession weakens, bypasses, or redefines the React 19 singleton compatibility gate. A closed or indeterminate live gate continues to prohibit publication, and image publication never constitutes application deployment.

### Non-Goals

- Moving Docker Hub credentials, image building, or image pushing into `yarn release`.
- Publishing an image from ordinary branch builds, pull requests, or tags that do not match the release tag format.
- Publishing while the live React 19 singleton compatibility gate is closed or cannot be evaluated.
- Deploying the application or changing GitHub Pages, Netlify, or any production hosting target.
- Changing the existing Dockerfile, local Compose workflow, application routes, remote applications, or release version/tag production behavior.
- Publishing prerelease, branch, or unversioned image tags other than the required `latest` alias for an eligible stable release.

### Key Entities

- **Release tag**: The immutable `vMAJOR.MINOR.PATCH` Git tag created and pushed by `yarn release`.
- **Validated commit**: The exact commit resolved from the release tag and used for release checks, gate evaluation, and image build.
- **Live compatibility verdict**: The open or closed result from current React/React DOM singleton evidence for every active remote in the tagged production configuration.
- **Docker Hub image**: The TMX Sun container image at `docker.io/$DOCKER_USERNAME/tmx-sun`, built from the existing Dockerfile and validated commit.
- **Image tags**: The version-specific `vMAJOR.MINOR.PATCH` tag and `latest`, which identify the same successfully published image.
- **Registry credentials**: The protected `DOCKER_USERNAME` and `DOCKER_PASSWORD` values used only by the publishing workflow to authenticate with Docker Hub.
- **Remote build-time inputs**: The configured Mercury, Moon, and Earth `VITE_REMOTE_*` values embedded by the existing Docker build.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In 100% of tested valid release-tag runs where tagged checks pass and the live gate is open, the image published to `docker.io/$DOCKER_USERNAME/tmx-sun` is built from the exact validated tag commit.
- **SC-002**: In 100% of tested runs where any tagged check fails or the live compatibility verdict is closed, unavailable, or erroneous, no Docker Hub release image or required image tag is published.
- **SC-003**: In 100% of successful publication runs, the `vMAJOR.MINOR.PATCH` tag and `latest` identify the same image built with the tagged production configuration's configured `VITE_REMOTE_*` inputs.
- **SC-004**: In 100% of simulated Docker build, authentication, or push failures, the workflow reports a non-success outcome and does not claim complete image publication.
- **SC-005**: In 100% of tested workflow runs, Docker Hub credential values are absent from logs, summaries, image build arguments, and surfaced failure details.
- **SC-006**: No run of `yarn release` performs Docker Hub authentication, image building, or image pushing, and no image-publication run invokes an application deployment operation.
- **SC-007**: In 100% of tested retries, publication remains tied to the original tag and commit and does not move, recreate, or force-push the Git release tag.

## Assumptions

- `yarn release` continues to create and push stable `vMAJOR.MINOR.PATCH` tags after its existing local checks and confirmation flow.
- The tagged release workflow remains responsible for validating the tag and running `yarn test:release`, lint, and production build checks against the exact tagged commit before publication.
- The React singleton gate and live evidence protocol defined by the release deployment feature remain authoritative; publication uses a live verdict for all active remotes and fails closed.
- The existing Dockerfile remains the source of image build behavior, and the configured Vite remote URL inputs are available to the publishing workflow without changing the Dockerfile's established defaults.
- `DOCKER_USERNAME` and `DOCKER_PASSWORD` are provisioned as protected GitHub Actions secrets with credentials scoped to the required Docker Hub repository actions.
- The Docker Hub repository `tmx-sun` exists under the account named by `DOCKER_USERNAME`, or is provisioned separately before publication is enabled.
- The Docker Hub repository enforces immutable version tags through its registry-side policy, and `DOCKER_HUB_VERSION_TAGS_IMMUTABLE` is set to `true` only after that policy is enabled. The workflow rejects an already-existing version tag and treats registry preflight errors as blocked; the registry policy closes the race between preflight and push.
- The Docker Hub repository and version-tag metadata endpoint are readable by the workflow's preflight request; any authorization, network, or unexpected status fails closed before building.
- Stable release images are the only version-specific images in scope; `latest` is updated only as part of the same eligible release publication.
- Image publication distributes a container artifact only; production application deployment remains a separate operation governed by the unchanged React 19 singleton gate.
