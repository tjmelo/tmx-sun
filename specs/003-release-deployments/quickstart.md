# Quickstart: Validate Release-Triggered Deployments

This guide is for implementation and CI validation. It does not create a release,
push a tag, configure a provider, or deploy production. The current gate is closed
because Moon and Earth advertise React 18.3.1; do not use production credentials or
invoke a production deployment while that remains true.

## Prerequisites

- Node version from `.nvmrc` and Yarn matching the repository lockfile.
- Repository checkout with dependencies installed using the frozen lockfile.
- Automated tests that use `tests/fixtures/deployment/` attestations and mock/replace provider commands.
- For a later isolated workflow integration test only: a disposable repository or
  test workflow identity and non-production credentials. Do not copy production
  secrets into a pull-request or test workflow.

## Local static and unit validation

From the repository root:

```sh
yarn install --frozen-lockfile
yarn test:release
yarn lint
yarn build
```

`yarn test:release` includes release CLI, tag-workflow ordering, compatibility evidence,
artifact integrity, protected target configuration, and guarded local `yarn deploy` checks.
The local deploy test supplies empty endpoint variables and a fake `gh-pages` executable;
it proves the closed gate prevents process invocation without contacting deployment providers.

Expected outcomes:

- Release/tag regression tests continue to pass.
- Gate tests pass a complete set of fresh, matching fixture attestations and reject
  each missing, stale, incompatible, ambiguous, or unavailable fixture.
- A test of `yarn deploy` with the gate forced closed by test fixtures exits before
  `gh-pages` is spawned. The test substitutes/mocks the executable; it must not
  publish to a real remote.
- Workflow contract tests establish that target operations follow exact-tag checks
  and gate evaluation, and that no `workflow_run` or draft-release event can start
  deployment.
- Lint and build pass with the canonical remote registry consumed by Vite.

## Gate test matrix

Use deterministic responses for every active remote and verify:

1. All current active remotes provide valid evidence for React 19 and React DOM 19,
   singleton enabled, fresh timestamp, unexpired attestation, and live-entry digest
   match: the test verdict is open.
2. Moon or Earth reports React 18.3.1: the verdict is blocked and both destination
   provider mocks receive zero calls.
3. Add a new active remote to the registry without evidence: the verdict is
   blocked, demonstrating complete inventory coverage.
4. Remove or empty any active production URL; return an HTTP error, malformed JSON,
   stale/expired evidence, off-origin redirect, identity mismatch, singleton false,
   or entry digest mismatch: each case blocks both provider mocks.
5. Make the first target mock fail or return an ambiguous timeout: the second
   destination is still attempted, the first is reported failed/uncertain, and the
   combined run is not reported as full success.
6. Remove/reject only one target's test credential: report that target's failure
   without exposing the secret and preserve the other target's independent result.

## Workflow ordering check

In the workflow contract tests or a non-production disposable Actions run, verify:

- A malformed or unresolved `v*` tag fails validation and both targets are
  summarized blocked/not attempted.
- A valid test tag is resolved and checked out at its exact commit SHA.
- A lint/build failure prevents the gate and provider calls.
- The deploy job requires the validated commit/artifact from the same run; it does
  not use the default branch.
- The artifact manifest binds every `dist/` file digest, exact tag, full commit SHA,
  workflow run ID, and remote-configuration digest; changing any file or identity
  fails verification before the compatibility gate.
- The compatibility gate is evaluated before either destination operation.
- Draft Release creation is a separate post-validation outcome and is not
  deployment approval or a deployment prerequisite.
- Rerunning uses the same tag and SHA and does not create or move a tag.

Do not push a test tag to the production repository to validate workflow ordering.

## External pre-activation checklist

Production activation is a separate maintainer action and must not proceed until
all checks are positively verified:

- Each active remote publishes the attestation contract bound to its live
  federation entry. Moon and Earth have actually upgraded and pass the React 19
  singleton checks; README statements alone are insufficient.
- All production `VITE_REMOTE_*_PATH` values are configured and are identical for
  the build and gate.
- The GitHub Actions identity can update the existing `gh-pages` target with the
  minimum required permission, and GitHub Pages serves the expected branch.
- The primary Netlify account/site association, site identifier, authorization,
  and production settings are verified; the approved secret/variable is present
  only in a protected deployment context.
- Both target results and the final run summary have been exercised with safe test
  doubles before any real production attempt.

If any item is absent or uncertain, retain the closed gate and do not run
`yarn release` or a production deploy as a test.

The workflow uses the exact pinned `netlify-cli` dependency and passes its site ID
and authorization only through `NETLIFY_SITE_ID` and `NETLIFY_AUTH_TOKEN` environment
variables. The protected `production` environment must also supply
`PRODUCTION_DEPLOYMENT_ENABLED=true` and explicit GitHub Pages activation
configuration. Repository code does not provision these external settings.
