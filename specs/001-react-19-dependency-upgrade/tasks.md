# Tasks

- [x] Record the initial build/lint baseline and confirm the worktree is clean.
- [x] Upgrade `react`, `react-dom`, `@types/react`, and `@types/react-dom` to
      compatible React 19 releases.
- [x] Upgrade MUI and MUI icons to v9.
- [x] Upgrade the active Module Federation plugin and require strict React
      singleton sharing.
- [x] Update outdated dependencies within compatible major versions.
- [x] Confirm `@originjs/vite-plugin-federation` is unused and remove
      it if so.
- [x] Upgrade TypeScript to 6.0 and Node types to v24, within the supported
      `typescript-eslint` peer range and matching the build runtime.
- [x] Upgrade React Router 8, Vite 8/plugin-react 6, and ESLint 10.
- [ ] Upgrade Mercury, Moon, and Earth to support React 19 singleton sharing
      (blocked: remote repositories are out of scope for this change).
- [ ] Confirm all remotes support React 19 before deploying this host.
- [x] Run a clean install, production build, and lint.
- [ ] Run host/remote smoke checks and deploy only after all remotes are
      upgraded to React 19 singleton sharing.
