import { describe, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { strFromU8, strToU8, unzipSync } from 'fflate';

import { CASES, PAIRS, xor146 } from '../src/cases.ts';
import { buildAll, type Entry, type PairEntry } from '../src/corpus.ts';
import { zip } from '../src/elpx.ts';
import {
  changedPaths,
  compare,
  fingerprint,
  openPackage,
  parseContentXml,
  resourcesOf,
  stripResourcePaths,
  summarize,
} from '../src/summary.ts';

const corpus = buildAll();
const index = JSON.parse(strFromU8(corpus.get('index.json') as Uint8Array)) as { cases: Entry[]; pairs: PairEntry[] };
const bytesOf = (id: string): Uint8Array =>
  corpus.get((index.cases.find((c) => c.id === id) as Entry).file) as Uint8Array;

test('ids are unique and seeds are unique', () => {
  expect(new Set(CASES.map((c) => c.id)).size).toBe(CASES.length);
  expect(new Set(CASES.map((c) => c.seed)).size).toBe(CASES.length);
  expect(new Set(PAIRS.map((p) => p.id)).size).toBe(PAIRS.length);
});

test('generation is deterministic', () => {
  const again = buildAll();
  for (const [name, bytes] of corpus) expect(Buffer.from(again.get(name) as Uint8Array).equals(bytes)).toBe(true);
});

describe.each(index.cases.map((c) => [c.id, c] as const))('%s', (_, c) => {
  const bytes = corpus.get(c.file) as Uint8Array;
  const e = c.expected;

  test('category matches its expectations', () => {
    if (c.category === 'valid') expect([e.opens, e.errors, e.warnings]).toEqual([true, [], []]);
    if (c.category === 'edge') expect([e.opens, e.errors.length]).toEqual([true, 0]);
    if (c.category === 'invalid') expect(e.errors.length).toBeGreaterThan(0);
  });

  if (e.fingerprint) {
    test('resources read back from the package match the model', () => expect(resourcesOf(bytes)).toEqual(e.resources));
  }

  // The independent check: the summary parsed back from the written bytes equals the one computed from the model.
  if (e.fingerprint) {
    test('parsed summary matches the model', () => {
      const s = summarize(bytes);
      expect(fingerprint(s)).toBe(e.fingerprint as string);
      expect(s.pages.length).toBe(e.pages);
      expect(s.pages.flatMap((p) => p.blocks.flatMap((b) => b.idevices)).length).toBe(e.idevices);
    });
  }
});

describe('invalid cases fail for the stated reason', () => {
  test('not-a-zip and truncated-zip are not ZIPs', () => {
    expect(() => unzipSync(bytesOf('invalid/not-a-zip'))).toThrow();
    expect(() => unzipSync(bytesOf('invalid/truncated-zip'))).toThrow();
  });
  test('malformed-xml is not well-formed', () => {
    const files = openPackage(bytesOf('invalid/malformed-xml'));
    expect(() => parseContentXml(strFromU8(files['content.xml'] as Uint8Array))).toThrow(/XML parsing error/);
  });
  test('zip-slip has an entry climbing out, and openPackage refuses it', () => {
    expect(Object.keys(unzipSync(bytesOf('invalid/zip-slip')))).toContain('../../evil.txt');
    expect(() => openPackage(bytesOf('invalid/zip-slip'))).toThrow(/Unsafe/);
  });
  test('multiple-nested-packages is ambiguous', () => {
    expect(() => openPackage(bytesOf('invalid/multiple-nested-packages'))).toThrow(/More than one/);
  });
  test('missing-page-id has no odePageId', () => {
    expect(strFromU8(openPackage(bytesOf('invalid/missing-page-id'))['content.xml'] as Uint8Array)).not.toContain(
      '<odePageId>',
    );
  });
});

describe('edge cases are what they claim', () => {
  test('cdata-terminator survives the CDATA split', () => {
    const xml = strFromU8(openPackage(bytesOf('edge/cdata-terminator'))['content.xml'] as Uint8Array);
    expect(xml).toContain(']]]]><![CDATA[>');
    expect(JSON.stringify(summarize(bytesOf('edge/cdata-terminator')))).toContain('/* ]]> */');
  });
  test('malformed-json-properties holds invalid JSON', () => {
    const d = summarize(bytesOf('edge/malformed-json-properties')).pages[0]?.blocks[0]?.idevices[0];
    expect(() => JSON.parse(d?.json ?? '')).toThrow();
  });
  test('quext answers are only visible after decrypting', () => {
    const html = summarize(bytesOf('valid/game-quext-encrypted')).pages[0]?.blocks[0]?.idevices[0]?.html ?? '';
    expect(html).not.toContain('Mars');
    const payload = /quext-DataGame js-hidden">([^<]+)</.exec(html)?.[1] ?? '';
    expect(JSON.parse(xor146(unescape(payload))).questionsGame[0].options).toContain('Mars');
  });
  test('v3 has entity-escaped content and no CDATA', () => {
    const xml = strFromU8(openPackage(bytesOf('valid/v3-entity-escaped'))['content.xml'] as Uint8Array);
    expect(xml).not.toContain('CDATA');
    expect(xml).toContain('&lt;strong&gt;');
    expect(xml).toContain('«texto»');
  });
});

describe('compare', () => {
  const quiz = bytesOf('valid/quiz-trueorfalse');
  const edit = (from: string, to: string): Uint8Array => {
    const files = unzipSync(quiz);
    files['content.xml'] = strToU8(strFromU8(files['content.xml'] as Uint8Array).replace(from, to));
    return zip(files);
  };

  test('ignores ZIP layout and compression', () => {
    const files = unzipSync(quiz);
    const reordered = zip(Object.fromEntries(Object.entries(files).reverse()));
    expect(compare(summarize(quiz), summarize(reordered))).toEqual([]);
  });
  test('reports a changed answer', () => {
    const diffs = compare(summarize(quiz), summarize(edit('"solution":1', '"solution":0')));
    expect(diffs.length).toBe(1);
    expect(diffs[0]).toMatch(/^changed pages\[.+\]\.blocks\[.+\]\.idevices\[.+\]\.json/);
  });
  test('reports changed metadata', () => {
    expect(compare(summarize(quiz), summarize(edit('<value>True or false</value>', '<value>Other</value>')))).toEqual([
      'changed metadata.pp_title: "True or false" → "Other"',
    ]);
  });
});

// xmllint is optional locally; CI installs it.
const xmllint = (() => {
  try {
    execFileSync('xmllint', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

test.skipIf(!xmllint)('every v4 content.xml that should be valid passes the DTD', () => {
  const dir = mkdtempSync(join(tmpdir(), 'elpx-corpus-'));
  for (const c of index.cases.filter((c) => c.expected.variant === 'v4' && c.expected.errors.length === 0)) {
    const files = openPackage(corpus.get(c.file) as Uint8Array);
    writeFileSync(join(dir, 'content.xml'), files['content.xml'] as Uint8Array);
    writeFileSync(join(dir, 'content.dtd'), files['content.dtd'] as Uint8Array);
    execFileSync('xmllint', ['--noout', '--valid', join(dir, 'content.xml')]);
  }
});

describe('resource references', () => {
  test('short-form references resolve to files under content/resources/', () => {
    const r = (index.cases.find((c) => c.id === 'edge/references-short-form') as Entry).expected.resources;
    expect(r.referenced).toEqual(['content/resources/img/deep.png', 'content/resources/pic.png']);
    expect([r.missing, r.unused]).toEqual([[], []]);
  });
  test('the video case carries a real MP4', () => {
    const clip = openPackage(bytesOf('valid/video'))['content/resources/clip.mp4'] as Uint8Array;
    expect(strFromU8(clip.slice(4, 8))).toBe('ftyp');
    expect(clip.length).toBeGreaterThan(100_000);
  });
  test('stripResourcePaths hides where files live and nothing else', () => {
    const s = summarize(bytesOf('valid/resources-mixed'));
    const stripped = JSON.stringify(stripResourcePaths(s));
    expect(stripped).not.toContain('content/resources');
    expect(stripped).toContain('alt=\\"Photo\\"');
    expect(stripResourcePaths(summarize(bytesOf('valid/minimal')))).toEqual(summarize(bytesOf('valid/minimal')));
  });
});

// Each pair: the variant parsed back from its bytes differs from its base exactly as the model says.
describe.each(index.pairs.map((p) => [p.id, p] as const))('%s', (_, p) => {
  const base = summarize(corpus.get(p.base) as Uint8Array);
  const variant = summarize(corpus.get(p.file) as Uint8Array);

  test('differs from its base as expected', () => {
    expect(changedPaths(base, variant)).toEqual(p.expected.changes);
    expect(fingerprint(base) === fingerprint(variant)).toBe(p.expected.equal);
    expect(fingerprint(stripResourcePaths(base)) === fingerprint(stripResourcePaths(variant))).toBe(
      p.expected.equalIgnoringResourcePaths,
    );
    expect(p.expected.equal).toBe(p.expected.changes.length === 0);
  });

  test('is a different file from its base', () => {
    expect(Buffer.from(corpus.get(p.file) as Uint8Array).equals(corpus.get(p.base) as Uint8Array)).toBe(false);
  });
});

describe('pairs are what they claim', () => {
  const pair = (id: string): PairEntry => index.pairs.find((p) => p.id === id) as PairEntry;
  const idevice = (file: string) => summarize(corpus.get(file) as Uint8Array).pages[0]?.blocks[0]?.idevices[0];

  test('answer-changed touches one number in jsonProperties and leaves htmlView alone', () => {
    const p = pair('pairs/answer-changed');
    const [a, b] = [idevice(p.base), idevice(p.file)];
    expect(a?.html).toBe(b?.html as string);
    expect(a?.html).toContain('Decide whether each sentence');
    expect(JSON.parse(a?.json ?? '').questionsGame[0].solution).toBe(1);
    expect(JSON.parse(b?.json ?? '').questionsGame[0].solution).toBe(0);
  });
  test('encrypted-answer-changed is only visible after decrypting', () => {
    const p = pair('pairs/encrypted-answer-changed');
    const solution = (file: string): number =>
      JSON.parse(xor146(unescape(/quext-DataGame js-hidden">([^<]+)</.exec(idevice(file)?.html ?? '')?.[1] ?? '')))
        .questionsGame[0].solution;
    expect([solution(p.base), solution(p.file)]).toEqual([1, 0]);
  });
  test('image-recompressed changes the bytes of one file and nothing else', () => {
    expect(pair('pairs/image-recompressed').expected).toEqual({
      equal: true,
      equalIgnoringResourcePaths: true,
      changes: [],
      filesChanged: ['content/resources/images/photo.png'],
    });
  });
  test('resource-renamed is equal only when resource paths are ignored', () => {
    const e = pair('pairs/resource-renamed').expected;
    expect([e.equal, e.equalIgnoringResourcePaths]).toEqual([false, true]);
    expect(e.filesChanged).toEqual(['content/resources/images/foto.png', 'content/resources/images/photo.png']);
  });
});
