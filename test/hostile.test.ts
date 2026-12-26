import { describe, expect, test } from 'bun:test';

import { strFromU8, unzipSync } from 'fflate';

import { CASES, PAIRS } from '../src/cases.ts';
import { rng } from '../src/elpx.ts';
import { HOSTILE } from '../src/hostile.ts';
import { corpusPath, loadEntryNames, loadIndex, openPackage, readCorpusFile, summarize } from '../src/index.ts';

const { hostile } = loadIndex();
const bytesOf = (name: string): Uint8Array => readCorpusFile(`hostile/${name}.elpx`);

/** The central directory: what a reader knows of each entry before extracting it. */
function directory(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const entries = new Map<string, { size: number; packed: number; madeOn: number; mode: number }>();
  let at = view.getUint32(bytes.length - 6, true);
  while (view.getUint32(at, true) === 0x02014b50) {
    const name = view.getUint16(at + 28, true);
    entries.set(strFromU8(bytes.subarray(at + 46, at + 46 + name)), {
      madeOn: view.getUint8(at + 5),
      packed: view.getUint32(at + 20, true),
      size: view.getUint32(at + 24, true),
      mode: view.getUint32(at + 38, true) >>> 16,
    });
    at += 46 + name + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return entries;
}
const entryOf = (name: string, path: string) => directory(bytesOf(name)).get(path)!;

test('ids and seeds are unique in the whole corpus', () => {
  const all = [...CASES, ...HOSTILE];
  expect(new Set(all.map((x) => x.seed)).size).toBe(all.length);
  expect(new Set([...all, ...PAIRS].map((x) => x.id)).size).toBe(all.length + PAIRS.length);
  expect(HOSTILE.every((h) => h.id.startsWith('hostile/') && h.seed > 3000)).toBe(true);
});

test.each(HOSTILE.map((h) => [h.id, h] as const))('%s carries a whole project, so only its defect is wrong', (_, h) => {
  const s = summarize(h.build(rng(h.seed)));
  expect(s.metadata.pp_title).toBe('Minimal project');
  expect(s.pages.length).toBe(1);
});

describe('hostile packages have the defect they claim', () => {
  test('server-script and server-config have the file, which harms nobody', () => {
    expect(strFromU8(unzipSync(bytesOf('server-script'))['libs/shell.php']!)).toBe('<?php echo "elpx-test-corpus";\n');
    expect(Object.keys(unzipSync(bytesOf('server-config')))).toContain('content/resources/.htaccess');
  });
  test('deep-path has 21 folders', () =>
    expect(Math.max(...[...directory(bytesOf('deep-path')).keys()].map((n) => n.split('/').length - 1))).toBe(21));
  test('symlink is a link of Unix that points outside', () => {
    const link = entryOf('symlink', 'content/resources/link.txt');
    expect([link.madeOn, link.mode & 0o170000]).toEqual([3, 0o120000]);
    expect(strFromU8(unzipSync(bytesOf('symlink'))['content/resources/link.txt']!)).toStartWith('../../../../');
  });
  test('compression-bomb is 500 times larger, and says so', () => {
    const { size } = entryOf('compression-bomb', 'content/resources/zeros.txt');
    expect(size).toBe(64 * 1024 * 1024);
    expect(size / bytesOf('compression-bomb').length).toBeGreaterThan(500);
  });
  test('false-size says 10 bytes and inflates to 32 MB', () => {
    const bytes = bytesOf('false-size');
    const { size, packed } = entryOf('false-size', 'content/resources/zeros.txt');
    expect(size).toBe(10);
    const start = Buffer.from(bytes).indexOf('content/resources/zeros.txt') + 'content/resources/zeros.txt'.length;
    expect(Bun.inflateSync(bytes.slice(start, start + packed)).length).toBe(32 * 1024 * 1024);
  });
});

test('every reason to refuse is documented', async () => {
  const docs = await Bun.file(corpusPath('../docs/expected-results.md')).text();
  const reasons = [...hostile.map((h) => h.expected.refuse), ...loadEntryNames().names.map((n) => n.refuse)];
  for (const reason of new Set(reasons)) if (reason) expect(docs).toContain(`| \`${reason}\``);
});

test('entry-names.json has each name once, and openPackage agrees on what climbs out', () => {
  const { schemaVersion, names } = loadEntryNames();
  expect(schemaVersion).toBe(1);
  expect(new Set(names.map((n) => n.name)).size).toBe(names.length);
  for (const id of ['zip-slip', 'windows-path-escape', 'absolute-path'])
    expect(() => openPackage(readCorpusFile(`invalid/${id}.elpx`))).toThrow(/Unsafe/);
});
