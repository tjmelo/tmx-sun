# Contract: React Singleton Deployment Gate

## Purpose and invariant

The React 19 host may change neither production target unless every active
Module Federation remote in the exact production build configuration has fresh,
affirmative evidence that it supports React and React DOM 19 as shared singletons.
The same fail-closed verifier governs tag-triggered deployments and the existing
`yarn deploy` GitHub Pages path. A deployment credential, tag, human approval, or
command-line option is not compatibility evidence and cannot waive the gate.

At planning time, the gate is closed: Moon and Earth advertise React 18.3.1; their
status must not be changed by assumption or by this host-only feature. A live
attestation that contradicts this checked-in incompatible status is not enough to
open the gate.

## Active remote inventory

- One checked-in registry is the source for Vite's production federation remote
  definitions and the compatibility verifier.
- The registry includes every active remote alias, its identity, production URL
  input, entry/attestation paths, and host route association.
- `documentedReactVersion` records the repository's current published compatibility
  status as a **one-way veto**: a value below React 19 blocks deployment. It never
  opens the gate; after a remote upgrade the entry must be updated and that remote
  must still pass the live attestation and digest checks.
- Automated checks compare the registry to host routes/imports and federation
  aliases. An active route without a registry entry, inactive registry entry still
  mounted by the host, duplicate alias, or URL not resolvable from the tagged
  production configuration fails closed.
- The gate iterates every active registry entry. It must not special-case the
  current three remotes or silently skip a remote because its URL/evidence is
  missing.

## Remote evidence protocol

For each active remote, the verifier uses its exact configured production origin:

1. Require a nonempty HTTPS URL. Resolve the configured live federation entry and
   the compatibility-attestation path from that origin.
2. Fetch both resources without trusting intermediary cache state. If a redirect
   occurs, its final origin must equal the configured origin.
3. Parse a supported schema version and require:
   - attestation `applicationId` exactly matches the registry entry;
   - a nonempty immutable `deploymentRevision`;
   - a valid UTC `issuedAt` no more than 24 hours before the gate evaluation and
     not in the future;
   - a valid `expiresAt` later than the evaluation time;
   - a SHA-256 digest that equals the bytes of the just-fetched live federation
     entry;
   - React version major 19 and `singleton: true`;
   - React DOM version major 19 and `singleton: true`.
4. Reject missing/extra ambiguity in required fields, unsupported schema, invalid
   timestamps, stale/expired evidence, identity or digest mismatch, non-success
   response, network error, parse failure, or any React/React DOM mismatch.

The implementation must publish a versioned schema and its field semantics for
remote owners before enabling the gate. This feature does not alter remote code;
until each deployed active remote serves valid evidence, the host remains blocked.
The JSON Schema is published at
[`react-singleton-attestation.schema.json`](react-singleton-attestation.schema.json).
Schema version 1 requires `applicationId`, immutable `deploymentRevision`, UTC
`issuedAt` and `expiresAt`, a lowercase SHA-256 `remoteEntrySha256`, and explicit
React/React DOM `version` plus `singleton: true` values.

## Verdict

- **Open** only when host React and React DOM are both major 19, the active inventory
  is internally consistent, and every active remote has passed every check above.
- **Blocked** for all other cases, including evidence unavailable or an empty
  remote inventory when host routes still exist.
- The result identifies the affected remote(s) and safe failure category, but does
  not include credentials or secret values.
- A gate error is not equivalent to a permissive result. It blocks both target
  operations and is reported as a gate-evaluation failure.

## Entry points

### Tag workflow

Evaluate the gate from the tagged source and production build configuration
immediately before target operations. If blocked or evaluation fails, invoke
neither provider and report GitHub Pages and Netlify separately as blocked.

### Local `yarn deploy`

Replace the direct `gh-pages -d dist` script body with a repository wrapper that
builds the host, invokes the same verifier, and starts `gh-pages` only on an open
verdict. A failed gate exits nonzero before invoking `gh-pages`. No environment
variable, argument, or alternate documented `yarn` script bypasses the verifier.

## Test contract

Tests must prove a closed result for each of: React 18 in either shared dependency;
missing/unknown/new active remote; absent or empty production URL; fetch/HTTP/parse
failure; malformed, stale, future-issued, or expired evidence; wrong origin after
redirect; remote identity mismatch; entry digest mismatch; singleton flag absent or
false; and host/registry/route drift. Positive fixtures require every active remote
to pass. A local `yarn deploy` gate failure must be shown not to spawn `gh-pages`.
