# Research: Release-Triggered Dual Deployment

## Repository findings

- `.github/workflows/tag-release.yml` runs for pushed `v*` tags. It validates the
  SemVer-shaped tag, resolves `<tag>^{commit}`, checks out that SHA, and runs
  `yarn test:release`, `yarn lint`, and `yarn build` before creating a draft GitHub
  Release. It currently has one job with `contents: write`; it does not deploy.
- `scripts/release.mjs` pushes the release commit to its upstream branch before
  pushing the annotated tag. It does not deploy, and the feature must not change its
  versioning or tag-mutation behavior.
- `package.json` has `predeploy: yarn build` and `deploy: gh-pages -d dist`. The
  current direct `deploy` script does not check remote compatibility.
- `vite.config.ts` names `TmxMercury`, `TmxMoon`, and `TmxEarth`, and configures both
  `react` and `react-dom` with `singleton: true` and `strictVersion: true`. Their
  production URLs come from build-time `VITE_REMOTE_*_PATH` environment variables.
- `README.md` documents `https://tmx-sun.netlify.app/` as the live demo and says
  Mercury advertises React 19 while Moon and Earth advertise React 18.3.1. The
  React-upgrade task list still leaves the remote upgrades and deployment
  compatibility confirmation unchecked.
- No Netlify site identifier, Netlify deployment credential, production remote
  environment configuration, or repository Pages permission was verified in this
  planning run. No secret values were read.
- `.specify/extensions.yml` is absent, so no plan hooks were registered. The
  constitution is still a placeholder; `AGENTS.md` carries the operative React
  singleton invariant.

## Decision: preserve the existing pushed-tag event and validate before deployment

**Decision**: Extend the existing tag workflow with an explicit validated-tag
prerequisite for deployment. Resolve the pushed tag to a commit and run the existing
release tests, lint, and build against that exact SHA before evaluating deployment.
The deployment path uses the same workflow event and must not infer ordering through
a draft-release event or loosely correlated `workflow_run`.

**Rationale**: The repository already has an established pushed-tag event, exact-SHA
validation, and tests for that contract. A single explicit workflow dependency graph
provides an auditable ordering guarantee and prevents branch/default-branch content
from becoming the deployed input.

**Alternatives considered**:
- Trigger deployment from draft-release creation: rejected because a draft is
  preparation metadata, not deployment approval, and depends on a GitHub Release API
  mutation unrelated to whether the tag is valid.
- Add a separate `workflow_run` workflow: rejected because it creates another
  ref/commit handoff to validate and makes the trigger correlation less direct than
  an explicit dependency in the tag workflow.
- Deploy on branch push or manually: rejected because the specification requires a
  successfully pushed release tag and same-tag retries.

## Decision: one canonical active-remote inventory with live evidence

**Decision**: Add a checked-in registry consumed by both Vite's production
configuration and the gate. Cross-check registry aliases against host route/import
usage. For each active remote, obtain the production URL from the same tagged-build
configuration and fetch an uncached compatibility attestation and the live
federation entry. Require the attestation to identify the remote and deployed
revision, bind to the current federation-entry digest, explicitly claim React and
React DOM major 19 plus singleton support, use a recognized schema, have been issued
within 24 hours, and remain unexpired. Require HTTPS and reject redirects outside
the configured origin. An empty URL, absent remote, fetch error, stale or malformed
attestation, digest mismatch, or any React mismatch fails the single gate.

**Rationale**: The host's production remotes are defined in Vite, not in release
metadata. A separate hard-coded compatibility list could omit a newly active route.
Live, uncached evidence bound to the served remote entry is current at the release
decision point; a prose status, checked-in `compatible: true`, or old build report
cannot establish which artifact is currently deployed.

**Alternatives considered**:
- Use README/task checkbox status as gate input: rejected because it is prose and
  not tied to the exact live artifact.
- Keep a second hand-maintained remote list only in the gate: rejected because
  entries can drift from Vite and silently omit an active remote.
- Infer singleton compatibility from a React version string or successful host
  build alone: rejected because it does not prove both shared dependencies or that
  the deployed remote advertises the singleton contract.
