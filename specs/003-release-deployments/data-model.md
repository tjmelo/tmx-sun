# Data Model: Release-Triggered Dual Deployment

This feature adds repository automation and deployment evidence; it does not add
application persistence or modify remote applications.

## Active remote registry

The canonical inventory used by the build and compatibility gate.

| Field | Meaning | Validation |
|---|---|---|
| `alias` | Module Federation remote key, such as `TmxMoon` | Unique, nonempty, matches host federation imports |
| `applicationId` | Stable identity expected in the remote attestation | Unique and matches attestation identity |
| `active` | Whether the host currently mounts this remote | Must agree with host route/import usage; an active entry cannot be omitted from gate evaluation |
| `productionUrlSource` | Name of the build-time configuration input supplying the deployed remote endpoint | Must resolve to a nonempty HTTPS production endpoint for every active entry |
| `entryPath` | Relative path to the live federation entry used for digest binding | Must remain on the configured origin |
| `attestationPath` | Relative path for the machine-readable compatibility evidence | Must remain on the configured origin |
| `route` | Host route(s) that load the alias | Registry/route/import parity is tested |
| `documentedReactVersion` | Current documented React version of the deployed remote | React major below 19 is an explicit blocking veto; major 19 is not proof without live attestation |

Registry state is source configuration, not compatibility approval. Marking an entry
inactive cannot suppress a route that still imports or mounts that remote.

## Compatibility attestation

Each active remote serves an attestation alongside its currently deployed federation
artifact. The exact wire format is defined during implementation and versioned; its
required semantic fields are:

| Field | Meaning | Validation |
|---|---|---|
| `schemaVersion` | Attestation schema identifier | Supported version only |
| `applicationId` | Identity of the remote producing evidence | Exact match to registry |
| `deploymentRevision` | Immutable source revision used for the deployed remote | Nonempty immutable identifier |
| `issuedAt` | UTC timestamp when this deployment evidence was issued | Not in the future; no more than 24 hours old at gate evaluation |
| `expiresAt` | UTC expiration of this evidence | Must be in the future |
| `remoteEntrySha256` | Digest of the currently served federation entry | Must match bytes fetched from the configured live entry URL |
| `shared.react.version` | React version supported by the remote | Major must be `19` |
| `shared.react.singleton` | Whether remote consumes the shared singleton | Must be `true` |
| `shared.reactDom.version` | React DOM version supported by the remote | Major must be `19` |
| `shared.reactDom.singleton` | Whether remote consumes the shared singleton | Must be `true` |

The gate fetches the evidence with cache bypass and fetches the federation entry
from the same configured origin. It rejects HTTP failure, unsupported media/schema,
identity mismatch, malformed fields, stale or expired timestamps, unexpected
redirect origins, digest mismatch, or any React/React DOM incompatibility. Network
failure or inability to parse the response is an unsatisfied gate, never permission.

## Release tag and tagged revision

| Field | Meaning |
|---|---|
| `tagName` | Exact pushed `v*` tag name that triggered the workflow |
| `commitSha` | Full commit SHA resolved from that tag |
| `validationState` | `pending`, `passed`, or `failed` |

Allowed progression:

```text
tag_pushed -> tag_validated -> exact_revision_checked -> quality_checks_passed
                                                  \-> failed (terminal for this run)
```

Tag syntax, resolution, commit checkout identity, release tests, lint, and build must
all pass before deployment orchestration starts. Each later step continues to use
the same `tagName` and `commitSha`; a rerun must re-resolve and verify the same
association or stop.

## Gate verdict

| Field | Meaning |
|---|---|
| `checkedAt` | Time the gate evaluated remote evidence |
| `hostReactMajor` / `hostReactDomMajor` | Majors read from the exact tagged revision |
| `remoteResults` | One result for every active registry entry |
| `verdict` | `open` only if all entries pass; otherwise `blocked` |
| `reason` | Non-secret actionable failure category and affected remote(s) |

Allowed verdict transitions:

```text
not_checked -> open | blocked
```

There is no override or transition from `blocked` to `open` without a new successful
evidence evaluation. Host majors must both be 19. `open` requires at least one
validated result for every active remote and no omitted, duplicate, or unknown
remote. Any missing, stale, contradictory, incompatible, or unavailable result
makes the entire verdict `blocked`.

## Target deployment result

There is one record for each target: `github-pages` and `netlify`.

| Field | Meaning |
|---|---|
| `target` | Destination identity |
| `tagName` / `commitSha` | Exact release identity being attempted |
| `state` | `blocked`, `pending`, `succeeded`, `failed`, or `uncertain` |
| `detail` | Safe, non-secret category and provider result reference if available |

State rules:

- If gate verdict is not `open`, each target is `blocked`; no provider mutation is
  invoked.
- If target configuration is absent/rejected, that target is `failed`; the other
  target retains its own independent result.
- A confirmed successful publish is `succeeded`.
- A provider timeout or ambiguous acknowledgement is `uncertain`, not success.
- A complete dual deployment exists only when both target states are `succeeded`
  for the same tag and commit.
- Retrying keeps the original tag and commit; it does not create or move a tag.

## Combined flow

```text
tag push
  -> exact-tag validation/build
  -> gate evaluation across all active remotes
      -> blocked: GitHub Pages=blocked, Netlify=blocked
      -> open: attempt both destinations independently
  -> report tag, commit, gate verdict, and both target states
```
