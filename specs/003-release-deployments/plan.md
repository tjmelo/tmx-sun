# Implementation Plan: Release-Triggered Dual Deployment

**Branch**: `003-release-deployments` | **Date**: 2026-12-07 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/003-release-deployments/spec.md`

## Summary

Extend the existing pushed-tag validation flow so a valid `v*` tag is built and
validated at its resolved commit before any production action. Add one fail-closed
React singleton gate shared by the CI deployment flow and the documented local
`yarn deploy` entry point. The gate must enumerate every active federation remote
from the same registry used to configure the host, fetch fresh evidence for each
remote's currently served artifact, and require React and React DOM 19 singleton
compatibility. Until that is true for every remote, including Moon and Earth, both
targets remain blocked. When the gate is open, publish the exact validated build to
the existing `gh-pages` target and the provisioned primary Netlify site, recording
each result independently.

The tag validation, gate, and target attempts will be ordered explicitly in the
existing tag workflow; deployment will not be triggered through a draft-release
event or a separate `workflow_run` bridge. The deployment work does not depend on
creating a draft GitHub Release. This is a design-only change: it does not make a
release, deploy either target, provision external services, or modify `spec.md` or
`tasks.md`.

## Technical Context

**Language/Version**: Node.js ESM (local support `>=22.22.0`); GitHub Actions uses Node 24 from `.nvmrc`; YAML and Bash for workflow automation

**Primary Dependencies**: Yarn 1 scripts and lockfile; existing `gh-pages` package; GitHub Actions; pinned Netlify CLI; no account/site is assumed to exist beyond the current repository

**Storage**: Checked-in active-remote registry and gate/attestation schema; live remote deployment metadata; Git refs; GitHub Actions run summary/logs; GitHub repository/environment secrets and variables for target authorization/configuration

**Testing**: Extend `yarn test:release` for tag workflow, gate, and guarded `yarn deploy` contracts; run `yarn lint` and `yarn build`; use mocked remote-attestation responses and isolated target credentials for end-to-end checks

**Target Platform**: GitHub-hosted Ubuntu runner for tag validation and deployment; maintainer workstation for `yarn deploy`; GitHub Pages `gh-pages` branch and the verified primary Netlify site

**Project Type**: React/Vite Module Federation host with repository-local release/deployment scripts and GitHub Actions automation

**Performance Goals**: One bounded validation and deployment run per matching pushed tag; verify all active remotes once immediately before production changes; no performance target beyond completing within normal Actions job limits

**Constraints**:
- The tag workflow must resolve the pushed ref to a commit, check out that immutable SHA, and complete `yarn test:release`, `yarn lint`, and `yarn build` before a deployment action can run.
- Both destinations use the same validated tag, commit, and generated `dist/`; the workflow must not rebuild from the default branch or an unverified ref.
- The React 19 gate is an unconditional prerequisite for both targets and the existing `yarn deploy` path. Missing, stale, contradictory, incompatible, or unavailable evidence means blocked; there is no override.
- Moon and Earth currently advertise React 18.3.1. The first implementation state is therefore closed for production, regardless of available deployment credentials.
- Active remote enumeration must share a canonical registry with Vite's production remote configuration and be checked against the actual host routes/imports. An unlisted newly active remote must fail validation rather than be silently omitted.
- Compatibility evidence must be fetched uncached at gate time from each remote's configured production endpoint, identify the remote and deployed revision, attest React and React DOM 19 with singleton sharing, and bind to the live federation entry artifact. The evidence schema and verifier are a prerequisite for remote-side adoption; this feature must not change or deploy remote applications.
- The deployment gate must run immediately before either target is changed. Workflow jobs must preserve a visible blocked result for both targets if the gate is closed or cannot be evaluated.
- GitHub Pages and Netlify operations report separate success, failure, blocked, or uncertain outcomes. A failure at one target must not be presented as complete success for both.
- Required repository secrets, GitHub Pages permissions/settings, Netlify account/site association, site ID, and authorization are external prerequisites. Missing or unverified configuration fails closed; this plan cannot provision it.
- A retry reuses the original tag and resolved commit and never creates, moves, or force-pushes a tag.

**Scale/Scope**: One repository workflow per `v*` tag push; the current three federation remotes (Mercury, Moon, Earth), with future active remotes included by the canonical registry; two production destinations

## Constitution Check

The constitution file is still the unratified Spec Kit template. Per `AGENTS.md`, the
operative project invariant is that a React 19 host deploys only after every active
remote supports the React 19 singleton contract; the production host remains on the
last React 18 deployment until then. Existing repository quality gates are
`yarn test:release`, `yarn lint`, and `yarn build`.

**Pre-research gate: PASS.** This design preserves the hard singleton gate, does not
weaken the quality checks, and adds no application/runtime behavior outside the
specified release and deployment paths. The current incompatible state is an
intentional deployment blocker, not a plan violation.

**Post-design gate: PASS.** Both targets and local `yarn deploy` use the same
fail-closed evidence decision; tag validation and checkout precede deployment;
credentials are external and not logged; deployments remain independently
observable. No action in this plan bypasses the current Moon/Earth incompatibility.

## Project Structure

### Documentation (this feature)

```text
specs/003-release-deployments/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
└── contracts/
    ├── react-singleton-gate.md
    └── tag-deployment-workflow.md
