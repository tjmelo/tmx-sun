# Contract: Tag-Triggered Draft Release Workflow

## Trigger

- Event: `push`
- Ref class: tags
- Candidate pattern: names beginning with `v`
- One workflow run per matching tag push event
- The interactive local command is expected to push an annotated `vMAJOR.MINOR.PATCH`
  tag only after its release commit has been pushed. The workflow also rejects
  malformed manually pushed `v*` refs visibly.
- A successful tag push is only an input event; it is not evidence that validation
  passed or that production deployment is approved.

## Permissions

- Top-level or job-level: `permissions.contents: write`
- No packages, actions, deployments, issues, pull requests, or id-token permission
  is required.

## Inputs

- `GITHUB_REF_NAME`: exact pushed tag name.
- Repository Git object database: tag and commit resolution.
- Repository files at the resolved commit: `.nvmrc`, `yarn.lock`, lint/build scripts.

## Outputs

On success:
- Exactly one GitHub Release associated with the exact tag.
- `draft == true`
- The draft is created only after the workflow validates the resolved tag commit with
  `yarn test:release`, `yarn lint`, and `yarn build`.
- `generate_release_notes == true`
- `prerelease == true` only when the tag has SemVer prerelease identifiers
- Body contains generated notes and the explicit deployment-gate notice.
- The tag is resolved to the commit SHA used for checkout and lint/build validation.

On failure:
- A visible failing step and/or run error.
- No Release mutation for syntax, resolution, lint, or build failures.
- No existing Release modification for conflicts.

## Tag acceptance

Accepted:
- `v0.0.0`
- `vMAJOR.MINOR.PATCH`
- Optional prerelease: `-alpha`, `-alpha.1`
- Optional build metadata: `+build.1`
- Prerelease plus build metadata

Rejected:
- Missing leading `v`
- Missing core component
- Leading zero in numeric core/prerelease component
- Invalid separators or identifier characters
- Tag that cannot resolve to a commit

## Mutation sequence

1. Validate syntax.
2. Resolve commit.
3. Explicitly check out commit SHA.
4. Install dependencies and run lint/build.
5. Preflight exact tag in Releases.
6. Create draft once.
7. Verify the draft's tag/draft/prerelease metadata and generated notes plus gate
   notice. Any post-create verification failure leaves the release a draft and never
   publishes or deploys it.

The create request must set:
- `tag_name`
- `name`
- `draft: true`
- `generate_release_notes: true`
- `prerelease` from SemVer syntax
- explicit gate notice in `body`

## Existing Release conflict

Before creation, a Release lookup for the exact tag must return 404 for no
existing Release. Any 200 response is a conflict; report it and stop without
editing or deleting anything.

If creation produces a 422 or 409, re-read by tag:
- Existing Release: report conflict and stop.
- No existing Release: report creation failure, stop, and do not retry mutation.

## Retry contract

- Retry boundedly only for clearly transient HTTP/API/transport failures.
- Use a small fixed number of attempts and backoff.
- Never retry after a successful create response.
- Never retry a known conflict or a known validation error.
- Never update an existing Release.

## Explicit exclusions

- No published Release.
- No npm or other package publication.
- No `yarn deploy`.
- No production hosting API call.
- No remote URL or environment configuration mutation.
- No release used as deployment authorization.

## Producer/consumer agreement

The local command contract in [`release-command.md`](release-command.md) prepares
`package.json` and `CHANGELOG.md`, creates an annotated tag pointing at the release
commit, and pushes the commit before the tag without force. This workflow consumes the
resulting pushed tag, validates the exact tagged commit, and creates a draft only.
Neither side assumes the other succeeded: a push does not guarantee a successful
workflow, and a draft does not satisfy the React singleton deployment gate.
