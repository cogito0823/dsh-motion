# dsh-motion brand

**Frames in motion.** The mark is one 16:9 film frame with two trailing frames behind it —
the same frame a moment earlier — and a play triangle cut out of the current frame. The
monospace wordmark (with a block cursor) says the animation is written as code.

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
| `logo-lockup-light-1040.png` | Raster lockup for light backgrounds (1040×256). |
| `logo-lockup-dark-1040.png` | Raster lockup for dark backgrounds (1040×256). |
| `icon-app.svg` | Square app/marketplace icon (gradient tile, white mark). |
| `icon-app-512.png`, `icon-app-180.png`, `icon-app-32.png` | Raster app icon for stores, avatars and favicons. |
| `preview.html`, `preview.png` | Brand preview page and its screenshot. |

Regenerate the rasters with Chrome headless, for example:

```bash
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  --headless=new --disable-gpu --no-sandbox --hide-scrollbars \
  --default-background-color=00000000 --window-size=512,512 \
  --screenshot=assets/brand/logo-mark-512.png \
  "file://$PWD/assets/brand/logo-mark.svg"
```

## Palette

| Role | Colour |
|---|---|
| Indigo (mark start) | `#4D6BFE` |
| Violet (mark end) | `#8B5CF6` |
| Ink (text, dark bg) | `#0B1020` |
| Paper (text, light bg) | `#F7F9FF` |

The mark gradient runs from indigo at the top-left to violet at the bottom-right; the app
icon uses the same gradient diagonally across the tile.

## Usage

- **Clear space:** keep at least half the mark's height clear on every side of the mark or
  lockup. Do not crowd it with text or other marks.
- **Minimum sizes:** mark ≥ 24 px; lockup ≥ 160 px wide. Below that, drop the wordmark and
  use the mark alone.
- **Backgrounds:** use the light lockup on paper/light surfaces and the dark lockup on
  ink/dark surfaces. On photography or busy artwork, place the mark on a solid container
  (ink or paper) with the usual clear space.
- **One colour:** use the mono mark/lockup with `currentColor` when the palette is not
  available (single-colour print, terminal output, embeds that force a text colour).
- **App icon:** use the square `icon-app-*` assets for app stores, repository avatars,
  marketplace tiles and favicons; do not put the bare mark on a white circle.
- **Don't:** stretch, rotate, skew or recolour the mark's gradient; don't redraw the frame
  or replace the play triangle with a different symbol; don't place the lockup on a
  same-hue background without a container.

## Licence

The brand assets are released under the same MIT licence as the project. The mark and the
name are used to refer to this project; they do not imply endorsement of forks or derived
products.
