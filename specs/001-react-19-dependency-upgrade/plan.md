# Implementation Plan

## Dependency decisions

- Upgrade React and React DOM together, with React 19 type packages.
- Move MUI and its icons to v9 alongside the React 19 host upgrade.
- Upgrade the host's active Module Federation plugin and verify shared React
  behavior with the separately deployed remotes.
- Upgrade React Router to v8, which requires React 19.2.7+.
- Upgrade Vite and its React plugin together to v8 and v6 respectively.
- Upgrade ESLint and `@eslint/js` together to v10, along with compatible
  React-specific ESLint plugins.
- Use TypeScript 6.0, the latest version below the `typescript-eslint` 8.74
  upper bound of `<6.1.0`, and Node 24 type definitions for the Node 24
  environment.
- Remove the unused `@originjs/vite-plugin-federation` dependency.

## Stages

1. **Baseline** — record worktree state and run the existing build and lint
   commands.
2. **React 19 baseline** — update React, React DOM, types, and MUI; check type
   errors and runtime-sensitive code.
3. **Federation and compatible updates** — update the active federation plugin
   and outdated dependencies within compatible major lines; remove unused
   dependencies.
4. **MFE deployment gate** — keep the current React 18 host and remote entry
   URLs in production while remotes are upgraded. Do not replace those remote
   entries in place: the React 18 host is not compatible with React 19
   singletons either.
5. **Staged integration and cutover** — publish React 19 remotes to versioned
   staging URLs, point a preview build of this host at those URLs, and smoke
   test every route. Once all remotes pass, switch production remote URLs and
   deploy the React 19 host as one coordinated cutover. Keep the old host and
   remote URLs available as a rollback pair.
6. **Compatibility verification** — verify host routes, lazy-loaded remotes,
   strict React sharing, and production build in an environment matching
   deployment before lifting the gate.

## Rollback

Keep the manifest and lockfile changes together. If a stage breaks the build or
remote integration, revert that stage's dependency/code changes without
reverting unrelated user work.
