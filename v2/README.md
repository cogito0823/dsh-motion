# dsh-motion v2 — optional Lemo reference layer

**Not the main renderer.** The current plugin path is v4: the agent writes HTML/Canvas scenes and
`motion_html_render` produces an MP4 through a Chrome → JPEG → FFmpeg direct pipe. See the root
[README.md](../README.md) and [ARCHITECTURE.md](../ARCHITECTURE.md).

`v2/` keeps:

- `v2/library/lemo/index.json` — metadata for 99 Lemo styles (name, Chinese name, category, demo
  title, upstream source, license fields). `motion_library` searches this read-only index.
- `v2/src/render/*` — the frozen Chrome/FFmpeg render layer reused by the v4 pipeline, including
  the runtime scene-network enforcement applied to every rendered page (exact render-server origin
  only; WebSocket/EventSource/workers/Service Worker/WebRTC/WebTransport disabled; external DNS
  fails).
- `v2/bin/video.mjs` — optional reference CLI for the Lemo style library.
- `v2/src/cache.mjs`, `v2/src/lemo-library.mjs` — local cache layout and index loading.

The repository tracks **only metadata**, never Lemo documents, demo pages, films, posters, or
stills, and the npm package ships only `v2/src`, `v2/library`, and `v2/bin`.

```bash
node v2/bin/video.mjs list --json
node v2/bin/video.mjs search "blueprint"
node v2/bin/video.mjs fetch blueprint
node v2/bin/video.mjs render blueprint --duration 8 --out /tmp/lemo-blueprint
node v2/test/run-all.mjs
```

`fetch` clones upstream with `git` into `~/.cache/dsh-motion/lemo/<slug>/` (override with
`DSH_MOTION_LEMO_CACHE`); fetched demos and locally rendered reference clips are local reference
material — do not commit or redistribute them. Lemo's per-file license (CC BY-NC 4.0 documents,
CC BY 4.0 films and pictures, MIT code; GitHub metadata: `NOASSERTION`) and the required attribution
are in [NOTICE.md](../NOTICE.md).

## Showcase videos

The three reference clips previously tracked in `v2/showcase/` were removed from git in 0.14.0 for
licensing hygiene. `v2/showcase/` now only contains a README explaining how to regenerate a clip
locally; see [showcase/README.md](showcase/README.md) and
[docs/v2/README.md](../docs/v2/README.md).

## See also

- [docs/v2/README.md](../docs/v2/README.md) — the canonical description of the v2 layer.
- [docs/COMPATIBILITY.md](../docs/COMPATIBILITY.md) — runtime matrix.
- [NOTICE.md](../NOTICE.md) — third-party licenses and Lemo attribution.
