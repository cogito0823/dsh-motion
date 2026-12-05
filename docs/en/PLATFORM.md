# Platform setup · macOS, Linux, Windows

`dsh-motion` runs inside DeepSeek Harness on Node.js 22 or newer. Picture rendering spawns a local
headless Chrome/Chromium and pipes JPEG frames into FFmpeg; audio mixing optionally uses Python and
the `edge` narration provider optionally uses `edge-tts`. This page covers what to install on each
platform, how the plugin discovers the binaries, and how to run offline or inside a restricted
environment.

The supported-version matrix (DSH versions, Node versions, browsers, FFmpeg, platforms) lives in
[COMPATIBILITY.md](../COMPATIBILITY.md). This page is about setting up a working environment.

## Components

| Component | Needed for | Required? | Notes |
|---|---|---|---|
| Node.js ≥ 22 | All tools | Yes | Declared in `engines`. The code uses the global `WebSocket` and `fetch`. |
| DeepSeek Harness | Host | Yes | Install the plugin as a bundle; tools are registered by `lib/index.js`. |
| Chrome or Chromium | Frame previews and rendering | Yes | Discovered automatically; override with `MOTION_CHROME`. A Playwright headless-shell cache is also detected. |
| FFmpeg + FFprobe | Encoding, probing, muxing, SFX | Yes | Must be on `PATH`, or set `MOTION_FFMPEG` / `MOTION_FFPROBE`. |
| A CJK font | Chinese/Japanese/Korean scene text | Recommended | `motion_doctor` scans for one and warns if none is found. Latin-only films can skip it. |
| Python 3 + numpy | Audio mixing (`motion_audio_mix`) | Optional | Without numpy the picture pipeline and review still work; only mixing fails. |
| Python + `edge-tts` | `edge` narration | Optional | Free TTS over the network. macOS can use offline `say` instead. |
| `curl` | Auto music (fallback) | Optional | Used when Node `fetch` is cancelled (for example under a proxy); also honors standard proxy environment variables. |
| A macOS voice | `say` narration | Optional | macOS only; offline. Default voice `Tingting`. |

Install the plugin, enable it, start a session, and run `motion_doctor` before the first project:

```bash
dsh plugin --profile web add dsh-motion
```

Run `motion_doctor` again after changing any external dependency.

## Chrome / Chromium

The plugin launches Chrome itself; no browser window is opened and no screen-recording permission
is requested. Discovery order (first existing executable wins):

1. **`MOTION_CHROME`** — an explicit path to a Chrome/Chromium executable. If the path does not
   exist, discovery falls through to the candidates below.
2. **Playwright browser caches** — headless-shell and Chromium builds are detected without
   importing or installing Playwright:
   - macOS: `~/Library/Caches/ms-playwright`
   - Windows: `%LOCALAPPDATA%\ms-playwright`
   - Linux: `~/.cache/ms-playwright`, `/ms-playwright`

   `chromium_headless_shell-*` builds are preferred over full `chromium-*` builds, newest first.
3. **Well-known install locations:**
   - macOS: `/Applications/Google Chrome.app`, `Chromium.app`, `Google Chrome Canary.app`,
     `Microsoft Edge.app`, `Brave Browser.app`, and `~/Applications/Google Chrome.app` (the same
     browser binaries are located inside each `.app`).
   - Windows: `%PROGRAMFILES%\Google\Chrome\Application\chrome.exe`,
     `%PROGRAMFILES(X86)%\Google\Chrome\Application\chrome.exe`,
     `%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe`.
   - Linux: `/usr/bin/google-chrome`, `/usr/bin/google-chrome-stable`, `/usr/bin/chromium`,
     `/usr/bin/chromium-browser`, `/snap/bin/chromium`,
     `/opt/google/chrome/chrome`.
4. **Names on `PATH`:** `google-chrome`, `google-chrome-stable`, `chromium`,
   `chromium-browser`, `chrome`.

