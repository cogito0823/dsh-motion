# Market listing

`cogito0823__dsh-motion.yml` is the submission payload for the community plugin index
([awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)) — the list that
DeepSeek Harness shows under **Plugins → Discover**.

## Update procedure

1. Copy the file to `awesome-dsh-plugin/data/plugins/cogito0823__dsh-motion.yml` (open an external
   PR; the maintainer of this repository opens it).
2. Change only this entry. Do not edit the generated READMEs in that repository; they are rebuilt
   from `data/plugins/` after merge.
3. CI in that repository validates the shape: filename must match the `url` slug
   (`owner__repo.yml`), `url` must be a `https://github.com/owner/repo` link, `category` must be a
   valid value, and `description.en` must be present, non-empty, and a single line. A description
   contains `: ` (colon + space) must stay quoted in YAML.
4. The maintainer reads the target repository and checks that the description is accurate — so
   re-check it against the code before submitting.

## Current entry

The entry describes the current feature set, not the old Manim-era product:

- **Eleven `motion_*` tools:** `motion_doctor`, `motion_library`, `motion_brief_questions`,
  `motion_brief_approve`, `motion_approvals`, `motion_html_frames`, `motion_html_render`,
  `motion_narrate`, `motion_audio_mix`, `motion_review`, `motion_probe`.
- **v4 HTML/Canvas pipeline:** the agent writes the animation as code; the plugin previews frames,
  renders one H.264 MP4 through headless Chrome + FFmpeg, adds optional narration/music, and
  reviews the result. No text-to-video model, no template or demo gallery.
- **Requirement gate:** the relevant questions are put to the user and approved before previews
  or renders run.
- **Local and deterministic:** no npm runtime dependencies, no hosted render service; scene
  network is restricted to the project's own render-server origin and local schemes.

The optional `icon` field points at the 180×180 app-icon PNG from `assets/brand/` (GitHub-hosted raster, as the upstream index requires); the square gradient tile is designed for that card. Both descriptions are one sentence, end with a period, and use the same claims as the root
[README.md](../README.md). The live listing on the community site may lag this file until the
update PR is merged upstream.
