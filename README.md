# elpx-test-corpus

[![CI](https://github.com/ateeducacion/elpx-test-corpus/actions/workflows/ci.yml/badge.svg)](https://github.com/ateeducacion/elpx-test-corpus/actions/workflows/ci.yml)
[![Verified with eXeLearning](https://img.shields.io/badge/dynamic/regex?url=https%3A%2F%2Fraw.githubusercontent.com%2Fateeducacion%2Felpx-test-corpus%2Fmain%2F.github%2Fworkflows%2Fci.yml&search=%27%28v%5Cd%5B%5Cd.%5D%2A%29%27&replace=%241&label=verified%20with%20eXeLearning)](https://github.com/ateeducacion/elpx-test-corpus/blob/main/test/upstream.test.ts)
[![Weekly run against eXeLearning main](https://img.shields.io/github/actions/workflow/status/ateeducacion/elpx-test-corpus/ci.yml?event=schedule&label=eXeLearning%20main%20%28weekly%29)](https://github.com/ateeducacion/elpx-test-corpus/actions/workflows/ci.yml?query=event%3Aschedule)
[![Cases](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fateeducacion%2Felpx-test-corpus%2Fmain%2Fcorpus%2Findex.json&query=%24.cases.length&label=cases&color=blue)](corpus/README.md)
[![Coverage](https://codecov.io/gh/ateeducacion/elpx-test-corpus/graph/badge.svg)](https://codecov.io/gh/ateeducacion/elpx-test-corpus)
[![Release](https://img.shields.io/github/v/release/ateeducacion/elpx-test-corpus)](https://github.com/ateeducacion/elpx-test-corpus/releases/latest)

A shared set of [eXeLearning](https://github.com/exelearning/exelearning) projects (`.elpx`) for testing
the tools that read, write and transform them: valid files, invalid files and edge cases, each with its
expected results. Every file is generated from a seed and is byte-for-byte reproducible.

**[Browse the cases →](corpus/README.md)**

## Why

The `.elpx` tools each had their own fixtures. One corpus lets them all agree on what a package is,
and check that they do not break each other's work. For example, optimizing a project's images and
videos must never change its questions, answers, educational metadata or navigation.

| Tool                                                                           | Uses the corpus to                                   |
| ------------------------------------------------------------------------------ | ---------------------------------------------------- |
| [elpx-sample-generator](https://github.com/ateeducacion/elpx-sample-generator) | compare its output with known-good packages          |
| [h5p2elpx](https://github.com/ateeducacion/h5p2elpx)                           | check that converted projects open and validate      |
| [elpx-optimizer](https://github.com/ateeducacion/elpx-optimizer)               | prove that optimizing keeps the semantic fingerprint |
| [elpx-validator](https://github.com/ateeducacion/elpx-validator)               | report exactly the expected errors and warnings      |
| [elpx-diff](https://github.com/ateeducacion/elpx-diff)                         | find no differences where the fingerprint is equal   |
| [eXeLearning](https://github.com/exelearning/exelearning) and its integrations | import, re-save and export real-world shapes         |

## What is in it

- **`valid/`** — what eXeLearning 4 writes: page trees, full metadata, quizzes and games in each storage
  pattern (JSON, plain and XOR-obfuscated DataGame, interactive video), mixed media, visibility settings,
  a local video, LOMLOE curriculum declarations (the `lomloe` iDevice, Canary Islands dataset), a 3.0-era
  package and seeded random courses up to 200 pages; formulas in LaTeX (with and without MathJax) and MathML,
  Mermaid diagrams, subtitled video, embedded PDFs, files to download, and videos and activities of other
  sites, each in a different style of eXeLearning; video inside iDevices: the embed codes the video sites
  give today, an interactive video and six question games on YouTube and Mediateca videos, a 360° viewer
  with video hotspots, and links that open media in the lightbox. Three are for trying a platform by hand: Signal Studio
  (`preview-isolation`), a probe of what a package's scripts can reach (`script-isolation`) and one page for
  each iDevice, 35 of them graded, to try SCORM (`all-idevices`). `graded-idevices` has only those 35, in 100 KB.
- **`edge/`** — opens, but stresses readers and writers: `]]>` in content, malformed `jsonProperties`,
  missing, unused, duplicated and case-colliding resources, Unicode file names, short-form references,
  orphan pages, empty projects, unknown iDevice types, wrapped and nested ZIPs, an eXeLearning 2.x `.elp`;
  curriculum declarations with a malformed code, a stale text, a summary out of step, broken selections or
  nothing selected; formulas and diagrams with mistakes, `.srt` subtitles, files without extension, empty or of
  another type, broken links, a small web app, embeds with scripts, `http://` content and text pasted from Word.
- **`invalid/`** — must be reported: not a ZIP, truncated, no `content.xml`, malformed XML, missing
  required elements, duplicate ids, zip-slip paths, ambiguous nested packages, a password, a wrong CRC, a
  repeated `content.xml`, an external entity, a forbidden character, a wrong encoding, a cycle of pages.
- **`pairs/`** — a case and a variant with one known change: a flipped answer (plain and inside an
  XOR-obfuscated game), a reworded question, a teacher-only block exposed, pages moved or reordered, a
  changed license, a declared criterio removed or marked partial; and changes that must _not_ count: a repacked ZIP, a recompressed image, a renamed file.

- **`hostile/`** — packages that a platform which extracts and serves them must refuse, although eXeLearning opens
  them: a server script, a server configuration file, a symbolic link, 21 folders, a compression bomb and a false
  size. `corpus/entry-names.json` has the file names to accept and to refuse. [Details →](docs/expected-results.md#hostile-packages)

Expected results for every file are in [`corpus/index.json`](corpus/index.json):
whether eXeLearning opens it, counts, resources (present, referenced, missing, unused), diagnostic codes,
and a **semantic fingerprint** of its content. [Format and codes →](docs/expected-results.md)

The `valid` cases are checked against eXeLearning itself: imported and re-saved by its CLI, they keep the
same fingerprint.

## Use it

Any language: download the corpus from a [release](https://github.com/ateeducacion/elpx-test-corpus/releases)
or add the repository as a git submodule, then read `corpus/index.json`.

With Bun or Node:

```bash
npm install --save-dev elpx-test-corpus                   # from npm, once a release is published there
bun add -d github:ateeducacion/elpx-test-corpus#v0.6.1    # from this repository, at a tag
```

```ts
import { fingerprint, loadIndex, readCorpusFile, summarize } from 'elpx-test-corpus';

const { cases, pairs } = loadIndex();

// A transformation keeps what learners and teachers see.
for (const c of cases.filter((c) => c.expected.fingerprint)) {
  const output = await myTool(readCorpusFile(c.file));
  expect(fingerprint(summarize(output))).toBe(c.expected.fingerprint);
}

// A comparison reports a change exactly when there is one.
for (const p of pairs) {
  expect(myDiff(readCorpusFile(p.base), readCorpusFile(p.file)).hasChanges).toBe(!p.expected.equal);
}
```

A platform that extracts packages has two more lists: `loadIndex().hostile` and `loadEntryNames().names`.

From the command line:

```bash
bunx elpx-corpus compare original.elpx optimized.elpx   # exit 1 and a list of changes if content differs
bunx elpx-corpus summary course.elpx                    # semantic summary and fingerprint
```

## Develop

```bash
bun install
bun run generate      # rebuild corpus/ from src/cases.ts
bun run check         # lint, types, corpus up to date, tests
EXELEARNING_DIR=../exelearning bun run test:upstream   # round trip through a real eXeLearning checkout
```

To add a case, append it to `src/cases.ts` with a new seed and run `bun run generate`.
See [AGENTS.md](AGENTS.md) for the rules.

## License

AGPL-3.0-or-later. `content.dtd` is eXeLearning's, under the same license. Made by the Área de Tecnología
Educativa of the Government of the Canary Islands.
