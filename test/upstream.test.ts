// Runs the corpus through a real eXeLearning checkout (its CLI imports, then exports again).
// Opt-in: EXELEARNING_DIR=/path/to/exelearning bun test (that checkout needs `bun install`).
import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { strFromU8 } from 'fflate';

import { buildAll, type Entry } from '../src/corpus.ts';
import { compare, summarize, type Summary } from '../src/summary.ts';

const EXE = process.env.EXELEARNING_DIR;

// Known eXeLearning issues (verified on v4.0.6), undone before comparing so the test still catches anything
// new. Remove an entry once upstream fixes it.
const KNOWN_UPSTREAM_ISSUES: { why: string; undo: (original: Summary, resaved: Summary) => Summary }[] = [
  {
    why: 'exelearning#2864: the importer does not read back pp_keywords, pp_category, pp_customStyles, pp_licenseUrl or pp_exelearning_version.',
    undo: (original, resaved) => {
      const keys = ['pp_keywords', 'pp_category', 'pp_customStyles', 'pp_licenseUrl', 'pp_exelearning_version'];
      const restored = Object.fromEntries(
        keys.filter((k) => k in original.metadata).map((k) => [k, original.metadata[k] as string]),
      );
      return { ...resaved, metadata: { ...resaved.metadata, ...restored } };
    },
  },
];

describe.skipIf(!EXE)('eXeLearning round trip', () => {
  const corpus = buildAll();
  const { cases } = JSON.parse(strFromU8(corpus.get('index.json') as Uint8Array)) as { cases: Entry[] };
  const dir = mkdtempSync(join(tmpdir(), 'elpx-corpus-upstream-'));

  test.each(cases.map((c) => [c.id, c] as const))(
    '%s',
    (_, c) => {
      const input = join(dir, c.file.replaceAll('/', '_'));
      const output = `${input}.out.elpx`;
      writeFileSync(input, corpus.get(c.file) as Uint8Array);
      const run = spawnSync('bun', ['run', 'src/cli/index.ts', 'elp:export', input, output, 'elpx'], {
        cwd: EXE,
        encoding: 'utf8',
      });
      const log = `${run.stdout}${run.stderr}`;

      if (!c.expected.opens) {
        expect(run.status).not.toBe(0);
        return;
      }
      // Imported. Export can still refuse what it would write (an empty project has no pages to write).
      if (run.status !== 0) {
        expect(log).not.toMatch(/Unable to open|invalid zip|XML parsing|tag mismatch/i);
        return;
      }
      // Saving again in eXeLearning must not change content, metadata or navigation.
      if (c.expected.fingerprint && c.category === 'valid') {
        const original = summarize(corpus.get(c.file) as Uint8Array);
        const resaved = KNOWN_UPSTREAM_ISSUES.reduce((s, k) => k.undo(original, s), summarize(readFileSync(output)));
        expect(compare(original, resaved)).toEqual([]);
      }
    },
    60_000,
  );
});
