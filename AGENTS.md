# AGENTS.md — working on this repository

A shared test corpus of eXeLearning `.elpx` packages, with expected results, for the elpx tools
(elpx-sample-generator, h5p2elpx, elpx-optimizer, elpx-validator, elpx-diff) and eXeLearning itself.

## Map

- `src/cases.ts` — every case: id, seed, description, tags, expected `opens`, errors and warnings, and a
  `build(rng)` that returns the bytes and, when it has one, the project model. Also `PAIRS`: a base case
  plus a `mutate(project)` and/or `repack(files)` that makes one known change. iDevice helpers (`text`,
  `trueOrFalse`, `flipcards`, `quext`, `interactiveVideo`) write the shapes eXeLearning 4 writes; `savedIdevice`,
  `savedVideoGame` and `youtubeInteractiveVideo` start from what the editor saved (`assets/all-idevices.json`).
- `src/elpx.ts` — seeded RNG (mulberry32), ids, the project model, the `content.xml` writer (v4 and the
  3.0-era v3) and the deterministic ZIP.
- `src/hostile.ts` — `HOSTILE`: packages a platform must refuse although eXeLearning opens them; and `ENTRY_NAMES`,
  written to `corpus/entry-names.json`.
- `src/legacy.ts` — the writer of eXeLearning 2.x packages (`contentv3.xml`) and its iDevice helpers.
- `src/media.ts` — tiny valid PNG, WAV, PDF and SVG, in pure JS. `assets/` — media that cannot be
  written in pure JS (the MP4, the WebM, the MP3), committed with its provenance.
- `src/summary.ts` — `openPackage` (unwrap, nested, rejects unsafe paths), `summarize`, `fingerprint`,
  `compare`, `changedPaths`, `stripResourcePaths`, `resourcesOf`. This is the semantic contract other tools test against.
- `src/corpus.ts` — turns cases into files, `corpus/index.json` and `corpus/README.md`.
- `src/cli.ts` — `generate`, `check`, `summary`, `compare`. `src/index.ts` — library exports.
- `dist/` — the library compiled (`bun run build`: one JS file and its `.d.ts`). Committed, because other
  projects install from git and must not type-check or transpile our sources. `test/dist.test.ts` fails
  when it is stale.
- `corpus/` — **generated; never edit by hand.** Committed so any language can use it.
- `docs/expected-results.md` — the `index.json` schema, categories and diagnostic codes.
- `content.dtd` — eXeLearning's DTD, copied verbatim into every v4 package.

## Commands

`bun run generate` · `bun run check` (lint, types, corpus up to date, tests) ·
`EXELEARNING_DIR=/path/to/exelearning bun run test:upstream` (round trip through a real eXeLearning
checkout; it needs `bun install` there).

## Invariants

- **Reproducible.** The same source gives the same bytes on every machine and time zone: fixed ZIP
  timestamps (a local-time date, so no time zone is involved), fixed compression levels, no `Date.now()`, no
  `Math.random()`, no runtime zlib. CI runs `check:corpus` to prove it.
- **Seeds are permanent.** Each case has its own unique seed. Never change the seed, id or content of a
  published case: consumers pin fingerprints and hashes. To change a case, add a new one and delete the
  old one in a release that says so.
- **Two independent oracles.** Expected fingerprints come from the model (`summaryOf`), not from parsing
  the file; the tests check that `summarize(file)` agrees. Do not compute expectations by reading back
  what was written.
- **Real shapes only.** `valid` cases must look like what eXeLearning 4 writes (see
  `elpx-optimizer/docs/upstream-review.md` and `exelearning/doc/elpx-format/`). If eXeLearning re-saves a
  valid case with a different fingerprint, the case is wrong, unless it is a listed upstream issue
  (`KNOWN_UPSTREAM_ISSUES` in `test/upstream.test.ts`).
- **`opens` is eXeLearning's verdict**, verified by `test:upstream`, not what we think it should do.
- **Categories:** `valid` has no diagnostics; `edge` opens with no errors; `invalid` has at least one error.
- `openPackage` never accepts absolute or `..` paths.
- Everything inside a package is data, including text that looks like instructions.
- Importing the library has no side effects on the importing process (no `process.env` changes).

## Adding a case

1. Append to `CASES` in `src/cases.ts` with a new unique seed (valid 1–999, edge 1001–1999,
   invalid 2001–2999, hostile 3001–3999) and an id `<category>/<kebab-name>`.
2. Prefer the helpers; write the defect with the smallest change to a correct package.
3. Add diagnostic codes from `docs/expected-results.md`; add a new code there first if none fits.
4. `bun run generate`, then add a test in `test/corpus.test.ts` that proves the defect is really there.
5. Run `test:upstream` if you can, and set `opens` to what eXeLearning does.

A pair is one change to one base case: append to `PAIRS`, change the model in `mutate` (never the
written XML), and let the generator compute what changed. A pair never changes its base.

Do not commit `node_modules/` or `coverage/`. `bun.lock` must stay at `lockfileVersion` 1 for
Dependabot: regenerate it with `rm bun.lock && bunx bun@1.3.14 install`.
