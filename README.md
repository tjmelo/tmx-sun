![project](https://img.shields.io/badge/project-TMX%20Sun-blue)

![Size](https://img.shields.io/github/repo-size/tjmelo/tmx-sun) ![Version](https://img.shields.io/github/package-json/v/tjmelo/tmx-sun) ![Release](https://img.shields.io/github/v/release/tjmelo/tmx-sun) ![Last Commit](https://img.shields.io/github/last-commit/tjmelo/tmx-sun/main)
![CI](https://img.shields.io/github/actions/workflow/status/tjmelo/tmx-sun/ci.yml) ![CodeQL](https://img.shields.io/github/actions/workflow/status/tjmelo/tmx-sun/codeql.yml)

# TMX Sun

**TMX Sun is the host shell of the TMX micro-frontend family.** It does not own the business
features of the individual applications. It owns the frame around them: navigation, layout,
routing, and the Module Federation runtime that mounts separately deployed front-ends at runtime.

The family is named after the solar system. Sun is the host; Mercury, Earth, and Moon are
independently deployed Module Federation remotes; Venus is a standalone application embedded with
an `<iframe>`.

Live demo: [https://tmx-sun.netlify.app/](https://tmx-sun.netlify.app/)

> **Deployment note:** the host is prepared for React 19, but a React 19 host can only safely mount
> a remote that also supports the React 19 singleton contract. Mercury's deployed remote currently
> advertises React 19; Moon and Earth still advertise React 18.3.1. Treat production as the last
> deployed React 18 line until every remote is upgraded. While the remotes are mid-migration, some
> routes of the public demo may not load; use the React 19 host locally for the full compatibility
> picture. See [React 19 and the deployment gate](#react-19-and-the-deployment-gate).

## Table of contents

- [Overview](#overview)
- [Highlights](#highlights)
- [What the host actually does](#what-the-host-actually-does)
- [Architecture](#architecture)
- [How a remote is loaded](#how-a-remote-is-loaded)
- [Module Federation contract](#module-federation-contract)
- [Route map](#route-map)
- [React 19 and the deployment gate](#react-19-and-the-deployment-gate)
- [Interface preview](#interface-preview)
- [Tech stack](#tech-stack)
- [Project structure](#project-structure)
- [Getting started](#getting-started)
- [Environment variables](#environment-variables)
- [Scripts](#scripts)
- [Adding a new remote](#adding-a-new-remote)
- [Build, deployment, and hosting](#build-deployment-and-hosting)
- [Draft releases from tags](#draft-releases-from-tags)
- [Testing and quality](#testing-and-quality)
- [AI-assisted and spec-driven development](#ai-assisted-and-spec-driven-development)
- [Troubleshooting](#troubleshooting)
- [Technical notes and known gaps](#technical-notes-and-known-gaps)
- [Contributing](#contributing)
- [License](#license)

## Overview

A micro-frontend architecture splits a product into independently built and deployed
applications. That solves ownership and release-cadence problems, but it creates a new problem:
something still has to present those applications as one product.

TMX Sun is that "something". It is deliberately small:

- it renders the left-hand project menu
- it maps a URL to a remote application
- it loads that remote at runtime through Module Federation
- it provides the shared React runtime that the remotes reuse
- it supplies the page layout (Bootstrap grid) and shell components (MUI)

The host is **stateless from a business perspective**. It does not fetch states, counties, country
data, or shopping-list items. Each remote owns its own data, API calls, state, and internal routing.
The host only knows which remote belongs to which route.

## Highlights

- Runtime composition of independently deployed Module Federation applications
- One shared React and React DOM singleton across the host and compatible remotes
- URL-driven navigation with lazy loading and a Suspense loading state
- Mixed integration model: Module Federation remotes plus an isolated iframe application
- Responsive Bootstrap shell with MUI navigation, cards, and feedback states
- Build-time remote configuration through environment files
- CI with lint, type-check/build, CodeQL, and reviewdog ESLint review
- Spec-driven changes recorded under `specs/` with GitHub Copilot spec-kit agents

## What the host actually does

The host has four responsibilities:

1. **Composition** — present all applications under one URL and one visual shell.
2. **Navigation** — map menu entries and routes to mounts.
3. **Runtime delivery** — download `remoteEntry.js` files from independently deployed remotes and
   resolve their exposed modules.
4. **Dependency sharing** — provide one React and one React DOM instance to every remote, so hooks,
   context, and the renderer are not duplicated.

Everything else belongs to the remote applications.

## Architecture

```mermaid
flowchart LR
    U[Browser] --> H[TMX Sun host<br/>React 19 + Vite]

    H -->|"/"| Empty[Empty state]
    H -->|"/tmx-mercury"| Mercury[TmxMercury<br/>Module Federation]
    H -->|"/tmx-earth"| Earth[TmxEarth<br/>Module Federation]
    H -->|"/tmx-moon"| Moon[TmxMoon<br/>Module Federation]
    H -->|"/tmx-venus"| Venus[TMX Shoplist<br/>iframe]

    Mercury -.->|remoteEntry.js| MerCDN[(GitHub Pages)]
    Earth -.->|remoteEntry.js| EarCDN[(GitHub Pages)]
    Moon -.->|remoteEntry.js| MooCDN[(GitHub Pages)]
    Venus -.->|HTML page| Shop[Netlify]

    H -.->|shares the React singleton| Mercury
```

The shell is a two-column Bootstrap layout:

```text
src/main.tsx
└── section.container
    └── div.row
        ├── div.col-md-2   → <App />  → <HostMenu />
        └── div.col-md-10  → <Router /> → the active application
```

The menu is always mounted; only the right-hand column changes. This is why the host feels like a
portal even though each remote is a completely separate build.

## How a remote is loaded

The remote is not imported at build time. It is discovered and downloaded by the browser when the
route is visited. The sequence is:

```mermaid
sequenceDiagram
    participant U as User
    participant H as TMX Sun host
    participant R as Remote (e.g. Mercury)
    participant C as Remote CDN

    U->>H: Navigate to /tmx-mercury
    H->>H: React.lazy triggers import('TmxMercury/TmxMercury')
    H->>C: GET https://.../tmx-mercury/remoteEntry.js
    C-->>H: Container manifest + shared scope
    H->>H: Resolve shared react / react-dom (singleton)
    H->>C: Load the chunk for exposed module ./TmxMercury
    C-->>H: React component
    H-->>U: Render inside <Suspense fallback={<Loading />}>
```

The host code that starts this is small:

```tsx
// src/Router.tsx
const TmxMercury = React.lazy(() => import('TmxMercury/TmxMercury' as string));
const TmxMoon = React.lazy(() => import('TmxMoon/TmxMoon' as string));
const TmxEarth = React.lazy(() => import('TmxEarth/TmxEarth' as string));
```

`TmxMercury/TmxMercury` is a virtual module created by the federation plugin. It does not exist on
disk, which is why the import is cast `as string` — TypeScript has no declaration for it.

The route wraps the lazy component in `Suspense`:

```tsx
<Route path="/tmx-mercury" element={
  <Suspense fallback={<Loading />}>
    <TmxMercury />
  </Suspense>
} />
```

If the network is slow, the user sees the MUI loading card while the remote entry and its chunks are
downloaded. If the remote throws during render, there is currently no error boundary above it, so
the error surfaces to the page.

## Module Federation contract

The host configuration lives in [`vite.config.ts`](vite.config.ts):

```ts
federation({
  name: 'TmxHost ',
  remotes: {
    TmxMercury: process.env.VITE_REMOTE_TMX_MERCURY_PATH ?? '',
    TmxMoon: process.env.VITE_REMOTE_TMX_MOON_PATH ?? '',
    TmxEarth: process.env.VITE_REMOTE_TMX_EARTH_PATH ?? '',
  },
  shared: {
    react: {
      singleton: true,
      strictVersion: true,
      requiredVersion: deps.react,
    },
    'react-dom': {
      singleton: true,
      strictVersion: true,
      requiredVersion: deps['react-dom'],
    },
  },
})
```

Each remote must provide the following contract:

| Contract | Value |
|---|---|
| Remote entry | `remoteEntry.js` served from the remote's deployment |
| Container name | `TmxMercury`, `TmxEarth`, or `TmxMoon` |
| Exposed module | `./TmxMercury`, `./TmxEarth`, or `./TmxMoon` |
| Mount path in the host | `/tmx-mercury`, `/tmx-earth`, or `/tmx-moon` |
| Shared dependency | `react` and `react-dom` as singleton modules |
| React major | Must match the host's React major |
| CORS | The remote entry and its chunks must be fetchable cross-origin |

The remote URL syntax is `<containerName>@<remoteEntryUrl>`, for example:

```text
TmxMercury@https://tjmelo.github.io/tmx-mercury/remoteEntry.js
```

The host itself **does not expose any module**. There is no `exposes` key in the federation config.
The `remoteEntry-*.js` file that appears in `dist/` is the federation runtime artifact emitted by the
plugin; it is not a public host contract. Other applications cannot mount TMX Sun as a remote.

### Why the shared React singleton matters

React hooks, context, and the renderer are tied to the React instance that created them. If the host
and a remote each bundle their own React, a component rendered by the remote may use a different
hook dispatcher than the host renderer. Symptoms range from broken state to `Invalid hook call` and
`Objects are not valid as a React child`.

The host therefore declares React and React DOM as `singleton: true`. Every participating remote
must do the same and must be built for the same React major. A shared singleton is a runtime
contract, not just an optimization.

`strictVersion: true` makes a version mismatch visible instead of silently tolerating it. Under the
current React 19 host, mounting a React 18 remote logs messages such as:

```text
Unsatisfied version 19.3.1 from TmxHost of shared singleton module react
(required ^18.3.1)
```

The remote may still render for simple screens, but it is running against a React major it was not
built for. That combination is unsupported.

## Route map

| Menu | Route | Integration | Container | Exposed module | Remote entry variable |
|---|---|---|---|---|---|
| Mercury | `/tmx-mercury` | Module Federation | `TmxMercury` | `./TmxMercury` | `VITE_REMOTE_TMX_MERCURY_PATH` |
| Venus | `/tmx-venus` | `<iframe>` | — | — | — |
| Earth | `/tmx-earth` | Module Federation | `TmxEarth` | `./TmxEarth` | `VITE_REMOTE_TMX_EARTH_PATH` |
| Moon | `/tmx-moon` | Module Federation | `TmxMoon` | `./TmxMoon` | `VITE_REMOTE_TMX_MOON_PATH` |
| — | `/` | Local MUI empty state | — | — | — |

The menu order comes from the `MENUS` enum in [`src/types.ts`](src/types.ts):

```ts
export enum MENUS {
  MERCURY = 'Mercury',
  VENUS = 'Venus',
  EARTH = 'Earth',
  MOON = 'Moon',
}
```

`Object.keys(MENUS)` returns the keys (`MERCURY`, `VENUS`, `EARTH`, `MOON`), and each key is
lower-cased to build the route URL (`/tmx-mercury`, `/tmx-venus`, ...). The label displayed in the
menu is the enum value.

There is no catch-all route. An unknown URL simply renders nothing in the right-hand column.

## React 19 and the deployment gate

The host has been upgraded to a modern stack:

| Package | Version |
|---|---|
| React / React DOM | 19.3.1 |
| React Router | 8.5.x |
| MUI / MUI Icons | 9.6.x |
| Vite | 8.4.x |
| `@vitejs/plugin-react` | 6.3.x |
| `@module-federation/vite` | 1.25.x |
| TypeScript | 6.0.x |
| ESLint | 10.16.x |

The upgrade was specified and planned in
[`specs/001-react-19-dependency-upgrade`](specs/001-react-19-dependency-upgrade):

- [`spec.md`](specs/001-react-19-dependency-upgrade/spec.md) — user stories, scope, constraints,
  success measures
- [`plan.md`](specs/001-react-19-dependency-upgrade/plan.md) — dependency decisions, stages,
  rollback
- [`tasks.md`](specs/001-react-19-dependency-upgrade/tasks.md) — the implementation checklist

The important part is not the version table; it is the **cutover rule**:

> A host and every remote it mounts must share the same React major. Deploying a React 19 host while
> a remote still requires React 18 is a breaking runtime change.

Current compatibility, based on the deployed `remoteEntry.js` files (re-check before deploying):

| Application | Advertised React | Compatible with the React 19 host? |
|---|---|---|
| TMX Sun (host) | 19.3.1 | — |
| TMX Mercury | 19.3.1 | Yes |
| TMX Moon | 18.3.1 | No — upgrade required |
| TMX Earth | 18.3.1 | No — upgrade required |
| TMX Venus | n/a (iframe) | Isolated from React sharing |

Before switching production remote URLs and deploying the React 19 host:

1. Upgrade Mercury, Moon, and Earth to React 19 and the same singleton contract.
2. Publish the upgraded remotes to real URLs (staging URLs first is safer).
3. Point a preview host build at those URLs and smoke-test every route.
4. Verify that the console has no `Unsatisfied version` messages for React or React DOM.
5. Switch the production remote URLs and deploy the host as one coordinated cutover.
6. Keep the previous host build and remote URLs available as a rollback pair.

The public Netlify deployment should be treated as the last deployed build until this cutover is
complete. Running `yarn dev` with the current dependencies exercises the React 19 host against the
live remotes, which is useful for compatibility checks but is not a production-ready combination
while Moon and Earth still advertise React 18.

## Interface preview

The screenshots below use the same browser-window mask as the reference TMX micro-frontend
repositories.

The host on `/tmx-mercury`, with the project menu on the left and the independently deployed
Mercury application mounted on the right:

![TMX Sun hosting the Mercury remote](public/TMXSun.png)

The same shell on `/tmx-earth`:

![TMX Sun hosting the Earth remote](public/TMXSun2screen.png)

## Tech stack

| Layer | Choice | Why it is here |
|---|---|---|
| UI runtime | React 19 + TypeScript | Component model and type safety |
| Build | Vite 8 | Fast dev server and production bundling |
| Micro-frontends | `@module-federation/vite` 1.25 | Runtime remote loading and shared React |
| Routing | React Router 8 | URL-to-remote mapping |
| Layout | Bootstrap 5 grid + utilities | The two-column shell layout |
| Shell components | MUI 9 + Emotion | Menu buttons, cards, loading indicator |
| Styles | SCSS | Shell styles in `Menu.scss`, `Empty.scss`, `Loading.scss` |
| Icons | `@mui/icons-material` | Empty-state icon |
| Quality | ESLint 10 + typescript-eslint | Static checks |
| CI/CD | GitHub Actions, Netlify, `gh-pages` | Lint/build, security scan, publishing |
| Node | 22.22+ (24 recommended) | React Router 8 and Vite 8 requirement |

## Project structure

```text
.
├── .github/
│   ├── agents/           # GitHub Copilot spec-kit agents
│   ├── prompts/          # spec-kit prompt files
│   └── workflows/        # CI, CodeQL, and ESLint code review
├── .specify/             # spec-kit configuration and templates
├── public/
│   ├── _redirects        # Netlify SPA fallback: /* /index.html 200
│   ├── tmwd.png          # favicon / menu logo
│   └── TMXSun*.png       # README screenshots
├── specs/
│   └── 001-react-19-dependency-upgrade/
│       ├── spec.md
│       ├── plan.md
│       └── tasks.md
├── src/
│   ├── components/
│   │   ├── empty/        # "no project selected" card
│   │   ├── loading/      # Suspense fallback card
│   │   └── menu/         # left-hand navigation
│   ├── App.tsx           # renders the host menu
│   ├── Router.tsx        # route table + lazy remote imports
│   ├── main.tsx          # browser bootstrap + shell layout
│   ├── types.ts          # MENUS enum
│   └── vite-env.d.ts     # Vite and module declarations
├── index.html            # #host mount point
├── vite.config.ts        # Module Federation + build configuration
└── package.json
```

## Getting started

### Prerequisites

- Node.js **22.22+** (Node 24 recommended; required by React Router 8)
- Yarn 1.22+ (the repository uses Yarn; `corepack enable` is recommended)
- Network access to the remote `remoteEntry.js` URLs in your env file

### Local development

```sh
git clone https://github.com/tjmelo/tmx-sun.git
cd tmx-sun
corepack enable
yarn install
yarn dev
```

Open the URL printed by Vite (usually `http://localhost:5173`).

The remotes are loaded from the URLs in `.env.development`. They are real GitHub Pages deployments,
so the host needs internet access. To develop against a local remote, start that remote on its own
port and change the corresponding `VITE_REMOTE_*` value to
`ContainerName@http://localhost:<port>/remoteEntry.js`.

### Production preview

```sh
yarn build
yarn preview
```

To serve the built `dist/` directory as a static SPA (with history fallback):

```sh
yarn serve
```

### Local Docker

With Docker and the Compose plugin installed, build and run the production SPA locally:

```sh
docker compose up --build --detach
```

Open [http://localhost:3000](http://localhost:3000). Stop the container with:

```sh
docker compose down
```

The three `VITE_REMOTE_*_PATH` values are compiled into the image at build time. By default, the
Docker build uses the values in `.env.production`. To override them, export the desired values
before building:

```sh
export VITE_REMOTE_TMX_MERCURY_PATH='TmxMercury@https://example.com/mercury/remoteEntry.js'
export VITE_REMOTE_TMX_MOON_PATH='TmxMoon@https://example.com/moon/remoteEntry.js'
export VITE_REMOTE_TMX_EARTH_PATH='TmxEarth@https://example.com/earth/remoteEntry.js'
docker compose up --build --detach
```

Changing a remote URL requires rebuilding and recreating the container; runtime environment
changes do not alter the built federation configuration. This Docker setup is for local hosting
only. It does not deploy the host or bypass the React singleton compatibility gate for production.

## Environment variables

Vite loads the env file in [`vite.config.ts`](vite.config.ts) with:

```ts
dotenv.config({ path: `.env.${process.env.NODE_ENV}` })
```

That means `yarn dev` reads `.env.development` and `yarn build` reads `.env.production`.

| Variable | Purpose | Example |
|---|---|---|
| `VITE_REMOTE_TMX_MERCURY_PATH` | Mercury remote entry | `TmxMercury@https://tjmelo.github.io/tmx-mercury/remoteEntry.js` |
| `VITE_REMOTE_TMX_MOON_PATH` | Moon remote entry | `TmxMoon@https://tjmelo.github.io/tmx-moon/remoteEntry.js` |
| `VITE_REMOTE_TMX_EARTH_PATH` | Earth remote entry | `TmxEarth@https://tjmelo.github.io/tmx-earth/remoteEntry.js` |

These values are read by the **Vite config at build time**, not by the browser at runtime. The
resulting `remoteEntry.js` URLs are baked into the generated federation runtime. Changing an env
value requires restarting the dev server or rebuilding the host. There is no runtime manifest
lookup in this project.

`.env.development` and `.env.production` currently contain the same URLs. For a real staging flow,
give them different remote URLs.

## Scripts

| Command | What it does |
|---|---|
| `yarn dev` | Start Vite in development mode |
| `yarn build` | Type-check with `tsc -b` and build with Vite |
| `yarn lint` | Run ESLint over the repository |
| `yarn test:release` | Run release, tag-workflow, compatibility-gate, and deployment-contract tests |
| `yarn release` | Prepare and push a versioned release tag, triggering validation, a draft GitHub Release, and gated deployment attempts |
| `yarn preview` | Preview the production build with Vite |
| `yarn serve` | Serve `dist/` as a static SPA with `serve -s` |
| `yarn deploy` | Build and check the shared React singleton gate before any GitHub Pages publish |
| `yarn predeploy` | Runs `yarn build` automatically before `deploy` |

## Adding a new remote

The host is intentionally easy to extend. To add a new Module Federation application:

1. **Build the remote contract.**
   - Expose the application root as `./<Name>`.
   - Publish `remoteEntry.js`.
   - Use a unique container name, e.g. `TmxMars`.
   - Share `react` and `react-dom` as singletons with the same React major as the host.

2. **Add the remote URL.**
   - Add `VITE_REMOTE_TMX_MARS_PATH=TmxMars@https://.../remoteEntry.js` to
     `.env.development` and `.env.production`.

3. **Register the remote in `config/active-remotes.json`.**
   Add its alias, stable application ID, `VITE_REMOTE_*_PATH` input, entry and
   attestation paths, route, and currently documented compatibility. Vite and the
   release gate both consume this registry; do not maintain a second remote list.

4. **Add the menu entry and route.**
   - Add `MARS = 'Mars'` to `MENUS` in `src/types.ts`.
   - Add the lazy import and route in `src/Router.tsx`.

5. **Verify the integration.**
   - The route renders the remote inside the shell.
   - No `Unsatisfied version` messages for React or React DOM.
   - Deep links work on the hosting platform's SPA fallback.
   - The remote's own assets are CORS-accessible.

For an iframe-based application such as Venus, skip the federation contract: add the menu entry,
add a route, and render an `<iframe>` with the application's URL.

## Build, deployment, and hosting

### Netlify (primary deployment)

The `homepage` field points to `https://tmx-sun.netlify.app/`, and
[`public/_redirects`](public/_redirects) contains:

```text
/* /index.html 200
```

This is the SPA history fallback. Without it, a direct navigation to `/tmx-mercury` would ask the
static host for a file that does not exist and return a 404 instead of the host shell.

### GitHub Pages (guarded local deployment)

`yarn deploy` runs the shared live compatibility gate before it can call `gh-pages`.
If any active remote is incompatible, missing evidence, unreachable, or not configured,
the command exits without publishing. There is no override. A project page is served from a subpath such as
`https://tjmelo.github.io/tmx-sun/`. Vite's default `base` is `/`, so a plain `yarn build` produces
root-relative asset URLs (`/assets/...`) that break under that subpath. If GitHub Pages is used,
build with the correct base, for example:

```sh
yarn vite build --base=/tmx-sun/
```

or set `base: '/tmx-sun/'` in `vite.config.ts`. The current [`public/_redirects`](public/_redirects)
fallback is a Netlify feature; GitHub Pages does not read it.

### Build output

`yarn build` produces `dist/` containing:

- the host HTML and CSS
- the host application chunks
- the Module Federation runtime and shared-scope chunks
- a `remoteEntry-*.js` artifact
- `_redirects` and `tmwd.png` copied from `public/`

The host is a consumer, not a provider. Its `remoteEntry` artifact is emitted by the federation
plugin but exposes no modules.

## Draft releases from tags

The [`tag-release.yml`](.github/workflows/tag-release.yml) workflow runs when a `v*` tag is pushed.
It validates SemVer, resolves and checks out the exact tagged commit, runs the frozen install,
release tests, lint, and build, and creates a checksummed `dist/` artifact bound to the tag, SHA,
workflow run, and remote configuration. A separate sibling job prepares a **draft GitHub Release**.
Deployment is not coupled to draft creation.

Prepare a release from a clean, synchronized branch with a nonempty `## [Unreleased]` section:

```sh
yarn release
```

Choose major, minor, or patch when prompted. The command checks the repository and version tags,
runs `yarn test:release`, `yarn lint`, and `yarn build`, then updates `package.json` and transfers
the Unreleased notes into a dated changelog entry. Review the version, notes, commit, tag, upstream,
and ordered pushes in the final summary. Confirming creates an annotated tag, pushes the commit
first and the tag second, and triggers validation plus both deployment attempts in the workflow.
Declining leaves the prepared file
changes for review without committing or pushing. If the tag push fails after the commit push, use
the exact `git push <upstream-remote> <tag>` recovery command printed by the tool; do not recreate
the commit or tag.

The deployment job requires the protected `production` environment, explicit
`PRODUCTION_DEPLOYMENT_ENABLED=true`, and target-specific protected configuration.
It re-checks tag-to-SHA identity, verifies the same-run artifact manifest, then evaluates the
shared React singleton gate. If that gate is closed, neither provider is called; the summary
reports both targets as blocked. With an open gate, GitHub Pages and Netlify are attempted
independently and each result is reported separately. Netlify uses the pinned CLI and accepts
`NETLIFY_AUTH_TOKEN` and `NETLIFY_SITE_ID` only as environment values.

**Production remains blocked today.** The registry preserves the documented Moon and Earth
React 18.3.1 state as a blocking veto; updating that status is not enough to open the gate.
Remote-attestation adoption and protected provider configuration are not confirmed. Do not run
`yarn release`, push a tag, or invoke a real provider as a test. Remote upgrades/attestations,
production URL verification, Pages permissions/settings, and Netlify account/site/secret
provisioning remain external maintainer requirements. A draft is preparation metadata, not
deployment approval. This feature does not publish packages, deploy remote applications, mutate
remote URLs, publish a GitHub Release, or modify hosting settings.

## Testing and quality

| Workflow | Trigger | What it does |
|---|---|---|
| [`ci.yml`](.github/workflows/ci.yml) | PR and push to `main` | Node 24 from `.nvmrc`, frozen Yarn install, release-tool tests, lint, build |
| [`tag-release.yml`](.github/workflows/tag-release.yml) | Push of a `v*` tag | Validates an exact-SHA artifact, creates a draft sibling, gates deployment, and reports Pages/Netlify independently |
| [`codeql.yml`](.github/workflows/codeql.yml) | PR, push, weekly schedule | CodeQL analysis for JavaScript/TypeScript |
| [`code-review.yml`](.github/workflows/code-review.yml) | PR to `main` | Runs ESLint through reviewdog and posts PR review comments |

The host application currently has **no unit or integration test suite**. Release automation has
focused Node built-in tests, run with `yarn test:release`; CI and the tag-release workflow run them
before lint and build. The repository quality gate remains release-tool tests, lint, type-check
(inside `yarn build`), and production build. If application tests are added, the federation virtual modules
(`TmxMercury/TmxMercury`, etc.) will need to be mocked or aliased in the test configuration.

## AI-assisted and spec-driven development

This repository uses a spec-driven workflow, configured through `.specify/` and GitHub Copilot
agents/prompts in `.github/agents/` and `.github/prompts/`.

A feature lives in a numbered directory under `specs/`:

```text
specs/001-react-19-dependency-upgrade/
├── spec.md    # problem, user stories, acceptance criteria, scope, risks
├── plan.md    # implementation decisions, stages, rollback
└── tasks.md   # ordered checklist with completion state
```

The React 19 upgrade is the first example. The spec records the decisions (React 19, MUI 9, React
Router 8, Vite 8, TypeScript 6, ESLint 10), the constraints (React singleton sharing, TypeScript
peer range, Node version), and the deployment gate. The tasks file keeps the unfinished remote
upgrades visible instead of hiding them in a PR description.

## Troubleshooting

| Symptom | Likely cause | What to check |
|---|---|---|
| Remote area is blank | Remote failed to load or threw during render | Browser console, network tab, `remoteEntry.js` URL, CORS |
| `Unsatisfied version ... of shared singleton module react` | Host and remote use different React majors | Upgrade the remote to the host's React major |
| `Invalid hook call` or duplicate React behavior | Two React copies or a non-singleton remote | Verify `singleton: true` and the shared React contract on both sides |
| `Failed to fetch dynamically imported module` | Wrong URL, remote not deployed, or network/CORS failure | Open the remote entry and chunk URLs directly |
| Direct URL returns 404 in production | Static host does not rewrite unknown paths to `index.html` | Netlify `_redirects`; equivalent rewrite on other hosts |
| Assets 404 on GitHub Pages | Site is served from a subpath but Vite `base` is `/` | Build with `--base=/tmx-sun/` or set `base` |
| Remote URLs are empty | Env file missing or `NODE_ENV` not set for the Vite config | `.env.development` / `.env.production`, restart the dev server |
| TypeScript cannot resolve `TmxMercury/TmxMercury` | The module is virtual and has no declaration file | This is expected; the import is cast `as string` |

## Technical notes and known gaps

These are the non-obvious details worth knowing before changing the host:

- **Remote URLs are build-time.** The federation runtime is generated with the env values. There is
  no runtime configuration service. A "change the remote URL without rebuilding" feature would need
  a manifest fetch before module federation initializes.
- **Only React is shared.** MUI, Emotion, React Router, and the remotes' data libraries are bundled
  per application. This is usually fine, but if a remote also uses MUI/Emotion, the two copies mean
  the host theme and the remote theme are not automatically shared.
- **Style isolation is the remote's responsibility.** The host imports Bootstrap CSS globally.
  Mercury mounts its UI inside a shadow root, so its styles stay encapsulated; a remote that injects
  global CSS can still affect the shell layout. Check the isolation strategy when adding a remote.
- **The `exact` prop is a React Router v5 leftover.** In React Router 6+, routes match exactly by
  default and `exact` is ignored. It is harmless but dead code.
- **There is no wildcard remote route.** Routes are `/tmx-mercury`, `/tmx-earth`, and so on.
  If a remote uses its own client-side router, a navigation to `/tmx-mercury/some-state` will not
  match the host route. The usual fix is a wildcard route (`/tmx-mercury/*`) plus forwarding the
  mount path to the remote through its optional `basename` prop (Mercury already accepts one).
- **There is no error boundary around remotes.** A remote that throws during render can blank the
  right-hand column. A shell-level error boundary with a retry action would make failures more
  graceful.
- **The iframe is a deliberate isolation boundary.** Venus is not a Module Federation remote. The
  host cannot share React or state with it; that is the trade-off for keeping it independent. The
  `<iframe>` uses `height="150%"` and `scrolling="no"` as a layout workaround.
- **The federation container name is `TmxHost ` with a trailing space.** It is used to derive
  internal runtime artifact names in `dist/`; it does not affect the remote contract, but it is worth
  cleaning up when the config is touched.
- **The legacy `gh-pages` branch predates the current `#host` mount point.** Netlify is the current
  documented target; treat GitHub Pages as a secondary deployment path that needs its own `base`
  and SPA fallback.

## Contributing

Contributions are welcome. For a significant change, open an issue first so the direction can be
discussed. Keep changes consistent with the existing component structure, the federation contract,
and the spec-driven workflow under `specs/`.

Before opening a pull request:

```sh
yarn lint
yarn build
```

## License

MIT. See [LICENSE](LICENSE).
