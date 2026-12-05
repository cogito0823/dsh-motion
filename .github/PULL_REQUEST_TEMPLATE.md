## Summary

<!-- What does this pull request change, and why? Keep one topic per PR. -->

## Related issue

<!-- Link the issue this fixes or implements, or write "None". Large, breaking,
     and contract-level changes need an agreed issue first. -->

## Type of change

- [ ] Bug fix (non-breaking)
- [ ] Feature (non-breaking)
- [ ] Breaking change (marked with `!` and a `BREAKING CHANGE:` footer)
- [ ] Documentation
- [ ] Tests or fixtures only
- [ ] CI, build, or packaging
- [ ] Refactor with no behavior change

## Tests

- [ ] `npm ci` (fresh checkout only; installs dev-only lint/type-check tooling)
- [ ] `npm run check`
- [ ] `npm run lint`
- [ ] `npm run typecheck`
- [ ] `npm test`
- [ ] `npm run test:coverage` (CI enforces the line-coverage threshold)
- [ ] `npm run smoke`
- [ ] `npm run check:docs`
- [ ] `npm run check:examples`
- [ ] `npm run check:package`
- [ ] `npm pack --dry-run`
- [ ] Added or updated `node:test` coverage for the change

List the tests you ran and their result. If Chrome, FFmpeg, or Python + numpy
were unavailable locally, list the assertions that skipped and why (CI runs
them, and the release workflow treats a skip as a failure):

```text
(paste the relevant output or write "all passed")
```

## Docs

- [ ] No documentation change needed
- [ ] Updated `README.md` (canonical English guide)
- [ ] Updated `docs/README.zh.md` (Chinese translation; follows the English page)
- [ ] Updated `ARCHITECTURE.md`, `docs/en/SCHEMA.md`, `docs/`, or a skill
- [ ] Updated tool parameters/result docs and error codes where they changed

Describe the user-facing effect and where it is documented:

## Compatibility

- [ ] No breaking change to tool names, parameters, results, project schema, error codes, or the MP4 output contract
- [ ] Breaking change (see the `BREAKING CHANGE:` footer and the migration note)
- [ ] No new runtime dependencies; package code still uses Node.js built-ins only
- [ ] Dev-only dependencies changed only if needed (lint/type check/coverage tooling; not shipped in the tarball)
- [ ] Works on Node.js 22+ (CI runs Node 22 and 24)
- [ ] Does not bump the package version; the maintainer handles releases
- [ ] No Lemo documents, demo pages, films, or derived reference clips added to the repository

Notes on compatibility, platforms, or follow-up work:

## Generated files and release notes

`CHANGELOG.md` and GitHub release notes are generated from conventional commits
by `scripts/changelog.mjs`. Contributors never edit `CHANGELOG.md` and never
bump the version: release preparation (version bump plus the generated changelog
section via `--release`) is a maintainer pull request, and the release workflow
verifies that the committed changelog equals its own generated output. There is
no bot commit back to `main`.

- [ ] I did **not** edit `CHANGELOG.md`, add release-note files, or bump the version
- [ ] My commits follow [Conventional Commits](https://www.conventionalcommits.org/)
- [ ] Breaking changes are marked with `!` and a `BREAKING CHANGE:` footer

## Checklist

- [ ] One topic; the diff is focused
- [ ] Read [CONTRIBUTING.md](https://github.com/cogito0823/dsh-motion/blob/main/CONTRIBUTING.md) and agree to the [Code of Conduct](https://github.com/cogito0823/dsh-motion/blob/main/CODE_OF_CONDUCT.md)
- [ ] No generated or local artifacts committed (`out/`, MP4, WAV, frame PNGs, `dsh-motion-projects/`, `.dsh-motion/`, `__pycache__/`)
- [ ] No scene templates, route/demo infrastructure, copied Lemo demo assets, or other template-gallery content added
- [ ] Required CI checks pass: `test (node 22)`, `test (node 24)`, `quality`, `docs`, `package`, `coverage (node 22)`; skipped tests are explained above
- [ ] Contribution is offered under the MIT License (no CLA required)
