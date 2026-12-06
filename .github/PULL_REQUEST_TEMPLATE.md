## Pull request title

Use a Conventional Commit-style title so release notes can be grouped consistently:

- `feat: ...` — user-visible feature
- `fix: ...` — user-visible bug fix
- `docs: ...` — documentation only
- `refactor: ...` — internal change without behavior change
- `build: ...` or `ci: ...` — build or automation change
- `chore: ...` — maintenance
- Add `!` after the type for a breaking change, for example `feat!: ...`.

Apply the matching existing category label: `enhancement` for features, `bug` for
fixes, or `documentation` for documentation changes. Add `dependencies` when it
changes dependencies. The `!` in the title identifies breaking changes.

## Summary

<!-- What changed? Keep this suitable for a release note. -->

## User impact

<!-- What changes for users or operators? Write "None" if there is no user-visible impact. -->

## Release notes

- Category: <!-- Added / Changed / Fixed / Breaking / Documentation / Internal -->
- Breaking change: <!-- No, or describe the impact and migration required -->

## Validation

<!-- List checks performed, or explain why validation was not applicable. -->

## Deployment and compatibility

<!-- Note configuration/deployment changes and rollback considerations, or write "None". -->
<!-- For dependency/deployment changes, state the impact on the React singleton contract. -->
