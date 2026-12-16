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

## Signal Studio

`studio.css` and `studio-poster.svg` are original artwork for `valid/preview-isolation`.
Change the five properties at the top of the stylesheet to customise the palette.
The two tones use the existing WAV generator. The film is an external YouTube embed.

Moodle plays the HTML shipped inside an ELPX. The editor imports the project from
`content.xml`. To exercise both paths, `studio-player.zip` contains the three pages,
iDevice runtimes and libraries exported by [eXeLearning 4.0.6](https://github.com/exelearning/exelearning/tree/v4.0.6).
The files retain their original licence notices. The ZIP also includes the eXeLearning,
jQuery and Bootstrap licences. The generator adds the XML, theme and media separately.

To reproduce the player, set `EXELEARNING_DIR` to an absolute path to that release.
Run `bun ci --ignore-scripts` and `bun run bundle:vendor` there, then from the corpus root run

```sh
export EXELEARNING_DIR
project="$PWD/corpus/valid/preview-isolation.elpx"
output="$PWD/studio-export.elpx"
(cd "$EXELEARNING_DIR" && bun run src/cli/index.ts elp:export "$project" "$output" elpx)
bun -e '
import { readFileSync, writeFileSync } from "node:fs";
import { unzipSync } from "fflate";
import { zip } from "./src/elpx.ts";

const files = unzipSync(readFileSync("studio-export.elpx"));
const exe = process.env.EXELEARNING_DIR;
files["libs/LICENSE.txt"] = readFileSync(`${exe}/LICENSE`);
files["libs/jquery/LICENSE.txt"] = readFileSync(`${exe}/node_modules/jquery/LICENSE.txt`);
files["libs/bootstrap/LICENSE.txt"] = readFileSync(`${exe}/node_modules/bootstrap/LICENSE`);
const names = Object.keys(files).sort().filter(k => !/^(theme\/|content\/resources\/|content\.)/.test(k));
writeFileSync("assets/studio-player.zip", zip(Object.fromEntries(names.map(k => [k, files[k]]))));
'
bun run generate
```

Only the player ZIP belongs in `assets/`. The intermediate `studio-export.elpx` is temporary.
