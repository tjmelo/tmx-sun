# React 19 and Dependency Upgrade

## Context

The host app is upgrading from React and React DOM 18.3.1 to React 19. It loads
separately deployed applications through Module Federation. The current
Mercury, Moon, and Earth remotes declare React 18 and share it as a singleton,
so they cannot be assumed compatible with a React 19 host.

## User stories

### Upgrade the host to React 19

As a maintainer, I want the host app and its type definitions upgraded to React
19 so that the app runs on the supported React major without relying on React
18-era types.

**Acceptance criteria**

- `react`, `react-dom`, `@types/react`, and `@types/react-dom` use compatible
  React 19 versions.
- The production build and lint command succeed after the upgrade.
- The host's Module Federation configuration requires the selected React and
  React DOM versions as singletons and fails explicitly on an incompatible
  version.
- The production host is not deployed with React 19 until every active remote
  supports the React 19 singleton contract.

### Bring outdated direct dependencies forward safely

As a maintainer, I want outdated direct dependencies updated in compatible
groups so that the app remains buildable and future major upgrades are
intentional.

**Acceptance criteria**

- Outdated direct dependencies are updated to current versions in compatible
  groups, with necessary toolchain constraints documented.
- Related packages (such as React and its type packages, MUI and its icons,
  Vite and its React plugin, and ESLint and `@eslint/js`) stay compatible.
- Unused direct dependencies are removed rather than needlessly upgraded.
- TypeScript is not upgraded beyond the range supported by `typescript-eslint`.
- The lockfile reflects the package manifest and installs reproducibly.

## Scope

- Upgrade React, React DOM, and corresponding types to React 19.
- Update compatible direct dependencies and the lockfile.
- Require a single, compatible React/React DOM instance for each remote.
- Document and enforce the deployment gate for React 18 remotes.

## Out of scope

- Changing or deploying the separately hosted remote applications.
- Broad application redesign or unrelated code cleanup.
- Moving TypeScript to a version unsupported by the installed
  `typescript-eslint` release.

## Constraints and risks

- The current remotes use singleton React 18. The upgraded host must not be
  deployed until those remotes are upgraded to accept/use React 19.
- React must remain a shared singleton across the host and each compatible
  remote; running remote React 18 components under the React 19 host renderer
  is not supported.
- React Router 8 requires React 19.2.7 or later.
- TypeScript 7 is not currently supported by `typescript-eslint` 8.74.0, whose
  declared TypeScript peer range is below 6.1.0.
- React Router 8 requires Node 22.22.0 or later. Vite 8 requires Node 20.19+
  or 22.12+, so React Router sets the effective minimum. The development
  environment runs Node 24.21.0; CI and Netlify pin the same version through
  `.nvmrc`.

## Success measures

- A clean dependency install succeeds from the lockfile.
- Production build and lint pass.
- The host loads its routes and shared UI without React version or hook errors.
- Production deployment remains blocked until each deployed remote works with
  the React version shared by the host.
