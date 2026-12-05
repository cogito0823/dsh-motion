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

- [ ] `npm run check`
- [ ] `npm test`
- [ ] `npm run smoke`
- [ ] `npm pack --dry-run`
- [ ] Added or updated `node:test` coverage for the change

List the tests you ran and their result. If Chrome, FFmpeg, or Python + numpy
were unavailable, list the assertions that skipped and why:

```text
(paste the relevant output or write "all passed")
```

## Docs

- [ ] No documentation change needed
- [ ] Updated `README.md`
- [ ] Updated `README.zh.md`
- [ ] Updated `ARCHITECTURE.md`, `docs/plugin/SCHEMA.md`, `docs/`, or a skill
- [ ] Updated tool parameters/result docs and error codes where they changed

Describe the user-facing effect and where it is documented:

## Compatibility

- [ ] No breaking change to tool names, parameters, results, project schema, error codes, or the MP4 output contract
- [ ] Breaking change (see the `BREAKING CHANGE:` footer and the migration note)
- [ ] No new runtime dependencies; package code still uses Node.js built-ins only
- [ ] Works on Node.js 22+ (CI runs Node 22 and 24)
- [ ] Does not bump the package version; the maintainer handles releases

Notes on compatibility, platforms, or follow-up work:

## Generated files and release notes

Changelog entries and GitHub release notes are generated automatically from
conventional commit messages by `npm run changelog`, which the release workflow
runs. `CHANGELOG.md` is generated too; do not edit it by hand.

- [ ] I did **not** edit `CHANGELOG.md`, add release-note files, or bump the version
- [ ] My commits follow [Conventional Commits](https://www.conventionalcommits.org/)
- [ ] Breaking changes are marked with `!` and a `BREAKING CHANGE:` footer

## Checklist

- [ ] One topic; the diff is focused
- [ ] Read [CONTRIBUTING.md](https://github.com/cogito0823/dsh-motion/blob/main/CONTRIBUTING.md) and agree to the [Code of Conduct](https://github.com/cogito0823/dsh-motion/blob/main/CODE_OF_CONDUCT.md)
- [ ] No generated or local artifacts committed (`out/`, MP4, WAV, frame PNGs, `dsh-motion-projects/`, `.dsh-motion/`, `__pycache__/`)
- [ ] No scene templates, route/demo infrastructure, copied Lemo demo assets, or other template-gallery content added
- [ ] Tests pass, and skipped tests are explained above
- [ ] Contribution is offered under the MIT License (no CLA required)
