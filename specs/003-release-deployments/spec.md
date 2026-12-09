# Feature Specification: Release-Triggered Dual Deployment

**Feature Branch**: `003-release-deployments`

**Created**: 2026-12-07

**Status**: Draft

**Input**: Start deployments to GitHub Pages and Netlify after `yarn release` completes and pushes its release tag. The React 19 host must remain blocked from deployment until every active Module Federation remote supports the React 19 singleton contract.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Start both production deployments from a release tag (Priority: P1)

As a maintainer, I want a successfully pushed release tag to start deployment to both GitHub Pages and Netlify so that both production hosts are updated from the same release without manually starting separate deployments.

**Why this priority**: Publishing both documented host targets is the requested outcome. A release tag pushed by `yarn release` is the established release event and identifies the exact revision to deploy.

**Independent Test**: In a safe test environment with the deployment gate satisfied and both destinations configured, push one valid release tag using the release flow and verify that both destinations report an attempt for that same tag and revision.

**Acceptance Scenarios**:

1. **Given** `yarn release` has pushed a valid release tag and the exact tagged revision passes release validation, **When** the tag event is processed, **Then** deployments to GitHub Pages and Netlify are both started for that tagged revision.
2. **Given** both deployments complete successfully, **When** the release deployment status is reported, **Then** it identifies both destinations and the release tag as successful.
3. **Given** no new release tag has been pushed, **When** ordinary changes are pushed or a release draft is created, **Then** this release-triggered deployment flow does not start.

### User Story 2 - Keep incompatible host builds out of production (Priority: P1)

As a maintainer, I want every production deployment path to enforce the React singleton compatibility gate so that a React 19 host is never deployed while any active Module Federation remote is incompatible.

**Why this priority**: A deployment can break routes across the host even when the host itself builds successfully. The compatibility invariant takes precedence over automatic delivery.

**Independent Test**: With at least one active remote identified as lacking React 19 singleton compatibility, process a valid release tag and separately attempt the existing `yarn deploy` path; verify that neither production target changes and each blocked attempt explains the incompatible remote. Then verify that deployments are permitted only after compatibility has been confirmed for every active remote.

**Acceptance Scenarios**:

1. **Given** any active remote has not been confirmed compatible with the host's React 19 and React DOM singleton contract, **When** a release tag triggers deployments, **Then** both production deployments remain blocked and the status identifies the gate and the missing or incompatible remote.
2. **Given** the README's current remote status, where Moon and Earth advertise React 18.3.1, **When** the feature is first enabled, **Then** it does not deploy the React 19 host to either target.
3. **Given** every active remote has current, affirmative React 19 singleton compatibility evidence, **When** the valid tagged revision passes its required checks, **Then** the gate permits both deployments.
4. **Given** a maintainer invokes the existing `yarn deploy` production path directly, **When** the compatibility gate is not satisfied, **Then** that deployment is also blocked; there is no user override or alternate production path that bypasses the gate.
5. **Given** compatibility evidence is missing, stale, contradictory, or cannot be checked, **When** a production deployment is considered, **Then** the gate fails closed and neither target is deployed.

### User Story 3 - Diagnose and recover from deployment failures (Priority: P2)

As a maintainer, I want target-specific deployment results and safe recovery guidance so that a partial or failed dual deployment is visible and can be retried without creating a new release.

**Why this priority**: The destinations are independent services; a single success must not conceal a failure or imply that both hosts serve the same release.

**Independent Test**: Simulate an unavailable target, rejected credentials, and a deployment that succeeds for only one destination. Verify that the result reports each destination separately, discloses no secret values, and supports retrying the same tagged revision.

**Acceptance Scenarios**:

1. **Given** one destination deploys successfully and the other fails, **When** the release attempt finishes, **Then** the result reports partial success and names the failed destination without claiming a complete deployment.
2. **Given** a target is missing required configuration or rejects its credentials, **When** its deployment is attempted, **Then** that target fails visibly with an actionable configuration or authorization category and no credential is printed.
3. **Given** a target deployment failed or its result is uncertain, **When** an authorized maintainer retries, **Then** the retry refers to the same tag and revision, reports the outcome for each destination, and does not create another release tag.

### Edge Cases

