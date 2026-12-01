import { describe, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { strFromU8, strToU8, unzipSync } from 'fflate';

import { CASES, xor146 } from '../src/cases.ts';
import { buildAll, type Entry } from '../src/corpus.ts';
import { zip } from '../src/elpx.ts';
import { compare, fingerprint, openPackage, parseContentXml, summarize } from '../src/summary.ts';

const corpus = buildAll();
const index = JSON.parse(strFromU8(corpus.get('index.json') as Uint8Array)) as { cases: Entry[] };
const bytesOf = (id: string): Uint8Array =>
  corpus.get((index.cases.find((c) => c.id === id) as Entry).file) as Uint8Array;

test('ids are unique and seeds are unique', () => {
  expect(new Set(CASES.map((c) => c.id)).size).toBe(CASES.length);
  expect(new Set(CASES.map((c) => c.seed)).size).toBe(CASES.length);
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
