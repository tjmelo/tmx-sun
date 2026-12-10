# Implementation Plan: Local Docker Support

**Branch**: `004-dockerization` | **Date**: 2026-12-09 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/004-dockerization/spec.md`

## Summary

Add a local-only Docker build for TMX Sun that creates the existing Vite
production bundle and serves `dist/` through a static web server with SPA
history fallback. A single Compose service will map host port `3000` to the
container's static-server port.

Remote federation URLs remain build-time Vite values. The Dockerfile will
declare the three `VITE_REMOTE_*` build arguments and apply each override only
when its value is explicitly supplied. An omitted argument will remain unset
inside the build shell so Vite continues to load the repository's existing
`.env.production` defaults. Docker and Compose will not invoke release or
deployment scripts and will not evaluate or change the React compatibility
gate.

## Technical Context

**Language/Version**: Node.js 24 from `.nvmrc`; TypeScript 6; Vite 8

**Primary Dependencies**: Yarn 1 lockfile via Corepack, existing Vite federation
configuration, nginx Alpine for static delivery

**Storage**: N/A; only repository files and the generated `dist/` build are used

**Testing**: Docker/Compose smoke checks, HTTP route and asset checks, existing
release tests, lint, and production build

**Target Platform**: Local Docker Desktop/Engine with Compose; Linux container

**Project Type**: Vite React Module Federation static SPA

**Performance Goals**: Small production runtime image; no development server or
source watch process in the container

**Constraints**:
- Preserve `yarn build` and the existing `dist/` output contract.
- Preserve remote aliases and the React/React DOM singleton configuration in
  `vite.config.ts` and `config/active-remotes.json`.
- Preserve existing `.env.production` values when Docker build arguments are
  omitted.
- Serve `/`, `/tmx-mercury`, `/tmx-moon`, `/tmx-earth`, and `/tmx-venus`
  directly by returning the SPA entry page. Static assets must still be served
  normally; unknown paths may retain existing client-side behavior.
- Use `3000:80` in Compose unless the static-server port is deliberately
  changed and documented consistently.
- Do not add Docker or Compose operations to `yarn release`, `yarn deploy`,
  GitHub Pages/Netlify workflows, or any production deployment script.
- Do not weaken the fail-closed gate: container availability does not establish
  remote compatibility and does not produce a production deployment decision.

## Constitution Check

The repository constitution is still the unratified placeholder template.
`AGENTS.md` supplies the operative project gates:

1. React 19 and React DOM must remain shared as strict React 19 singletons.
2. Production deployment requires every active remote to support that contract.
3. Existing quality gates are `yarn test:release`, `yarn lint`, and `yarn build`.

**Pre-research gate: PASS.** This is local container packaging only. It does not
change dependencies, routes, the federation registry, release scripts, or the
compatibility gate.

**Post-design gate: PASS.** The plan uses only a build-time configuration and a
static server; it creates no production deployment route and preserves the
existing release/deploy entry points unchanged.

## Project Structure

### Documentation (this feature)

```text
specs/004-dockerization/
├── spec.md
└── plan.md
```

No `research.md`, `data-model.md`, `contracts/`, or `tasks.md` will be created
by this plan command. This plan records the repository decisions directly.

### Source and configuration changes

```text
Dockerfile              # Multi-stage Vite build plus static runtime image
compose.yml             # Local service; build args and host port 3000
.dockerignore           # Exclude source artifacts and local-only files
nginx.conf              # Static assets plus SPA fallback
README.md               # Local Docker build/run and build-argument usage
```

Existing files that should not be modified or invoked for this feature:

```text
vite.config.ts                 # Vite already reads build-time remote variables
.env.production                # Existing fallback remote configuration
scripts/release.mjs            # Release/tag behavior remains unchanged
scripts/deploy.mjs             # Production deploy gate remains unchanged
.github/workflows/tag-release.yml
.github/workflows/ci.yml
package.json                   # Release and deploy scripts remain authoritative
```

## Phase 0: Outline & Research

### Existing implementation findings

- Vite's production build reads `.env.production` through
  `dotenv.config({ path: '.env.production' })`.
- The federation remote map is derived from
  `config/active-remotes.json`; the three active entries use the
  `VITE_REMOTE_*` environment names in the specification.
- `yarn build` produces `dist/` by running `tsc -b` followed by Vite.
- `yarn serve` demonstrates static-SPA fallback locally but is only a Node
  process; the container will use a dedicated nginx runtime instead.
- The neighboring TMX repositories contain Docker/Compose examples, but they
  run development or application servers. TMX Sun must adapt the pattern to its
  Vite static output rather than copy a remote's runtime server command.

### Decisions

1. **Use a multi-stage Docker build.** Stage 1 uses Node 24 Alpine, enables
   Corepack, installs the frozen Yarn lockfile, copies source, and runs
   `yarn build`. Stage 2 uses nginx Alpine and copies only `dist/`.

2. **Declare three build arguments in the Dockerfile.** Add
   `VITE_REMOTE_TMX_MERCURY_PATH`,
   `VITE_REMOTE_TMX_MOON_PATH`, and
   `VITE_REMOTE_TMX_EARTH_PATH`. Export each argument into the build process
   only when it is non-empty, and unset it otherwise:

   ```sh
   if [ -n "$VITE_REMOTE_TMX_MERCURY_PATH" ]; then
     export VITE_REMOTE_TMX_MERCURY_PATH
   else
     unset VITE_REMOTE_TMX_MERCURY_PATH
   fi
   yarn build
   ```

   Apply the same conditional export to the other two arguments. Empty
   arguments must not become environment overrides, so `.env.production`
   supplies the existing remote URLs when overrides are omitted. Apply the
   same conditional export/unset to the other two arguments. Do not add a
   runtime environment/entrypoint because federation URLs are compiled into
   `dist/`.

3. **Keep Compose build-argument driven.** Compose will define the optional
   service build arguments, mapping an unset variable to an empty argument.
   The Dockerfile's conditional exports ensure empty values fall through to
   `.env.production`. Values supplied through the shell or a Compose `.env`
   file override those defaults.

   Example override form for documentation:

   ```sh
   docker compose build \
     --build-arg VITE_REMOTE_TMX_MERCURY_PATH='TmxMercury@https://...' \
     --build-arg VITE_REMOTE_TMX_MOON_PATH='TmxMoon@https://...' \
     --build-arg VITE_REMOTE_TMX_EARTH_PATH='TmxEarth@https://...'
   ```

   Compose can expose these values as service build args using shell/`.env`
   variables, but must never replace the app's existing `.env.production`
   fallback.

4. **Configure nginx as a static SPA server.** Copy a repository nginx
   configuration that first serves real files and then returns `/index.html`
   for application routes or unknown paths. This preserves direct navigation
   and existing unknown-route behavior: the host entry loads, without any
   application-route-specific server redirects. Set long cache headers for
   hashed assets only if accurate; HTML and `index.html` must remain
   non-cached or normally cached.

5. **Limit `.dockerignore` to build hygiene.** Exclude `node_modules`, `dist`,
   `.git`, Docker metadata, editor files, logs, development/local environment
   files, and test coverage. Ensure `.env.production` is included because it
   supplies omitted build defaults. Do not copy host credentials or unrelated
   secrets.

6. **Preserve release/deploy boundaries.** The Dockerfile, Compose file,
   nginx configuration, and README are local infrastructure only. The container
   start path does not call `release.mjs`, `deploy.mjs`, gh-pages, Netlify CLI,
   or the tag workflow. Existing `yarn release`, `yarn deploy`, and release
   workflow behavior remains in place.

## Phase 1: Design & Contracts

### Data model

No persistent application data model is introduced. The relevant build inputs
are the three optional strings and the existing remote registry. Each final
Docker image contains only the static output generated for that build.

### Interface contracts

No external API or application contract is added. Docker/Compose provide a local
operational interface:

- **Compose service**: build TMX Sun and expose host port `3000`.
- **Container HTTP**: serve static assets and return `index.html` for SPA
  fallback requests.
- **Build arguments**: optional remote-entry strings for the three active
  federation remotes.

### Validation strategy

The implementation should validate:

1. **Default build**: build without overrides and prove the generated bundle
   retains the remote URLs from `.env.production`.
2. **Override build**: build with explicit distinct URL values and prove the
   generated federation runtime uses those values.
3. **Direct routes**: use HTTP requests for `/`, `/tmx-mercury`,
   `/tmx-moon`, `/tmx-earth`, and `/tmx-venus`; each must return the SPA entry
   page.
4. **Static assets**: request an emitted asset from `dist/` and confirm nginx
   serves it normally rather than returning `index.html`.
5. **Unknown path**: confirm the SPA entry page loads and leaves the existing
   unknown-route behavior in application code.
6. **Port mapping**: `docker compose up --build` and access
   `http://localhost:3000`.
