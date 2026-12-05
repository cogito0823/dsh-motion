# v2 showcase

This directory no longer contains committed videos.

Three Lemo-style reference clips were previously tracked here:

| Clip (removed) | Style | Spec |
|---|---|---|
| `lemo-blueprint-8s.mp4` | `lemo/blueprint` | 8 s / 1920×1080 / 240 frames |
| `lemo-ascii-crt-6s.mp4` | `lemo/ascii-crt` | 6 s / 1920×1080 / 180 frames |
| `lemo-art-deco-6s.mp4` | `lemo/art-deco` | 6 s / 1920×1080 / 180 frames |

They were locally rendered from Lemo demo pages and their assets and were removed from git in
0.14.0 for licensing hygiene (there was no history rewrite; the files are simply no longer tracked).
The npm package does not include `v2/showcase/`. The per-file Lemo license, the required attribution,
and the rule against redistributing demo material are described in [NOTICE.md](../../NOTICE.md).

## Regenerate a reference clip locally

There is no committed MP4 to link. Render one on your own machine:

```bash
# 1. List/search the 99 indexed styles.
node v2/bin/video.mjs list --json
node v2/bin/video.mjs search "blueprint"

# 2. Fetch the demo into the local cache (network + git; nothing is committed).
#    Cache: ~/.cache/dsh-motion/lemo/<slug>/ (override with DSH_MOTION_LEMO_CACHE).
node v2/bin/video.mjs fetch blueprint

# 3. Render a local reference clip.
#    Default output: v2/out/lemo/<slug>/final.mp4 (gitignored).
node v2/bin/video.mjs render blueprint --duration 8 --out /tmp/lemo-blueprint
```

`render` accepts `--duration`, `--fps`, `--frames`, `--out DIR`, and `--json`; the defaults are 8 s,
30 fps, and the demo's own 1920×1080 canvas. Rendering uses the same `v2/src/render/browser.mjs` as
the main pipeline, so the runtime scene-network enforcement applies (only that project's exact
render-server origin and local schemes load; the non-HTTP network APIs are disabled and external DNS
resolution fails).

**Do not commit the result.** Reference clips and any fetched Lemo material are local reference
material, and the directory is excluded from the npm package (`.npmignore`). If you publish
something derived from Lemo material, follow the upstream license and attribution terms.

## See also

- [docs/v2/README.md](../../docs/v2/README.md) — what the v2 layer is and why the clips were removed.
- [v2/README.md](../README.md) — v2 commands and structure.
- [NOTICE.md](../../NOTICE.md) — third-party licenses.
