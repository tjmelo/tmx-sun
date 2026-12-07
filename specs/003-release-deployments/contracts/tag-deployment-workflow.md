# Contract: Tag-Triggered Dual Deployment

## Trigger and source identity

- Event: `push` for tags beginning with `v`, matching the existing tag workflow.
- Ordinary branch pushes and draft-release creation do not trigger deployment.
- Validate the accepted `v`-prefixed SemVer syntax, resolve the pushed ref to a
  commit, explicitly check out the full commit SHA, and verify checkout identity.
- Run `yarn install --frozen-lockfile`, `yarn test:release`, `yarn lint`, and
  `yarn build` at that SHA before deployment.
- Build output must be associated with the validated tag and full SHA. Prefer
  carrying the build artifact from validation into deployment; if the workflow
  rebuilds, it must do so from the same verified SHA and lockfile.
- Before target mutation, confirm the tag still resolves to the same SHA. Never
  deploy the runner default branch or resolve a replacement revision silently.
- Deployment is attached to the protected GitHub Actions `production` environment.
  The environment must provide `PRODUCTION_DEPLOYMENT_ENABLED=true`; Pages also
  requires `GITHUB_PAGES_DEPLOY_ENABLED=true`, and Netlify requires both
  `NETLIFY_AUTH_TOKEN` and `NETLIFY_SITE_ID`. These values are environment-scoped;
  missing configuration blocks/fails the corresponding target and cannot waive
  the compatibility gate.

## Required workflow ordering

Use explicit jobs in the existing tag workflow:

1. `validate-tag`: validate the tag, resolve/output `commitSha`, checkout/verify
   that SHA, install dependencies, run the three required checks, build `dist/`,
   and upload an artifact named with/associated to the tag and SHA.
2. `draft-release`: depends on successful `validate-tag` and retains existing
   draft-only behavior. Its success is not deployment approval and it is not a
   prerequisite for target deployment.
3. `deploy-release`: explicitly depends on `validate-tag`; check out the same SHA,
   verify tag-to-SHA identity, retrieve the artifact from that same workflow run,
   and verify artifact/tag/SHA association. If validation did not pass, do not
   execute deployment steps; the always-run report marks both targets blocked by
   validation.
4. Evaluate the shared compatibility gate immediately before target operations.
   The gate evaluator's blocked/error result invokes neither provider and reports
   each destination as blocked. Only an open verdict permits either target action.
5. Attempt GitHub Pages and Netlify independently after the open verdict. Capture
   each result, continue to the other target after an individual target failure,
   and produce an always-run summary with tag, SHA, gate result, and both outcomes.
   The job is unsuccessful if either target fails or is uncertain.

The workflow must not use a `workflow_run` bridge, default-branch checkout, draft
publication, or manual dispatch as a substitute for these dependencies. Tag
validation failure, gate failure, or gate closure must leave both destinations
unchanged and visible as blocked/not attempted in the run summary.

## Target operations

### GitHub Pages

- Preserve the existing `gh-pages` target and publish the validated `dist/` output.
- Use a repository-provided workflow identity with only the required write
  permission (expected to be `contents: write` for pushing the existing Pages
  branch). Confirm repository Actions permissions, branch protections, and Pages
  source configuration before activation.
- Do not assume that `GITHUB_TOKEN` has write access until verified. If an
  authorized credential is absent/rejected, report GitHub Pages failure without
  logging it.

### Netlify

- Deploy the same validated `dist/` artifact as the primary Netlify production
  site, not a separately rebuilt or default-branch tree.
- Before activation, maintainers must verify the actual Netlify account/site
  association, site identifier, deployment authorization, and production settings.
- Supply `NETLIFY_AUTH_TOKEN` through an approved protected Actions secret; supply
  `NETLIFY_SITE_ID` through an approved variable/secret only after verification.
  Do not assume either exists. Do not expose a credential in command-line output,
  logs, workflow summaries, or errors.
- Do not provision or mutate Netlify account/site settings from this workflow.

## Permissions and secret handling

- Set workflow default permissions to `contents: read`; grant `contents: write`
  only to jobs that create a draft Release or push Pages content.
- Do not expose deployment secrets to untrusted pull-request runs.
- Never print tokens, authorization headers, secret values, or credential-bearing
  command lines. Failure details identify target and category only.
- An unverified or missing external permission/configuration is a blocked
  prerequisite, not a reason to reduce the compatibility gate.

## Outcomes and retry

For each target, report one of `blocked`, `succeeded`, `failed`, or `uncertain`:

- Invalid tag, failed tagged checks, unavailable/closed compatibility gate: both
  targets are blocked; no target API or push is invoked.
- One target success and one target error: report partial success, with each
  destination's distinct state. Do not claim complete deployment.
- A timeout or ambiguous provider response is `uncertain`, never success. Require
  same-tag retry or target-state confirmation.
- Provider stdout/stderr is captured outside workflow logs; summaries contain only
  safe result categories. Never pass the Netlify token or site ID as CLI arguments.
- Missing/rejected target-specific credentials fail that target visibly and safely;
  they do not imply that the other target succeeded.
- Rerun/retry is tied to the same immutable tag and resolved SHA. Never create,
  move, delete, or force-push a release tag during recovery.

The final workflow summary identifies tag and full SHA, gate result and affected
remotes, then separate GitHub Pages and Netlify states. Do not claim a dual-host
release unless both targets have confirmed publication for that same tag/SHA.

## Exclusions

No package publication, remote application deployment, remote URL change, draft
publication, release-tag mutation, or production target action before validation
and an open compatibility gate.