```

### Source Code (repository root)

```text
.github/workflows/
└── tag-release.yml                 # Add explicit validation -> gate -> deployment ordering

config/
└── active-remotes.json             # Canonical active-remote and production endpoint registry

scripts/
├── release.mjs                     # Existing tag producer; no release-flow changes planned
├── check-remote-compatibility.mjs   # Shared fail-closed evidence verifier
└── deploy.mjs                      # Guarded local GitHub Pages entry point

tests/
├── tag-release-workflow.test.mjs   # Extend tag/deployment workflow contract coverage
└── deployment-gate.test.mjs        # Gate evidence, inventory, and local deploy enforcement
```

**Structure Decision**: Keep this as repository automation, not an application
feature. Introduce a single machine-readable registry consumed by the Vite config
and gate verifier; add deployment/gate tests beside the existing release tests.
Implementation must confirm the concrete endpoint representation before coding,
without duplicating a second manually maintained list of active remotes.

## Phase 0: Outline & Research

Research decisions are in [research.md](research.md). The existing `v*` tag workflow
already validates SemVer, resolves and checks out the exact commit, then installs
dependencies and runs release tests, lint, and build before preparing a draft. The
current `yarn deploy` script directly invokes `gh-pages -d dist` (with `predeploy`
building first). Vite declares Mercury, Moon, and Earth as federation remotes and
requires strict React/React DOM singletons. README and the React-upgrade task list
identify Mercury as React 19-compatible, but Moon and Earth as React 18.3.1 and
explicitly incomplete.

### Decisions

1. Keep the tag push as the only automatic release trigger and extend the same
   workflow with explicit jobs: `validate-tag` resolves/validates/builds the tag;
   `draft-release` and `deploy-release` both need successful validation. The draft
   and deploy paths are siblings; deploy does not wait on draft creation. Do not
   rely on a draft-release event, an implicit `workflow_run` association, or branch
   state to establish order.
2. `validate-tag` outputs the full commit SHA and uploads the built `dist/` artifact
   with a SHA-256 manifest binding its contents to that tag, SHA, and workflow run.
   `deploy-release` checks out that SHA, re-verifies the tag-to-SHA mapping,
   retrieves only that run's artifact, and validates the manifest before gate
   evaluation. If validation fails, an always-run report step records both targets
   as blocked/not attempted; no provider action runs.
3. Evaluate the shared compatibility gate immediately before both provider actions
   inside `deploy-release`. If closed or unevaluable, call neither provider and
   report both blocked. If open, attempt GitHub Pages and Netlify independently;
   continue to the second after a first-target failure and report both outcomes.
4. Keep draft-release creation as a post-validation sibling action, not deployment
   approval and not a prerequisite for hosting. A GitHub API failure creating a
   draft must not silently change the tag/gate rules or produce a false deploy
   success.
5. Define active remotes once in a checked-in registry consumed by Vite and the
   gate. Add parity tests against host route/import usage. For every registered
   active remote, require its production URL to be present in the tagged build
   configuration; an empty URL, missing registry row, unknown alias, or mismatch
   fails closed.
6. Treat live evidence—not a maintainer-authored boolean—as compatibility proof.
   At gate time, fetch each active remote's uncached, HTTPS compatibility attestation
   and live `remoteEntry` from the exact configured production endpoint. Require
   matching remote identity, deployed revision/artifact digest, schema, React and
   React DOM major 19, and explicit singleton support. The attestation must be
   issued within the preceding 24 hours and remain unexpired; fetch it uncached
   at deployment time. Reject stale/expired
   attestations, redirects outside the configured origin, non-success responses,
   ambiguous values, and digest/version disagreement. Any failure closes the one
   shared gate.
7. Invoke this gate in the tag deployment orchestration immediately before either
   destination operation and in a guarded Node wrapper used by `yarn deploy`.
   Replace the direct `gh-pages` package command with the wrapper so a normal direct
   `yarn deploy` cannot run `gh-pages` without passing the gate. There is no
   environment flag, credential, or override that bypasses it.
8. Preserve per-destination outcomes in the Actions summary. If blocked, explicitly
   report GitHub Pages and Netlify as blocked. If allowed, attempt both independently
   and report each as successful, failed, or uncertain; a timeout is not success.
   Ensure one target failure does not suppress the other target's attempt.
9. Invoke the pinned Netlify CLI as `netlify deploy --prod --dir dist`, passing
   `NETLIFY_AUTH_TOKEN` and `NETLIFY_SITE_ID` only as environment variables. Do not
   include the token in command arguments or logs.
10. Use GitHub's repository token only after confirming the repository permits
   workflow write access to the existing Pages branch; use least required
   `contents: write` for `gh-pages` branch publication. For Netlify, use a protected
   Actions secret for a deployment token and a non-secret site identifier/variable
   only after maintainers verify the actual account/site association and rights.
   Keep authorization values out of commands/logs and do not assume configuration.
11. Keep retry as a rerun/retry for the same tag and commit. Do not create another
   tag or allow a retry to use a different SHA.

The prior deployment research in `specs/002-github-tag-release/` explicitly excludes
host publication; this feature supplies that previously excluded path without
changing the release command's version/tag semantics or remote applications.

## Phase 1: Design & Contracts

### Data model

See [data-model.md](data-model.md) for the active-remote registry, compatibility
evidence, tag/revision identity, gate verdict, and per-target outcome/state rules.
The model distinguishes unavailable evidence from confirmed incompatibility, but
both are deployment-blocking.

### Interface contracts

- [React singleton gate](contracts/react-singleton-gate.md): active remote inventory,
  live evidence schema/checks, freshness, closed states, and shared local/CI behavior.
- [Tag deployment workflow](contracts/tag-deployment-workflow.md): pushed-tag
  trigger, exact commit and job ordering, permissions/configuration, per-target
  outcomes, retries, and external activation prerequisites.

### Validation strategy

- Test valid/malformed/unresolvable tags and prove that lint/build failure prevents
  the gate and both target actions.
- Assert from the workflow graph that `deploy-release` depends on `validate-tag`,
  both provider actions follow the gate, and deployment does not depend on
  `draft-release`. A validation failure still produces an always-run blocked
  summary and no provider calls.
- Use deterministic fixtures for every active remote: compatible evidence passes;
  React 18, missing/stale/contradictory evidence, unavailable endpoints, digest
  mismatches, missing URLs, and registry/route drift all block both destinations.
- Test that an added active remote cannot be omitted from the gate inventory.
- Test direct `yarn deploy` with a closed gate and assert no `gh-pages` child process
  or target mutation occurs; confirm there is no override switch.
- Test that release/deployment automation never publishes packages, changes Vite
  remote URLs, or invokes remote-application deployments.
- Verify that the uploaded artifact manifest matches the tag, full SHA, workflow
  run, and artifact contents; reject an artifact from another run or revision.
- With test doubles/isolated credentials only, simulate GitHub Pages success,
  Netlify success, one-target failure, missing/rejected credentials, and timeout;
  verify the summary reports each destination independently and redacts secrets.
- Verify retries use the original tag/SHA and do not move, recreate, or force-push
  the tag. Do not run a production release or deployment as a validation step.
- Complete repository checks with `yarn test:release`, `yarn lint`, and `yarn build`.

Runnable scenarios and prerequisites are in [quickstart.md](quickstart.md).

## External Activation Gate

The repository cannot provision or verify these account-level facts from source
changes alone. Keep production deployment disabled until maintainers confirm all
items in a controlled environment:

- Every active remote publishes the required live compatibility attestation bound
  to its deployed federation entry. Moon and Earth must actually migrate from
  React 18.3.1 and pass the same contract; a README edit or local build is not proof.
- The production remote URLs used by the build and gate are configured for every
  active registry entry.
- GitHub Actions can write the existing Pages branch using the selected least-
  privilege identity, and repository Pages settings serve that branch.
- The actual primary Netlify site is identified and linked to the intended account;
  deployment authorization and required settings/site ID are verified; the token
  is stored in the repository's approved secret facility and is not exposed to
  untrusted PR workflows.
- The protected production environment has an explicitly reviewed activation
  setting and verified Netlify site identifier. Missing activation state, token,
  or site identifier blocks the corresponding production operation; none can
  override a closed React compatibility gate.

If any prerequisite is unavailable or uncertain, report the corresponding gate or
target as blocked and do not deploy either destination.

## Complexity Tracking

No constitution violations. The registry plus shared verifier are necessary to
prevent drift between Vite's actual active remotes, the local deployment command,
and CI's production gate; separate per-target results are required by the spec.
