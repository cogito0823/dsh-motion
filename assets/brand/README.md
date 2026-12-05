# dsh-motion brand

**Code brackets, then playback.** The mark is a pair of thin angle brackets — code — wrapped
around a wide, rounded play triangle that stands for the rendered output. The gradient runs
from indigo to violet; the brackets stay light so the play triangle is the focal point.
The wordmark is monospaced and ends in a block cursor, because dsh-motion has the agent
write the animation as code, then renders it frame by frame.

![dsh-motion brand preview](preview.png)

## Files

| File | Use |
|---|---|
| `logo-mark.svg` | Primary mark on light or dark backgrounds (transparent). SVG. |
| `logo-mark-mono.svg` | One-colour mark; uses `currentColor`. SVG. |
| `logo-mark-512.png` | Raster mark, 512×512, transparent. |
| `logo-lockup-light.svg` | Horizontal lockup for light backgrounds (ink text). |
| `logo-lockup-dark.svg` | Horizontal lockup for dark backgrounds (paper text). |
| `logo-lockup-mono.svg` | One-colour lockup; uses `currentColor`. |
| `logo-lockup-light-1013.png` | Raster lockup for light backgrounds (1013×256). |
| `logo-lockup-dark-1013.png` | Raster lockup for dark backgrounds (1013×256). |
| `icon-app.svg` | Square app/marketplace icon (gradient tile, white mark). |
| `logo-banner.svg` / `logo-banner.png` | DSH plugin detail feature image (shipped as `docs/assets/logo-banner.png`): ink card, light lockup and the “code → frames → video” line. |
| `icon-app-512.png`, `icon-app-180.png`, `icon-app-32.png` | Raster app icon for stores, avatars and favicons. |
| `preview.html`, `preview.png` | Brand preview page and its screenshot. |

## Lockup geometry

The mark is **not** scaled to a square box in the lockup — it is sized by its visible height
so it reads as one line with the wordmark:

- wordmark: 58 px bold monospace (`textLength` pinned so the cursor stays put across fonts);
- mark visible height: 41 px, equal to the wordmark cap/ascender height;
- mark: vertically centred on the optical centre of the capitals (baseline 84 in the
  128-unit grid), 22 px gap before the text, cursor 8 px after the text.

Keep that relation when producing new sizes: scale the whole lockup, never just the mark.

## DSH plugin detail page

The Plugin Manager detail page ignores raw HTML, so the README lockup does not reach it.
Instead the bundle declares `meta.detail` → `docs/DETAIL.md` (one image line) whose image is
`docs/assets/logo-banner.png`; localise the text there, not in the README.

## DSH plugin icon

The repo-root `icon.svg` is the bundle icon exported as `./icon` in `package.json`
(36×36 glyph, indigo→violet brackets and play triangle). Plugin Manager draws the tile
around it, so the file is glyph-only — do not bake a background into it. The square
`icon-app-*` assets are for app stores, avatars and the marketplace listing, not for the
Plugin Manager row.

## Palette

| Role | Colour |
|---|---|
| Indigo (mark start) | `#4D6BFE` |
| Violet (mark end) | `#8B5CF6` |
| Ink (text, light bg) | `#0B1020` |
| Paper (text, dark bg) | `#F7F9FF` |

The mark gradient runs from indigo at the top-left to violet at the bottom-right; the app
icon uses the same gradient diagonally across the tile.

## Usage

- **Clear space:** keep at least half the mark's visible height clear on every side of the
  mark or lockup. Do not crowd it with text or other marks.
- **Minimum sizes:** mark ≥ 24 px; lockup ≥ 160 px wide. Below that, drop the wordmark and
  use the mark alone.
- **Backgrounds:** use the light lockup on paper/light surfaces and the dark lockup on
  ink/dark surfaces. On photography or busy artwork, place the mark on a solid container
  (ink or paper) with the usual clear space.
- **One colour:** use the mono mark/lockup with `currentColor` when the palette is not
  available (single-colour print, terminal output, embeds that force a text colour).
- **App icon:** use the square `icon-app-*` assets for app stores, repository avatars,
  marketplace tiles and favicons; the white mark is inset so it stays clear of the tile
  edges. Do not put the bare mark on a plain white circle.
- **Don't:** stretch, rotate, skew or recolour the mark gradient; don't redraw the play
  triangle as a different symbol; don't make the mark taller than the wordmark capitals in
  a lockup; don't place the lockup on a same-hue background without a container.

## Regenerating the rasters

Use Chrome headless (see the repo scripts for the same pattern):

```bash
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
"$CHROME" --headless=new --disable-gpu --no-sandbox --hide-scrollbars \
  --default-background-color=00000000 --window-size=512,512 \
  --screenshot=assets/brand/logo-mark-512.png \
  "file://$PWD/assets/brand/logo-mark.svg"
"$CHROME" --headless=new --disable-gpu --no-sandbox --hide-scrollbars \
  --default-background-color=00000000 --window-size=1013,256 \
  --screenshot=assets/brand/logo-lockup-light-1013.png \
  "file://$PWD/assets/brand/logo-lockup-light.svg"
```

Then resize the app icon PNGs with `sips -z 180 180` / `sips -z 32 32`.

## Licence

The brand assets are released under the same MIT licence as the project. The mark and the
name are used to refer to this project; they do not imply endorsement of forks or derived
products.
