# v2 — optional Lemo reference layer

This English page is the canonical description of the `v2/` directory. `v2/` is **not a second
product and not the main renderer**. The main path is v4:

```text
lib/index.js + lib/html/*
  agent writes HTML/Canvas scenes
  Chrome JPEG → ffmpeg image2pipe direct render
```

`v2/` keeps three things:

- `v2/library/lemo/index.json` — metadata for **99 Lemo styles** (name, Chinese name, category,
  demo title, upstream source link, license fields). This is what `motion_library` searches.
- `v2/src/render/*` — the frozen Chrome/FFmpeg render layer that the v4 pipeline imports:
  `browser.mjs` (Chrome discovery, CDP client, runtime scene-network enforcement), `stream.mjs`
  (JPEG → FFmpeg pipe), `html.mjs` (loopback static server), `probe.mjs` (ffprobe + blank-frame
  scan), `lemo-demo.mjs` (the generic Lemo demo adapter). The v4 pipeline does not modify `v2/`.
- `v2/bin/video.mjs` — optional reference CLI for the Lemo style library (listed below).
- `v2/src/cache.mjs`, `v2/src/lemo-library.mjs` — cache layout and index loading.

## Lemo licensing and what is (not) stored here

The repository stores **only metadata** for the Lemo styles. It does **not** store Lemo documents,
demo pages, films, posters, or stills, and the npm package ships only `v2/src`, `v2/library`, and
`v2/bin` (not `v2/showcase/` or `v2/out/`).

Lemo-Opuscar uses a custom per-file license (GitHub reports `NOASSERTION`): its Markdown documents
(including each style's `STYLE.md`) are CC BY-NC 4.0, its demo films and pictures are CC BY 4.0,
and its code is MIT. Fetched material keeps those terms. In particular:

- `fetch` clones the upstream repository with `git` into a local cache
  (`~/.cache/dsh-motion/lemo/<slug>/`, overridable with `DSH_MOTION_LEMO_CACHE`); it needs network
  access and a `git` binary.
- Fetched demos and any locally rendered reference clips are **local reference material**. Do not
  commit them to this repository and do not redistribute them. If you publish something that
  incorporates Lemo material, follow the upstream attribution and license terms.
- See [NOTICE.md](../../NOTICE.md) for the exact upstream terms and the required attribution.

## CLI

```bash
# List every indexed style (marker ● = cached locally)
node v2/bin/video.mjs list --json

# Search by name / Chinese name / category / demo title
node v2/bin/video.mjs search "blueprint"

# Fetch one demo (network + git) into the local cache
node v2/bin/video.mjs fetch blueprint

# Render the local demo into a reference MP4 (default: 8 s, 30 fps, 1920×1080)
node v2/bin/video.mjs render blueprint --duration 8 --out /tmp/lemo-blueprint
```

`render` accepts `--duration`, `--fps`, `--frames`, `--out DIR`, and `--json`. The default output
directory is `v2/out/lemo/<slug>/` (gitignored); pass `--out` to write elsewhere. The renderer goes
through the same `browser.mjs` as the main pipeline, so the runtime scene-network enforcement also
applies here (only that project's exact render-server origin and local schemes load; the non-HTTP
network APIs are disabled and external DNS resolution fails).

## Showcase videos: removed in 0.14.0

The repository used to track three reference clips under `v2/showcase/`
(`lemo-blueprint-8s.mp4`, `lemo-ascii-crt-6s.mp4`, `lemo-art-deco-6s.mp4`). They were removed from
git in 0.14.0 for licensing hygiene: they were locally rendered from Lemo demo pages and their
assets, and the project should not redistribute Lemo-derived material. There is no history rewrite —
the files simply no longer exist on the current branch. See
[v2/showcase/README.md](../../v2/showcase/README.md) for how to regenerate such a clip locally; do
not commit the result.

## The old v2 plan/module documents

The earlier v2 planning and module documentation has been retired; this page, the root
[ARCHITECTURE.md](../../ARCHITECTURE.md), and the code are the current reference. The old
`routes/`, `templates/`, `python/motionkit/`, and `library/` directories are not on the runtime path.

## See also

- [ARCHITECTURE.md](../../ARCHITECTURE.md) — module boundaries and the scene-isolation layers.
- [docs/COMPATIBILITY.md](../COMPATIBILITY.md) — runtime matrix.
- [NOTICE.md](../../NOTICE.md) — third-party licenses and Lemo attribution.