`motion_doctor` reports the resolved path and verifies `<chrome> --version`. If discovery fails it
prints the full candidate list with which paths exist, so you can point `MOTION_CHROME` at the right
file.

### Headless behavior

- A full Chrome binary is launched with `--headless=new`; a headless-shell binary is launched
  directly (it is already headless).
- Launch flags are deterministic/offline-oriented: background networking, component updates,
  default apps, extensions, sync, audio, first-run prompts, and scrollbars are disabled;
  `--force-device-scale-factor=1` fixes the scale; `--no-sandbox`, `--disable-setuid-sandbox`, and
  `--disable-dev-shm-usage` keep it working in containers and CI. `--no-sandbox` disables Chrome's
  OS-level sandbox and is a documented trade-off; scene isolation comes from the runtime network
  enforcement below, not from the sandbox. See [SECURITY.md](../../SECURITY.md).
- **Runtime scene-network enforcement:** before the first scene page loads, the CDP session installs
  `Fetch` request interception limited to the exact origin of that project's temporary static
  server (`http://127.0.0.1:<port>`), plus local schemes (`data:`, `blob:`, `about:`; `file:` is not allowed); other
  loopback hosts/ports and every external request are failed by the browser. Before page scripts
  run, an init script also replaces WebSocket, EventSource, `Worker`/`SharedWorker`,
  `navigator.serviceWorker.register`, WebRTC, WebTransport and `sendBeacon` with throwing stubs, and
  Chrome is launched with `--host-resolver-rules=MAP * ~NOTFOUND` (loopback excluded) so external
  names do not resolve. This applies to previews, renders, and the optional v2 Lemo-demo reference
  path, and it has no opt-out.
- GPU acceleration is disabled by default for determinism (`--disable-gpu`). Write scenes with
  Canvas 2D, DOM, and CSS; do not rely on WebGL.
- Chrome gets a freshly created temporary profile directory (under the OS temp dir) and a random
  DevTools port on `127.0.0.1`. Scene pages are served by a temporary static HTTP server bound to
  `127.0.0.1` with a random port. Both are closed after the render.
- The viewport is set through CDP to the project width/height at device scale factor 1, so the
  captured image is exactly the video resolution.

## FFmpeg / FFprobe

FFmpeg does all encoding and muxing; FFprobe reads container facts for probe/review. Both are
resolved as `MOTION_FFMPEG` / `MOTION_FFPROBE` when set, otherwise as `ffmpeg` / `ffprobe` on
`PATH`. The render pipeline needs standard components: MJPEG decoding, the H.264 encoder
(`libx264`), `yuv420p`, `+faststart`, AAC, the `signalstats` filter (blank-frame detection), and
the `anullsrc` / `adelay` / `amix` filters for sound effects. Distribution and Homebrew builds
normally include all of these.

Typical installs:

```bash
# macOS (Homebrew)
brew install ffmpeg

# Debian / Ubuntu
sudo apt update && sudo apt install ffmpeg

# Fedora (FFmpeg is in RPM Fusion on stock Fedora)
sudo dnf install ffmpeg
```

On Windows, download a build from the official FFmpeg site's recommended binary providers, unzip
it, and add the `bin` directory to `PATH` (or set `MOTION_FFMPEG` and `MOTION_FFPROBE` to the two
`.exe` files). Verify with `ffmpeg -version` and `ffprobe -version`.

## CJK fonts

Scenes use **installed system fonts** — fonts are never bundled and web fonts are not allowed.
`motion_doctor` scans the platform font directories and, on macOS/Linux, also asks
`fc-list :lang=zh` when available:

| Platform | Scanned directories |
|---|---|
| macOS | `/System/Library/Fonts`, `/System/Library/Fonts/Supplemental`, `/Library/Fonts`, `~/Library/Fonts` |
| Windows | `%WINDIR%\Fonts`, `%LOCALAPPDATA%\Microsoft\Windows\Fonts` |
| Linux | `/usr/share/fonts`, `/usr/local/share/fonts`, `~/.fonts`, `~/.local/share/fonts` |