7. **No production route**: verify Docker/Compose commands do not read or invoke
   deployment credentials and do not invoke release/deploy scripts or workflows.

### Necessary files

- `Dockerfile`: build stage and static runtime stage.
- `compose.yml`: local service, build args, host-to-container port mapping.
- `.dockerignore`: reduce build context and prevent generated/local files from
  entering the image build.
- `nginx.conf`: static file and SPA fallback behavior.
- `README.md`: Docker prerequisites, build/run commands, override syntax,
  rebuild requirement, and explicit statement that this is local-only.

No changes are planned to `spec.md`, `tasks.md`, release/deployment scripts,
Vite remote configuration, remote applications, or the React compatibility gate.

### Validation commands

```sh
# Existing repository quality gates
yarn test:release
yarn lint
yarn build

# Build and run local container
docker compose build
docker compose up -d

# Smoke-test SPA and static behavior
curl -fsS http://localhost:3000/
curl -fsS http://localhost:3000/tmx-mercury
curl -fsS http://localhost:3000/tmx-moon
curl -fsS http://localhost:3000/tmx-earth
curl -fsS http://localhost:3000/tmx-venus

# Stop and clean up
docker compose down

# Explicit build-time overrides
docker compose build \
  --build-arg VITE_REMOTE_TMX_MERCURY_PATH='TmxMercury@https://example.invalid/mercury/remoteEntry.js' \
  --build-arg VITE_REMOTE_TMX_MOON_PATH='TmxMoon@https://example.invalid/moon/remoteEntry.js' \
  --build-arg VITE_REMOTE_TMX_EARTH_PATH='TmxEarth@https://example.invalid/earth/remoteEntry.js'
docker compose up -d --force-recreate
```

For the override check, inspect the emitted federation runtime in `dist/` or
run a test build before starting the container; the values must be present and
no runtime replacement mechanism may be introduced.

## Structure Decision

Keep Docker support as repository-local infrastructure beside the existing Vite
project. Use two container stages and one Compose service rather than running
Vite or `serve` in production. Do not introduce a deployment target or add a
Docker invocation to the release workflow.

## Complexity Tracking

No constitution violations require justification.