- The pushed ref is malformed, cannot be resolved, or does not identify a commit: no target is deployed and the failure is associated with that ref.
- Validation of the exact tagged revision fails: deployment does not start.
- A new active remote was added but has no compatibility evidence: the gate blocks both destinations until that remote is checked.
- A compatibility check cannot reach a remote, finds different React/React DOM majors, or returns an ambiguous result: treat the gate as unsatisfied.
- One target is configured and the other is not: do not infer or fabricate the missing destination configuration; report the configured target's result and the other target's configuration failure.
- A deployment operation times out after the target may have accepted it: report the result as uncertain and require a safe same-tag retry or target-state confirmation; do not report success without evidence.
- The target already serves the requested tag: do not create a second release; report whether the target is already current or whether a retry is needed.
- A valid release draft exists but no deployment gate approval exists: draft creation alone does not permit deployment.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: A valid release tag pushed by the completed `yarn release` flow MUST be the trigger for starting the release deployment process. Ordinary branch pushes and draft-release creation alone MUST NOT trigger it.
- **FR-002**: The deployment process MUST resolve and deploy the exact commit identified by the pushed tag, and MUST report the tag and commit associated with each destination attempt.
- **FR-003**: After exact-tag validation succeeds and the deployment gate is satisfied, the process MUST start deployments to both the existing GitHub Pages target represented by `yarn deploy`/`gh-pages` and the documented primary Netlify host.
- **FR-004**: A successful deployment to one destination MUST NOT be reported as completion of both. The final status MUST expose success, failure, blocked, or uncertain state separately for GitHub Pages and Netlify.
- **FR-005**: Before either production target is changed, the process MUST establish that the React 19 host and every active Module Federation remote support the same React and React DOM singleton major.
- **FR-006**: The compatibility gate MUST fail closed if any active remote is incompatible, unverified, unavailable for verification, or has stale or conflicting evidence. The gate MUST apply equally to both production targets.
- **FR-007**: The gate MUST cover the existing manual `yarn deploy` production path as well as release-triggered deployments. No option, credential, tag format, or alternate invocation may waive or bypass it.
- **FR-008**: With the currently documented status that Moon and Earth advertise React 18.3.1, the React 19 host MUST NOT be deployed to GitHub Pages or Netlify.
- **FR-009**: The release deployment process MUST retain clear, actionable status for invalid tags, failed tagged-revision checks, a closed compatibility gate, target unavailability, missing or rejected credentials, and partial or uncertain deployment outcomes.
- **FR-010**: Deployment failures MUST NOT cause the release tag to be recreated, moved, or force-pushed. A retry MUST be associated with the original tag and exact revision.
- **FR-011**: Required destination credentials MUST be stored and supplied through the repository's approved secret-management facility, MUST be limited to the required deployment actions, and MUST never be printed in logs or surfaced in user-facing failure details.
- **FR-012**: Before enabling Netlify deployment, maintainers MUST provision and verify the actual Netlify site/account association, deployment authorization, and any required site identifier or settings. The process MUST NOT assume that these external settings or credentials already exist.
- **FR-013**: Before enabling GitHub Pages deployment, maintainers MUST verify that the repository's deployment identity has the minimum required permission to update the existing Pages target.
- **FR-014**: Deployment status MUST distinguish a gate-blocked attempt from a target configuration or service failure and from a successful publication.
- **FR-015**: The release deployment process MUST NOT publish a package, change remote application URLs, or alter the remote applications' deployments.
- **FR-016**: Each production target MUST require its verified, protected deployment configuration before publishing; missing configuration MUST block that target, and target configuration MUST NOT override a closed React compatibility gate.

### Key Entities

- **Release tag**: The immutable release identifier pushed by `yarn release`; selects the source revision for validation and deployment.
- **Tagged revision**: The exact commit identified by the release tag; the source for both target deployments.
- **Active remote**: A Module Federation application currently configured as a host remote and therefore subject to the shared React singleton contract.
- **Compatibility evidence**: A current, affirmative result establishing that an active remote supports the React and React DOM singleton major required by the host.
- **Deployment target**: One of the two production destinations: GitHub Pages or Netlify.
- **Target deployment result**: The recorded per-target status for a release tag, including success, failure, blocked, or uncertain outcome.
- **Deployment credential**: A secret authorization value required by a destination; it is not part of the release tag, source revision, or public deployment logs.

### Scope

- Start production deployment attempts for both named destinations from a valid pushed release tag.
- Enforce and communicate the React 19 singleton compatibility gate before changing either target.
- Report and recover from independent target failures without obscuring partial results.
- Identify external authorization and site configuration that must be provisioned before a target can be enabled.

### Non-Goals

- Waiving, weakening, or bypassing the React singleton compatibility gate.
- Deploying the React 19 host while Moon, Earth, or any other active remote lacks confirmed React 19 singleton compatibility.
- Automatically upgrading or deploying remote applications.
- Assuming or creating Netlify account/site settings, credentials, domains, or deployment configuration.
- Changing the existing release versioning, changelog, tag creation, or draft GitHub Release behavior.
- Package publication, application feature changes, or a new staging/preview hosting program.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In 100% of eligible valid-tag scenarios where the compatibility gate and both target configurations are satisfied, both destinations start a deployment for the same tag and commit.
- **SC-002**: In 100% of tests where any active remote lacks current React 19 singleton compatibility evidence, neither production destination changes, including when an existing production deployment entry point is invoked directly.
- **SC-003**: In 100% of single-target failure tests, the result correctly identifies the other target's independent outcome and does not report full dual-target success.
- **SC-004**: In 100% of invalid-tag, tagged-validation-failure, or uncertain-gate scenarios, no production deployment is reported as successful.
- **SC-005**: In 100% of failure and retry tests, the same tag and revision remain identifiable, no new tag is required, and no secret value appears in logs or surfaced error details.
- **SC-006**: Before production activation, maintainers can verify the required GitHub Pages permission and Netlify site association, authorization, and settings without relying on undocumented external configuration.

## Assumptions

- `yarn release` continues to push an immutable version tag only after its existing release preconditions and confirmation succeed; the pushed tag is the deployment event, not an instruction to deploy before push completion.
- The existing tag validation workflow remains responsible for confirming the tag and validating its exact revision before a deployment is allowed to proceed.
- GitHub Pages is an existing deployment target, and `yarn deploy` currently publishes `dist/` through `gh-pages`; this specification does not assume that a hosted CI identity already has the required write permission.
- Netlify is the documented primary production host, but the existence and correct configuration of a deployable Netlify site, its account association, authorization, and identifiers have not been verified by this specification.
- At specification time, README documents TMX Mercury as React 19 compatible while TMX Moon and TMX Earth advertise React 18.3.1 and are incompatible with deploying the React 19 host.
- The set of active remotes can change; all active Module Federation remotes must be included in the compatibility decision, not just the three currently named in the README.
- A gate decision without affirmative, current evidence is not permission to deploy.