If no CJK font is found, `motion_doctor` adds a warning (and a `ready.fonts: false` entry) but does
not block: the picture pipeline still runs, though Chinese characters in a scene may render as
empty boxes ("tofu"). Install a CJK font before authoring Chinese scenes:

- macOS: PingFang SC / Hiragino Sans GB / Songti SC are built in.
- Windows: Microsoft YaHei / SimSun / DengXian are built in.
- Linux: install Noto Sans CJK, for example `sudo apt install fonts-noto-cjk` (then verify with
  `fc-list :lang=zh | head`).

Use system font stacks in scenes, for example
`"PingFang SC", "Noto Sans CJK SC", "Source Han Sans", "Helvetica Neue", sans-serif`.
Do not reference `http(s)://` fonts; the static audit warns about external assets and the browser
blocks them at render time, because the renderer must work offline.

## Narration TTS

`motion_narrate` reads `narration.json` and synthesises each line. The provider comes from the tool
parameter, then `narration.json`, then the `edge` default. There are two providers: `edge-tts`
(default, network-based, needs Python) and macOS `say` (offline, macOS only).

| | `edge` (default) | `say` (macOS only) |
|---|---|---|
| Availability | Any OS with Python + `edge-tts` | macOS only |
| Network | Required (sends narration lines to the Edge TTS service) | Offline |
| Word timing | Word-level timings from the service | Estimated from audio duration |
| Default voice | `zh-CN-XiaoxiaoNeural` | `Tingting` |
| Rate format | `+0%` / `+10%` / `-5%` | Words per minute, default `230` |
| Extra dependencies | Python package `edge-tts`; uses `ffprobe` to measure the generated audio | Records with `say`, then uses `ffmpeg` to convert the AIFF to a mono 48 kHz MP3; uses `ffprobe` for duration |

Install `edge-tts` in a dedicated virtual environment. The Python resolver checks, in order, the
explicit `python` argument, `MOTION_TTS_PYTHON`, a `.venv-tts` at the package root, the DSH data
directory (`~/.dsh/data/dsh-motion/venv`), and finally `python3`:

```bash
# macOS / Linux
python3 -m venv .venv-tts
.venv-tts/bin/pip install edge-tts numpy

# Windows
python -m venv .venv-tts
.venv-tts\Scripts\pip install edge-tts numpy
```

