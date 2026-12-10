# Implementation Plan: Docker Hub Release Image

**Branch**: `005-docker-hub-release-image` | **Date**: 2026-12-09 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/005-docker-hub-release-image/spec.md`

## Summary

Extend the existing tag-triggered GitHub Actions release workflow so an eligible
stable `vMAJOR.MINOR.PATCH` tag produces and publishes one Docker Hub image from
that exact tagged commit. `yarn release` remains the local version/changelog/commit/
tag producer and will not gain Docker credentials or Docker build/push behavior.

The existing `validate-tag` job will continue to resolve, check out, test, lint,
and build the exact tagged commit. The existing `deploy-release` job and its
GitHub Pages/Netlify behavior remain unchanged. A separate Docker Hub publication
job will depend only on successful tag validation, re-check the tag-to-SHA identity,
evaluate the live compatibility gate immediately before registry operations, and
perform no Docker login/build/push when that gate is closed or unevaluable.

When the gate is open, the job will build from the existing Dockerfile at the
validated commit with the three configured `VITE_REMOTE_*` build-time inputs,
prevent replacement of an existing version tag, and publish the same image under
both `vX.Y.Z` and `latest`. Publication is an image-distribution outcome only; it
does not deploy, publish a draft, or alter the application hosting targets.

## Technical Context

**Language/Version**: Node.js ESM and Node 24 in GitHub Actions; YAML and Bash workflow automation; Docker/Buildx on the Ubuntu runner

**Primary Dependencies**: Existing Yarn scripts and lockfile; existing
Dockerfile; `scripts/check-remote-compatibility.mjs`; Docker CLI/Buildx;
Docker Hub registry; GitHub Actions protected secrets

**Storage**: Git tag/ref and commit SHA; GitHub Actions run outputs and logs;
Docker Hub manifests/tags; protected repository/Actions credentials

**Testing**: Extend `yarn test:release` workflow tests and gate tests; run
`yarn lint` and `yarn build`; use Docker, registry, credential, and remote
fixtures/mocks rather than a real release

**Target Platform**: GitHub-hosted Ubuntu runner; Docker Hub repository
`docker.io/$DOCKER_USERNAME/tmx-sun`

**Project Type**: Repository automation and container release artifact

**Performance Goals**: At most one Docker Hub publication attempt per matching
tag run/retry; live gate checks are bounded and complete before registry
authentication or build operations

**Constraints**:
- Local `yarn release` creates and pushes only the existing release commit/tag
  path. It must not accept Docker credentials or invoke Docker, registry login,
  image build, or image push.
- Valid publication triggers are stable `vMAJOR.MINOR.PATCH` tags only. Prerelease
  and malformed tags may remain validated but must not publish Docker images.
- Publication must resolve and verify the exact tag commit, requiring
  `git rev-parse HEAD` and `git rev-parse "${TAG_NAME}^{commit}"` to equal the
  validation output and GitHub event commit.
- Docker Hub operations cannot begin until tag validation has succeeded and the
  live gate has returned an affirmative `open` verdict for the tagged source
  and effective remote configuration.
- The gate used for publication must be fresh at the point immediately before
  login/build/push. It must not rely on an earlier deployment-job result,
  cached evidence, a remote registry unrelated to the tagged build, or a
  successful build by itself.
- The gate and Docker build must use the same effective values for
  `VITE_REMOTE_TMX_MERCURY_PATH`, `VITE_REMOTE_TMX_MOON_PATH`, and
  `VITE_REMOTE_TMX_EARTH_PATH`. Missing or ambiguous values close or block
  publication rather than falling back to a different remote configuration.
- Preserve `.env.production` in the Docker build context for local Compose
  fallback behavior. The publishing job must require all configured remote
  values and pass them explicitly as build arguments so the published image and
  live gate use the same effective configuration.
- Docker credentials are supplied only as protected secrets to registry
  authentication and are never command arguments, build arguments, logs,
  summaries, or failure details.
- Use the existing Dockerfile and no runtime remote-URL mutation. Build time
  inputs may be passed only through Docker build arguments for those existing
  Vite variables.
- The version tag must be immutable: never create a different tag association,
  force-push a Git tag, replace Docker's existing version tag, or repoint it
  to a different image.
- Docker publication must not invoke `gh-pages`, Netlify, remote application
  deployment, package publication, or any application hosting operation.
- Least privilege applies: top-level workflow permissions remain
  `contents: read`; the publication job has no package, deployment,
  repository-write, or unrelated permission.

## Constitution Check

The constitution file remains the unratified placeholder template. The operative
repo constraints are the React 19 singleton gate, existing release quality gates,
and non-deployment containerization from `AGENTS.md`.

**Pre-research gate: PASS.** This design adds a gated distribution artifact but
does not change application behavior, relax the compatibility gate, or add a
production application deployment path.

**Post-design gate: PASS.** Exact-tag validation precedes publication, publication
is fail-closed on live compatibility, Docker credentials remain secret, and the
existing deployment job is not changed. The Docker image is one additional
container artifact, not hosting authorization.

## Project Structure

### Documentation (this feature)

```text
specs/005-docker-hub-release-image/
├── spec.md
└── plan.md
```

No additional planning artifact is needed by this plan. If implementation later
requires detailed contracts or run commands, they must be added as explicit
follow-up design rather than inferred here.

### Source and configuration changes

```text
.github/workflows/tag-release.yml  # Add an independent Docker Hub publication job
tests/tag-release-workflow.test.mjs # Assert publication graph, gate, secrets,
                                    # exact commit, and tag immutability contracts
