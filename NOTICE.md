# Third-party notices

This English page is the canonical notice for third-party components and reference material used by
`dsh-motion`. The package itself is released under the MIT License (see `LICENSE`). The components
below are **not bundled** with the package: they are installed locally, fetched at the user's
request, or represented only by metadata and source links.

## Lemo-Opuscar (style reference only)

`dsh-motion` uses [Lemo-Opuscar](https://github.com/lemomo-ai/lemo-opuscar) as a **style reference
library**: an agent can search a local metadata index, read the upstream style documentation, and
then write its own new HTML/Canvas scene in that visual grammar. The plugin does not ship, execute,
or play Lemo demos.

Lemo-Opuscar uses a custom per-file license rather than one declared SPDX identifier, so GitHub
reports its license metadata as `NOASSERTION`. The upstream `LICENSE` and `REUSE.toml` assign (as of
the upstream revision checked on 2026-12-05):

| Material | License |
|---|---|
| Markdown documents — every `*.md`, including each style's `STYLE.md` and `DEMO.md`, the guides, and the READMEs | CC BY-NC 4.0 |
| Demo films and other films, plus their subtitles, posters, stills, and pictures made from the films | CC BY 4.0 |
| Code — the core tools, styleboard, plugin, and each demo's code | MIT |
| Third-party material inside demos (footage, photos, data, fonts, narration tracks, trademarks) | Keeps its own terms; it is **not** covered by Lemo's licenses |

Copyright in Lemo-Opuscar is held by SecondFirst Pty Ltd, trading as LemoLab (credit lines keep the
Lemo name).

### What this repository contains

- The npm package and this repository contain only the **Lemo style metadata index**
  (`v2/library/lemo/index.json`): style ids, names, categories, demo titles, upstream source links,
  and license fields. No Lemo documents, demo pages, films, posters, or stills are bundled.
- `motion_library` returns that metadata plus reference URLs. It does not download or play demos.
  If an agent or user fetches a style document (for example `STYLE.md`) into a local cache
  (`~/.cache/dsh-motion/lemo/` or `DSH_MOTION_LEMO_CACHE`), the fetched material keeps the upstream
  terms listed above.
- The repository used to track three locally rendered Lemo-style reference clips under
  `v2/showcase/`. They were removed from git in 0.14.0 for licensing hygiene (no history rewrite);
  see [docs/v2/README.md](docs/v2/README.md) for how to regenerate reference clips locally. The
  npm package does not include `v2/showcase/`.

### Attribution and commercial use

When Lemo material is used or adapted — for example when a style's documentation is read, quoted,
adapted, or copied into project files — the upstream license requires attribution:

> “Lemo-Opuscar by Lemomo (LemoLab)”, with a link to
> <https://github.com/lemomo-ai/lemo-opuscar>, the name of the applicable license with a link
> (CC BY-NC 4.0, <https://creativecommons.org/licenses/by-nc/4.0/>, for documents; CC BY 4.0,
> <https://creativecommons.org/licenses/by/4.0/>, for films and pictures), and a note if you changed
> the material.

Lemo's `LICENSE` adds a separate permission that lets you and the people working with you on a film
(staff, contractors, client) read, follow, copy, and adapt the documents to make your own films —
commercial and client films included — and include them or adapted versions in project files
delivered for that film. It does **not** cover sharing the documents or adapted versions with others
beyond those people and project files, or selling them. Any other commercial use of the documents
(for example putting them, whole, in part, or adapted, into a product or service run for commercial
advantage) needs a commercial license from Lemo (contact: lemomo.studio@gmail.com). The license
excludes third-party material, the six narration tracks that use third-party voice services, the
Clawd character, third-party interfaces/names/logos, and third-party works re-created in the films.

This summary is provided for convenience only; the upstream `LICENSE` and `REUSE.toml` are the
authoritative terms. `dsh-motion` is an independent, non-commercial open-source project and is not
affiliated with or endorsed by Lemo.

## Openverse / Freesound (runtime search, nothing bundled)

`scripts/music.mjs` (used by `bgm: auto`) queries the Openverse public API
(<https://api.openverse.org>) for CC0 tracks. The first selection sends mood keywords
(for example `calm` or `cinematic`); it does not send project content. Selected tracks are downloaded
into the project's `audio/bgm/` directory and are not distributed with this package.
`selection.json` records the source, license, and SHA-256 of each downloaded asset. Use of the API
and of upstream sites (Freesound and others) is subject to their terms; third-party audio keeps the
upstream license, which this project does not warrant.

## Chrome / Chromium (not bundled)

Rendering and previews use a locally installed Google Chrome, Chromium, or a Playwright headless
shell. Their binaries and licenses are not distributed with this package; install and use them under
their own terms.

## FFmpeg (not bundled)

Encoding, probing, and audio muxing call the locally installed `ffmpeg` and `ffprobe`. FFmpeg is
distributed under the LGPL/GPL terms of its build; this package does not include FFmpeg binaries.

## Fonts (not bundled)

Rendering uses system fonts (for example PingFang or Noto Sans CJK). No font files are distributed
with this package. If a delivered video embeds system fonts, obey the embedding and distribution
terms of those fonts.

## Development-only dependencies

The repository uses `eslint`, `@eslint/js`, `globals`, `typescript`, and `@types/node` as
**development** dependencies for linting and type checking. They are declared in `package.json`'s
`devDependencies`, are not needed at runtime, and are not included in the published npm tarball.
Each keeps its own license.