Set `MOTION_TTS_PYTHON` (or pass the tool's `python` parameter) to that interpreter; the
`MOTION_TTS_PYTHON` route is the portable choice, especially on Windows. A missing `edge-tts`
package produces an explicit install hint. For `edge` with a proxy, put the proxy URL in
`narration.json` under `edge.proxy` (the CLI also accepts `--proxy`); the tool itself has no proxy
parameter. macOS `say` voices are managed in System Settings; check the voice exists with
`say -v Tingting "test"`.

`motion_narrate` caches generated lines under `audio/<provider>/` (keyed by provider/voice/rate/
pitch/volume/text/proxy). Use `force: true` to re-synthesise after changing anything.

## Audio mixing

`motion_audio_mix` runs `scripts/mix.mjs`, which calls `scripts/lib/mix_audio.py`; the helper needs
**Python 3 with numpy**. Python is resolved with the same order as TTS: the tool's `python`
parameter → `MOTION_TTS_PYTHON` → `.venv-tts` → the DSH data venv → `python3`. If numpy is missing,
mixing fails with an explicit error; frame capture, rendering, probing, and review are unaffected.

The mix produces a 48 kHz / 24-bit master WAV normalised to -14 LUFS / -1 dBTP and, when a rendered
MP4 exists (by default `out/final.mp4`), muxes it in as AAC 192 kbit/s with `+faststart`.
Sound-effect placement uses FFmpeg only.

## Offline and proxied environments

The **picture pipeline is local**: Chrome renders local HTML/Canvas, and FFmpeg encodes local
frames. Scene assets (images, textures, fonts) must be local; remote scripts and external asset URLs
are reported by the static audit and blocked at the browser level during rendering. The static audit
is the contract check; the browser session is the enforcement.

The following steps need the network, and each can be avoided:

| Step | Network use | Offline / controlled alternative |
|---|---|---|
| `edge` narration | Sends each narration line to the Edge TTS service | Use `say` on macOS, or skip narration; for edge behind a proxy, set `narration.json` `edge.proxy` |
| `bgm=auto` music | Searches Openverse and downloads a CC0 track | Use `bgm=file` with a file inside the project; or pre-populate `audio/bgm/selection.json` + the track so the snapshot is reused; or let the picker fail over to the deterministic synth pad (`audio/bgm/bed.wav`) |
| Lemo style documents | `motion_library` returns reference URLs (the agent or user may fetch a `STYLE.md`; the optional `v2/bin/video.mjs fetch` also clones the upstream repo and needs `git`) | Use already-cached documents (`~/.cache/dsh-motion/lemo/<slug>/` or `DSH_MOTION_LEMO_CACHE`) or translate the style from the index metadata. Fetched material stays under Lemo's own license — see [NOTICE.md](../../NOTICE.md) |
| Plugin install | npm / DSH plugin registry | Install from a local package archive if the environment allows it |

Notes for proxied setups:

- Auto music uses Node `fetch` first and falls back to `curl` when `fetch` is cancelled; `curl`
  honors the usual `http_proxy` / `https_proxy` / `no_proxy` variables. If neither works, the synth
  pad is still produced.
- The mix CLI has a `--no-network` flag for `bgm=auto`; it is not exposed as a `motion_audio_mix`
  tool parameter. Prefer `bgm=file` for fully offline projects.
- `motion_doctor`, frame capture, rendering, probing, and review never need the network.

## Headless and CI

Rendering is headless on every platform: no display server is required, so Linux CI needs neither
X11/Wayland nor Xvfb. A typical CI job installs Node 22+, Chrome/Chromium, and FFmpeg, then runs:

```bash
npm ci
npm run check
npm run lint
npm run typecheck
npm test
npm run test:coverage
npm run smoke
npm pack --dry-run
```

The test suite covers project validation, the scene audit and its hardening, runtime scene-network
enforcement, frame rendering, short-sample rendering, review, the requirement gate, audio cues, and
music selection. Audio integration tests need Python with numpy; when unavailable locally they skip
with an explicit reason instead of failing. Rendering tests need Chrome and FFmpeg installed. CI
and the release workflow set `MOTION_REQUIRE_INTEGRATION=1`, so a skipped audio integration test
fails the run there.

Render cost is roughly proportional to frames × resolution. For reference, a 450-frame
1920×1080 / 30 fps film rendered in about 33 seconds on an Apple M3 Max, including Chrome startup.
4K and long films take proportionally longer; the renderer is single-process, so very large jobs
should be split into separate projects.

## Permissions and sandboxing

The plugin runs inside the DeepSeek Harness host process and spawns external programs. In a
restricted profile, make sure the host can:

- execute the resolved Chrome/Chromium, `ffmpeg`/`ffprobe`, and (for audio) Python;
- write inside the project directory (`dsh-motion-projects/<slug>/`) and the OS temporary directory
  (Chrome profile, partial files);
- listen on loopback `127.0.0.1` (temporary static server and Chrome DevTools port);
- reach the network only if you use `edge` narration or `bgm=auto` (both optional). Rendering
  itself never needs outbound network for the picture: scene requests are limited to the project's
  own render-server origin and local schemes at the browser level, and the non-HTTP network APIs are
  disabled in the render sandbox.

The plugin writes logs to `$DSH_HOME/logs/motion.log` (default `~/.dsh/logs/motion.log`). It does
not install packages, modify system settings, or request screen-recording/accessibility
permissions; frame capture happens through the Chrome DevTools protocol, not the OS screen APIs.

Windows notes: no administrator rights are needed; quote paths that contain spaces when setting
`MOTION_CHROME` / `MOTION_FFMPEG`; Python's virtual-environment scripts live under
`.venv-tts\Scripts\`, so prefer `MOTION_TTS_PYTHON` over relying on default discovery. WSL is not a
separate configuration: use a Linux Chrome/FFmpeg build inside the WSL distribution and follow the
Linux instructions.

## Environment variables

| Variable | Used by | Effect |
|---|---|---|
| `MOTION_CHROME` | Doctor, previews, rendering | Path to a Chrome/Chromium executable. |
| `MOTION_FFMPEG` | Encoding, probing, SFX, muxing | Path to `ffmpeg`. |
| `MOTION_FFPROBE` | Probing, review, SFX/mux timing | Path to `ffprobe`. |
| `MOTION_TTS_PYTHON` | `edge` narration, audio mixing | Python interpreter with `edge-tts` and/or numpy installed. |
| `DSH_HOME` | Logging, optional music cache | Logs go to `$DSH_HOME/logs/motion.log`; music cache under `$DSH_HOME/cache/dsh-motion/music/`. |
| `DSH_MOTION_LEMO_CACHE` | Optional Lemo reference tooling, `motion_library` local lookups | Cache directory for fetched Lemo style documents (`~/.cache/dsh-motion/lemo` by default). Fetched material keeps Lemo's own license terms. |
| `PATH` | Everything | Used for default `ffmpeg` / `ffprobe` / `chrome` lookup and for `curl`. |

The legacy `MOTION_PROJECTS_HOME` no longer exists; projects live under the session working
directory. See [MIGRATION.md](MIGRATION.md).

## Troubleshooting

`motion_doctor` maps directly to the table below; fix each `ready` entry that is `false`.

| Symptom | Cause | Fix |
|---|---|---|
| `ready.chrome: false`, render fails with “cannot find Chrome/Chromium” | No browser in a standard location | Install Chrome/Chromium or set `MOTION_CHROME` to the executable. |
| `ready.ffmpeg` / `ready.ffprobe: false` | Not on `PATH` | Install FFmpeg or set `MOTION_FFMPEG` / `MOTION_FFPROBE`. |
| `ready.fonts: false`, Chinese text renders as boxes | No CJK font | Install a CJK font (Noto Sans CJK on Linux); re-run `motion_doctor`. |
| Render fails with “width/height must be even” | Custom size is odd | Use even pixel dimensions (H.264 `yuv420p` requires it). |
| `edge` narration fails with “no edge-tts in Python” | Python package missing | Create the venv and `pip install edge-tts numpy`; point `MOTION_TTS_PYTHON` at it. |
| `say` narration fails on Linux/Windows | `say` is macOS-only | Use `--provider edge` or skip narration. |
| Audio mix fails with numpy errors | Python without numpy | Install numpy into the interpreter or set `MOTION_TTS_PYTHON`. |
| `bgm=auto` cannot find music | Offline or no usable CC0 result | The synth pad is the fallback; otherwise use `bgm=file` or pre-place `audio/bgm/selection.json`. |
| Chrome starts but the page stays blank / readiness times out | The scene never sets `window.__ready = true` | Fix the scene: draw the first frame, then set `__ready`. |
| Windows: `MOTION_CHROME` path is ignored | Path with spaces not quoted, or file missing | Quote the full path and confirm the file exists. |

For the requirement gate and scene contract, see [SCHEMA.md](SCHEMA.md) and
[ARCHITECTURE.md](../../ARCHITECTURE.md). For tool behavior and defaults, see [TOOLS.md](TOOLS.md).