tests/deployment-gate.test.mjs      # Reuse/extend live gate and configuration checks
Dockerfile                          # Existing build stages and Vite remote build args
scripts/check-remote-compatibility.mjs # Live gate invoked for tagged publication
scripts/release.mjs                 # No Docker or registry behavior
```

Existing files and behavior that must not change for this feature:

```text
package.json                        # yarn release/script behavior unchanged
scripts/deploy.mjs                  # Existing guarded local deployment behavior
.github/workflows/*                 # Existing deployment targets remain unchanged
README.md                           # No documentation edits in this plan scope
compose.yml                         # Local container workflow unchanged
src/                               # No application change
specs/003-release-deployments/      # Deployment plan/job behavior unchanged
tasks.md or feature task files      # This plan does not create or modify tasks
```

## Phase 0: Outline & Research

### Existing implementation findings

- `yarn release` in `scripts/release.mjs` prepares an exact release commit,
  creates an annotated SemVer tag, pushes the commit, and then pushes only the
  existing tag. It has no Docker or registry operations.
- `.github/workflows/tag-release.yml` currently triggers on `push.tags: v*`,
  validates SemVer, resolves `TAG_NAME^{commit}`, compares it to `github.sha`,
  checks out the exact commit, runs release tests/lint/build, and uploads a
  run-bound validated artifact.
- `deploy-release` already runs exact-SHA/tag/artifact verification and invokes
  `check-remote-compatibility.mjs` immediately before independent GitHub Pages
  and Netlify deployment attempts. Its provider behavior and outcomes must remain
  unchanged.
- `check-remote-compatibility.mjs` reads the canonical active-remote registry,
  verifies host and inventory state, fetches uncached live evidence for every
  active remote, and returns `verdict: open` only when all evidence is affirmative.
- The Dockerfile is a multi-stage Node 24/nginx build that already declares the
  three remote `VITE_REMOTE_*` build arguments and can build the exact source
  checkout.
- `tests/tag-release-workflow.test.mjs` verifies workflow ordering, tag identity,
  quality gates, permissions, and the current deployment contract.

### Decisions

1. **Keep the existing validation/deployment boundaries.** Do not modify the
   `deploy-release` job's steps or provider behavior. Add a sibling
   `publish-docker-hub` job keyed from `validate-tag`, not from `draft-release`
   and not from a draft Release event.

2. **Require a stable release tag for Docker publication.** The workflow may
   continue to validate SemVer prereleases, but Docker publication must detect
   `TAG_NAME` matching an exact `^v(0|[1-9][0-9]*)...` stable form and skip
   prerelease/build-metadata tags. Invalid or lightweight/unresolvable tags never
   reach publication.

3. **Re-evaluate the live gate in the Docker publication job.** Reusing the
   `deploy-release` gate result would couple Docker publishing to provider-job
   timing and would require a new cross-job trust contract. The Docker job will
   instead checkout the validated SHA, install pinned dependencies, and execute
   `check-remote-compatibility.mjs` immediately before registry authentication,
   build, or push. The script's JSON verdict and exit code must both confirm
   `open`; malformed, blocked, stale, unavailable, contradictory, or ambiguous
   output is converted to a closed publication state.

4. **Bind gate and build configuration.** Capture all three repository variables
   once into explicit job environment variables and pass the same values to the
   gate and Docker build as `VITE_REMOTE_*` values/build arguments. Reject empty
   or inconsistent values. The gate and image must use the same effective
   Vite remote configuration; do not use Docker defaults or a second remote
   registry for the build.

5. **Put Docker operations after all non-registry gates.** Order is:
   exact-SHA/tag re-verification; stable-tag check; Node/pinned dependency setup;
   fresh live gate; protected credential/configuration check; Docker Hub login;
   existing-version-tag conflict check; build of the Dockerfile at the exact
   commit; prepare version and `latest` references; push, verify, and summarize.
   Closed gate, validation failure, missing configuration, or an invalid tag
   stops before login, build, and push.

6. **Authenticate only after gate success.** Use `DOCKER_PASSWORD` only through
   `docker login --username "$DOCKER_USERNAME" --password-stdin`. Define
   `DOCKER_USERNAME` and `DOCKER_PASSWORD` only as protected Actions secrets.
   Avoid shell tracing, command arguments containing credentials, provider logs,
   summaries, or Docker build arguments containing credential values.

7. **Build the repository Dockerfile exactly once from the validated checkout.**
   Use `docker build`/Buildx against the repository root and existing Dockerfile,
   with explicit build arguments for only the three remote inputs plus OCI labels
   containing the exact tag and full commit. Do not build `dist/` as a separate
   source for Docker; the Dockerfile performs its own tagged production build.
   Do not add runtime environment mutation or secret build arguments.

8. **Preserve Docker tag immutability.** A workflow-side existence check cannot
   prevent a concurrent registry write, so publication also requires Docker Hub
   to enforce immutable tags for release-version tags. Require the repository
   variable `DOCKER_HUB_VERSION_TAGS_IMMUTABLE=true` as an explicit provisioning
   confirmation. Query the repository API and exact version-tag API; any
   unavailable/error response fails closed. HTTP 404 for the tag proves absence.
   If the exact version tag exists, pull it and verify its immutable OCI version,
   commit, and remote-configuration hash labels; only a verified exact match may
   be reused, without pushing or moving the version tag. A mismatch fails as a
   conflict. Push `latest` only after the immutable version tag is established
   and only to that same image digest. A successful
   result requires confirmation that both required registry tags resolve to the
   same digest. Retrying never moves a Git tag or invokes `git push/force-push`.

9. **Classify outcomes without secrets.** Report and fail distinctly for
   skipped/blocked gate, stable-tag/config validation, Docker build,
   authentication, existing-tag conflict, version-push failure, latest-push
   failure, partial mutation, and fully successful publication. If the version
   push succeeds and `latest` fails, report partial registry publication rather
   than claiming complete success. If login/build fails, publish no false success.

10. **Keep deployment separate.** Docker Hub success neither changes nor waits
    for GitHub Pages/Netlify deployment and does not imply an application
    deployment. The existing deployment job remains the sole application
    hosting path and retains its current environment and provider behavior.

11. **Protect retries.** The same pushed tag and exact commit are the only
    rerun identity. A workflow rerun must not select branch `HEAD`, create a
    release tag, force-update it, or substitute a new commit. Registry retries
    may inspect and reapply `latest` only if the immutable version-tag identity
    is proven unchanged.

### Gate result strategy

The fresh-evaluation approach is selected. The existing deployment gate result
is intentionally not consumed as an implicit Docker publication signal because
cross-job output would require a new artifact-bound verdict contract and could
not prove that the Docker build's remote variables match exactly at publication
time. Re-running the existing live gate is bounded, uses the tagged source and
same repository variables, and is the safer fail-closed behavior.

## Phase 1: Design & Contracts

### Data model

No persistent application data model is introduced. The publication contract
uses these transient identities:

- **Release tag**: exact stable `vMAJOR.MINOR.PATCH` text from the push event.
- **Validated commit**: full SHA resolved from the tag and rechecked against
  checkout and event identity.
- **Remote build configuration**: the three effective Vite federation values
  supplied to both gate and Docker build.
- **Live compatibility verdict**: fresh open/closed JSON result plus its
  exit status at publication time.
- **Docker image**: repository image built from the exact commit and existing
  Dockerfile.
- **Image digest**: immutable registry digest common to `vX.Y.Z` and `latest`
  after successful publication.
- **Registry outcome**: skipped/blocked, authenticated, built, version conflict,
  version pushed, partial, verified, or failed.

### Interface contracts

#### Tag publication job contract

- Trigger: only the existing pushed-tag workflow; no branch, PR, release, or
  workflow-run trigger is added.
- Dependencies: `needs: validate-tag`.
- Identity:
  checkout exact `needs.validate-tag.outputs.commit_sha`;
  re-verify tag resolves to that SHA;
  reject prerelease/build metadata for Docker publication;
  do not use branch `HEAD`.
- Gate:
  execute `check-remote-compatibility.mjs` with the three configured variables;
  require process success and parsed `verdict == "open"`; any other result is
  blocked and remains blocked for publication.
- Registry:
  require protected `DOCKER_USERNAME` and `DOCKER_PASSWORD`;
  login via stdin after the gate;
  no login/build/push for closed gate or failed validation.
- Image:
  build existing Dockerfile, label tag/commit, and pass only the three remote
  Vite build arguments.
- Push:
  require confirmed registry-side version-tag immutability and preflight version-tag existence, prevent overwrite/conflict,
  push version tag and `latest`, and verify digest identity.

#### Publication outcome contract

The job summary and final step must distinguish:

- **Skipped/blocked**: no login, build, or push.
- **Configuration/identity failure**: no login/build/push.
- **Build failure**: no publication reported.
- **Authentication failure**: no build/push after login attempt.
- **Tag conflict**: no push or overwrite.
- **Partial**: version push succeeded and latest push failed (or the inverse,
  with exact affected stage).
- **Verified success**: version and latest both resolve to the same image digest
  built for tag/SHA.

No outcome may include secret values or secret-bearing command lines.

### Validation strategy

Extend `tests/tag-release-workflow.test.mjs` and the release test suite to verify:

1. **Skipped gate**:
   - Closed, unavailable, stale, contradictory, malformed, or errored gate
     prevents every Docker login/build/push step.
   - Missing or mismatched remote configuration closes publication.
   - Credentials present do not override a closed gate.

2. **Eligible run contract**:
   - Stable SemVer tag is required.
   - `validate-tag` success is the sole publication dependency.
   - Exact SHA/tag identity is rechecked in the publication job.
   - Gate is placed after identity/artifact-independent source verification and
     immediately before registry operations.
   - Open gate is followed by login/build/push and final digest verification.
   - Dockerfile and the exact tagged commit are used.

3. **Tagged build configuration**:
   - All three `VITE_REMOTE_*` variables are passed explicitly to gate and Docker
     build with identical values.
   - No secret or non-remote build argument is added.
   - A missing variable or mismatch fails closed.

4. **Docker failures**:
   - Build failure never authenticates or pushes in an already-open gate run;
     authentication is ordered first only after gate but build failure is reported
     safely.
   - Rejected/missing credentials fail as authentication/configuration category
     with no secret output.
   - Version push failure, latest push failure, and partial outcomes are distinct.
   - `latest` is attempted only after the immutable version tag is established,
     so a latest-only registry mutation is prevented by ordering rather than
     represented as an expected outcome.
   - Final success requires both tags to resolve to the same digest.

5. **Tag immutability**:
   - Publication is blocked unless the explicit immutable-tag provisioning
     variable is enabled.
   - Any already-existing version tag whose labels do not prove the same tag,
     validated commit, and remote configuration, or any ambiguous preflight
     response, fails without a version push or force option.
   - A retry for the same immutable tag/commit/configuration leaves the version
     tag unchanged and may only push/confirm `latest` from the verified image.
   - Workflow text contains no `git push`, `git tag -f`, or force-tag mutation.

6. **Least privilege**:
   - Top-level `permissions: contents: read`.
   - Publication job grants no package write, deployment write, contents write,
     or unrelated scope.
   - Docker secrets are not referenced in `run` shell arguments, build args,
     logs, summary text, or uploaded artifacts.

7. **Exact commit and build**:
   - Tag name and full SHA are carried into Docker labels or equivalent
     provenance.
   - The Docker build is invoked for the checked-out SHA, not branch `HEAD`.
   - Existing Dockerfile is used.
   - No checkout, dist download, or build artifact from another run/SHA is used
     for the image source.

8. **No application deployment**:
   - Publication job contains no gh-pages/Netlify steps or provider mutations.
   - Existing `deploy-release` behavior remains unchanged.
   - `yarn release` has no Docker login/build/push code or Docker credential
     requirement.

Use mocked Docker/registry responses for workflow contract tests and gate fixtures
for live-evidence outcomes. Do not run a real Docker Hub push or production
deployment as a validation step.

## External Activation Gate

Before enabling image publication, maintainers must provision:

- Protected `DOCKER_USERNAME` and `DOCKER_PASSWORD` GitHub Actions secrets scoped
  to the required Docker Hub repository.
- A repository/configuration environment or secret policy that prevents
  untrusted workflows from receiving Docker credentials.
- The Docker Hub repository `tmx-sun` under the account named by
  `DOCKER_USERNAME`, or separate repository provisioning.
- Docker Hub repository-side immutable version-tag policy is enabled before
  setting `DOCKER_HUB_VERSION_TAGS_IMMUTABLE=true`; the workflow requires both
  this provisioning confirmation and an absent tag before pushing.
- Affirmative live evidence for every active remote under the configured
  production `VITE_REMOTE_*` URLs. Moon and Earth remain blockers until their
  documented and live singleton evidence changes.

Source and workflow design cannot verify account-level Docker Hub access or
remote-side attestation state. Missing or uncertain prerequisites must leave
publication blocked or visibly failed without registry mutation.

## Complexity Tracking

No constitution violations. A separate Docker publication job is necessary to
keep the existing deployment job behavior unchanged while enforcing a fresh
Docker-specific gate immediately before registry operations. Fresh re-evaluation
is more complex than reusing a cross-job gate, but it avoids stale evidence and
creates no implicit trust relationship between image publication and application
deployment.
