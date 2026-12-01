# Assets

Media the generator cannot write in pure JavaScript. These files are committed, so the corpus stays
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
