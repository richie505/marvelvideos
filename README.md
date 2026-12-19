# Marvel comic explainer pipeline

Panel-by-panel comic explainer videos: every line of narration gets its own panel,
filling a 1920x1080 frame, switched on the exact word the narration reaches it.

## Steps

1. **Pages** – screen-record yourself paging through the issue in the Marvel app
   (full screen, single-page view, ~2 seconds per page), then:
   `python3 tools/pages_from_recording.py recording.mp4 pages/<project> --debug`
   Check `_contact.jpg` for order and missing pages. (Or drop screenshots in `pages/<project>/` as `01.png`, `02.png`, ...)
2. **Panels** – `python3 tools/extract_panels.py pages/<project> panels/<project> --debug`
   Check the `_debug_*.jpg` previews; fix any odd crop by hand.
3. **Beats** – write `projects/<project>.beats.txt`: one line per shot, `panel | motion | narration`.
   Motions: `cut`, `push`, `pull`, `pan`, `hold`, `auto`. `[tags]` are Eleven v3 delivery tags.
   A blank line = new paragraph (short breath).
4. **Voice + timings** –
   `ELEVENLABS_API_KEY=... python3 tools/make_voice.py projects/<project>.beats.txt panels/<project> video/public/<project> --voice <voice_id>`
   (`--dry-run` gives silent audio with estimated timings, to preview the edit for free.)
   Optional: put a music track at `video/public/<project>/music.mp3`.
5. **Render** – in `video/`:
   `npx remotion render src/index.ts ComicVideo out/<project>.mp4 --props='{"project":"<project>","music":"music.mp3","musicVolume":0.1,"maxUpscale":2.2}'`
   or preview with `npm run studio`.

`maxUpscale`: a panel that would need enlarging more than this to fill the frame is shown whole
over a blurred copy of itself instead, so it never looks soft.