- Automatically change or redeploy remote applications: rejected by scope and
  non-goals. Remote owners must separately publish the evidence contract.

**Current outcome**: The gate is closed. Moon and Earth's documented React 18.3.1
status is incompatible with the host's React 19/React DOM 19 requirements. Missing
remote attestations also fail closed. No result or credential can override this
status.

## Decision: fail-closed gate shared by automation and local deployment

**Decision**: Make a shared verifier the only path to a positive deployment verdict.
Invoke it in the tag deployment orchestration immediately before target operations
and in a wrapper used by the documented `yarn deploy` command. Replace the direct
`gh-pages -d dist` script body with that wrapper. There is no override variable,
command-line option, or secret-based bypass. A gate failure must prevent any target
mutation and report both targets as blocked.

**Rationale**: Protecting only CI would leave the existing local production command
as a bypass. Protecting only `yarn deploy` would leave CI as a separate path. A
single verifier and explicit wrappers give both entry points the same fail-closed
policy.

**Alternatives considered**:
- Leave `yarn deploy` as direct `gh-pages`: rejected because the gate would be
  bypassable through the existing documented command.
- Use a GitHub environment approval as the compatibility gate: rejected because
  human approval does not establish evidence for every active remote or the
  deployed artifact.
- Add a `--force` / operator waiver: rejected by the feature's hard-gate
  requirement.

## Decision: retain separate target outcomes and do not couple deploy to draft creation

**Decision**: After exact-tag validation, run the gate and then attempt GitHub Pages
and Netlify independently under one deployment orchestration. Continue to the
second target after a first-target failure, capture each result, and fail the run
if either target fails or is uncertain. A blocked gate reports each destination as
blocked; it does not call either provider.

**Rationale**: The targets can fail independently, and a single aggregate success
would hide partial publication. A draft Release is not an authorization artifact
and is not necessary to publish a validated tag.

**Alternatives considered**:
- Treat the first target's success as overall success: rejected because it
  misrepresents the second target.
- Skip Netlify after a GitHub Pages failure (or vice versa): rejected because the
  targets are independent and the spec requires both attempts when the gate is open.
- Make draft-release creation a `needs` prerequisite: rejected because a draft API
  outage should not be confused with tag validation or compatibility.

## Decision: external target configuration is a launch prerequisite

**Decision**: Use only verified provider identities and credentials. GitHub Pages
must have an authorized Actions identity able to update the existing `gh-pages`
target, using the least required repository permission. Netlify requires a
maintainer-verified site/account association, site identifier, deployment
authorization, and required settings, with authorization supplied only through
GitHub's approved secret facility. Keep target credentials separate, out of logs,
and inaccessible to untrusted pull-request runs. Missing or rejected target
configuration is a per-target failure; do not infer a site or token.

**Rationale**: Code cannot create or verify an account-level Netlify association or
change repository permission policies. Explicit preflight makes those unknowns
visible and prevents a misleading impression that adding workflow YAML is enough
to enable production.

**Alternatives considered**:
- Assume `tmx-sun.netlify.app` is linked to a deployable Netlify site: rejected; the
  README proves the public URL but not ownership, site identifier, or token rights.
- Commit a token or site credential: rejected for security reasons.
- Request broad organization credentials or reuse an unverified personal token:
  rejected; least privilege and provider ownership must be verified by maintainers.

## Unresolved external prerequisites (not design ambiguities)

The deployment design is determined, but these facts cannot be provisioned by this
repository change and must be confirmed before activation:

1. Each active remote owner must publish the defined machine-readable attestation
   with live entry binding; Moon and Earth must first support React 19 singleton
   sharing.
2. The exact production `VITE_REMOTE_*_PATH` values must be made available to both
   tagged build and gate without diverging.
3. Repository Actions/Pages settings must permit the chosen identity to update the
   existing Pages target.
4. The intended Netlify site, account association, authorization, site identifier,
   and production settings must be confirmed and provisioned.

Until confirmed, the corresponding gate or deployment result remains blocked.
