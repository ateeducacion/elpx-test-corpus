// Runs the corpus through a real eXeLearning checkout (its CLI imports, then exports again).
// Opt-in: EXELEARNING_DIR=/path/to/exelearning bun test (that checkout needs `bun install`).
import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { strFromU8 } from 'fflate';

import { type Case, CASES } from '../src/cases.ts';
import { buildAll, type Entry, type HostileEntry } from '../src/corpus.ts';
import { type Project, rng, zip } from '../src/elpx.ts';
import {
  compare,
  type IdeviceSummary,
  openPackage,
  type PageSummary,
  resourcesOf,
  summarize,
  type Summary,
  summaryOf,
} from '../src/summary.ts';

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

// The same for the import of a legacy .elp, undone in the content.xml it gives.
const KNOWN_IMPORT_ISSUES: { why: string; undo: (xml: string) => string }[] = [
  {
    why: 'The CLI writes torre.png.png for the files of galleries and attachments: findAssetUrlForPath (ElpxImporter.ts) adds the extension to an asset id that, outside the browser, already is the file name.',
    undo: (xml) => xml.replace(/(content\/resources\/[^"\\<]*?)(\.\w+)\2(?=")/g, '$1$2'),
  },
];
/** Texts of edge/legacy-elp that do not survive: MultichoiceHandler ignores the feedback of a MultiSelectIdevice. */
const LOST_ON_IMPORT = ['La pintura era cosa del verano: en enero no se menciona.'];

/**
 * A legacy .elp has no fingerprint, because importing it creates new ids. What has to match the model of the
 * case is all the rest: the page tree, the iDevices, their texts and answers, and the files.
 */
function expectImported(c: Entry, input: Uint8Array, output: Uint8Array): void {
  const { project } = (CASES.find((x) => x.id === c.id) as Case).build(rng(c.seed));
  const files = openPackage(output);
  const xml = KNOWN_IMPORT_ISSUES.reduce((s, k) => k.undo(s), strFromU8(files['content.xml'] as Uint8Array));
  const [model, imported] = [summaryOf(project as Project), summarize(zip({ 'content.xml': xml }))];

  const inOrder = (s: Summary, parent = '', depth = 0): [PageSummary, number][] =>
    s.pages.filter((p) => p.parent === parent).flatMap((p) => [[p, depth], ...inOrder(s, p.id, depth + 1)]);
  const outline = (s: Summary) =>
    inOrder(s).map(([p, depth]) => [depth, p.title, p.blocks.map((b) => [b.name, ...b.idevices.map((d) => d.type)])]);
  expect(outline(imported)).toEqual(outline(model));
  expect(imported.metadata).toMatchObject(model.metadata);

  const idevices = (s: Summary): IdeviceSummary[] => inOrder(s).flatMap(([p]) => p.blocks.flatMap((b) => b.idevices));
  const converted = idevices(imported);
  const lost = idevices(model).flatMap(({ html }, i) => {
    const texts = html.split(/<[^>]*>|\n/).filter((t) => t.trim());
    return texts.filter((t) => !`${converted[i]?.html}${converted[i]?.json}`.includes(t));
  });
  expect(lost).toEqual(LOST_ON_IMPORT);

  const [quiz, choice, select, cloze] = converted
    .filter((d) => ['trueorfalse', 'form'].includes(d.type))
    .map((d) => JSON.parse(d.json));
  const right = (form: { questionsData: { answers: [boolean, string][] }[] }) =>
    form.questionsData[0]?.answers.filter(([correct]) => correct).map(([, text]) => text);
  expect(quiz.questionsGame.map((q: { solution: number }) => q.solution)).toEqual([0, 1]);
  expect(right(choice)).toEqual(['Tres']);
  expect(right(select)).toEqual(['Hacer sonar la sirena', 'Limpiar la lente']);
  expect(cloze.questionsData[0].answers).toEqual(['pesquero', 'niebla', 'sirena']);

  const link = /exe-node:([^"]+)/.exec(converted[0]?.html ?? '')?.[1];
  expect(imported.pages.find((p) => p.id === link)?.title).toBe('Comprueba lo aprendido');

  const resources = resourcesOf(zip({ ...files, 'content.xml': xml }));
  const original = openPackage(input);
  expect([resources.missing, resources.unused]).toEqual([[], []]);
  expect(resources.present).toEqual(c.expected.resources.present.map((n) => `content/resources/${n}`));
  for (const n of c.expected.resources.present)
    expect(Buffer.from(files[`content/resources/${n}`] as Uint8Array).equals(original[n] as Uint8Array)).toBe(true);
}

describe.skipIf(!EXE)('eXeLearning round trip', () => {
  const corpus = buildAll();
  const { cases, hostile } = JSON.parse(strFromU8(corpus.get('index.json') as Uint8Array)) as {
    cases: Entry[];
    hostile: HostileEntry[];
  };
  const dir = mkdtempSync(join(tmpdir(), 'elpx-corpus-upstream-'));

  test.each(hostile.map((h) => [h.id, h] as const))(
    '%s',
    (_, h) => {
      const input = join(dir, h.file.replaceAll('/', '_'));
      writeFileSync(input, corpus.get(h.file) as Uint8Array);
      const run = spawnSync('bun', ['run', 'src/cli/index.ts', 'elp:export', input, `${input}.out.elpx`, 'elpx'], {
        cwd: EXE,
        encoding: 'utf8',
      });
      expect(run.status === 0).toBe(h.expected.opens);
    },
    60_000,
  );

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
      if (c.expected.variant === 'legacy') {
        expect(run.status).toBe(0);
        expectImported(c, corpus.get(c.file) as Uint8Array, readFileSync(output));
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
