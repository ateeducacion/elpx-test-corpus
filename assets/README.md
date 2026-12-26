# Assets

Media, artwork and the offline player used by the corpus. These files are committed, so the corpus stays
reproducible whatever FFmpeg is installed; never regenerate them for a published case.

## clip.mp4

Two seconds of FFmpeg's `testsrc2` pattern with a 440 Hz tone: H.264 426×240 at 25 fps and AAC, encoded
wastefully on purpose (`-preset ultrafast -crf 16`) so that an optimizer has something to save.
Generated with FFmpeg 9.1; no third-party content.

```bash
ffmpeg -f lavfi -i "testsrc2=size=426x240:rate=25" -f lavfi -i "sine=frequency=440:sample_rate=44100" -t 2 \
  -c:v libx264 -preset ultrafast -crf 16 -pix_fmt yuv420p -c:a aac -b:a 128k -movflags +faststart \
  -map_metadata -1 -fflags +bitexact -flags:v +bitexact -flags:a +bitexact clip.mp4
```

## clip.webm

The same pattern and tone in WebM: VP9 320×180 at 25 fps and Opus. Generated with FFmpeg 9.1; no third-party content.

```bash
ffmpeg -f lavfi -i "testsrc2=size=320x180:rate=25" -f lavfi -i "sine=frequency=440:sample_rate=48000" -t 2 \
  -c:v libvpx-vp9 -b:v 60k -cpu-used 4 -pix_fmt yuv420p -c:a libopus -b:a 32k \
  -map_metadata -1 -fflags +bitexact -flags:v +bitexact -flags:a +bitexact clip.webm
```

## tone.mp3

One second of a 440 Hz tone: MPEG-1 Layer III, mono, 44.1 kHz at 32 kbit/s, with no ID3 tag and no Xing header.
It is for `valid/lightbox-media`: the lightbox of eXeLearning plays only `.mp3` as sound, and an MP3 encoder does
not fit in a few lines of JS as the WAV writer does. Generated with FFmpeg 9.1; no third-party content.

```bash
ffmpeg -f lavfi -i "sine=frequency=440:sample_rate=44100" -t 1 -c:a libmp3lame -b:a 32k -ac 1 \
  -map_metadata -1 -fflags +bitexact -flags:a +bitexact -id3v2_version 0 -write_xing 0 tone.mp3
```

## Signal Studio

`studio.css` and `studio-poster.svg` are original artwork for `valid/preview-isolation`.
Change the five properties at the top of the stylesheet to customise the palette.
The two tones use the existing WAV generator. The film is an external YouTube embed.

`studio-player.zip` holds the three published pages; the generator adds the XML, theme and media separately.

## Published pages (`*-player.zip`)

Platforms such as Moodle play the HTML shipped inside an ELPX, and the editor imports the project from
`content.xml`. A case that has to work in both carries what the exporter of eXeLearning 4.0.6 adds: pages,
iDevice runtimes, libraries and licences. To rebuild one, run `bun ci --ignore-scripts` and
`bun run build:all` in a checkout of that release, then from the corpus root

```sh
export EXELEARNING_DIR=/path/to/exelearning
bun scripts/player.ts valid/preview-isolation assets/studio-player.zip
bun scripts/player.ts valid/script-isolation assets/script-isolation-player.zip
bun scripts/player.ts valid/all-idevices assets/all-idevices-player.zip
bun scripts/player.ts valid/small-export assets/small-export-player.zip
bun run generate
```

## Isolation probe

`isolation-probe.js` is the script of `valid/script-isolation`. It is read-only: it asks the browser whether the
page can reach the platform that shows it and writes “reachable” or “blocked”. It never shows, stores or sends a
value. Automated tests can read `data-verdict` on `#isolation-probe` (`isolated`, `exposed`, `not embedded` or
`not run`), and the cells marked `data-check` and `data-way`.

| How the platform embeds the page             | Verdict    |
| -------------------------------------------- | ---------- |
| `sandbox="allow-scripts"` (opaque origin)    | `isolated` |
| no `sandbox`, or it adds `allow-same-origin` | `exposed`  |
| `sandbox` without `allow-scripts`            | `not run`  |

## Weather lab

`all-idevices.json` has one iDevice of each type of eXeLearning 4.0.6, for `valid/all-idevices`, grouped by the
category eXeLearning gives them. Each one was written for the corpus and then opened and saved in the editor of
4.0.6, so its shape is the editor's own. Four things were changed afterwards:

- `{{id}}` stands for the id of the iDevice, also inside the game data.
- The data that eXeLearning encrypts is stored readable in `data`; the generator encrypts it in place of `{{data}}`.
- The `blob:` and `asset:` addresses that some editors save in the game data, which only mean something in that
  session, are the path of the file again.
- The magnifier keeps a path of the editor with its version: it says `v4.0.6`, as a release does.

The progress report lists the pages and ids of the whole package, and the source file download its title and
licence. If any of those change, save both again in the editor.

`weather/` is original artwork: eleven SVG files and a low-poly raindrop (`raindrop.glb`), made by script. The GeoGebra
page loads material [VgHhQXCC](https://www.geogebra.org/m/VgHhQXCC), eXeLearning's own example, from geogebra.org;
the external website page loads example.org. Everything else works offline.
