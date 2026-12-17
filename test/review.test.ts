// Regressions found in code review (v0.2.3).
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { strFromU8 } from 'fflate';

import { contentXml, type Project, zip } from '../src/elpx.ts';
import { corpusPath } from '../src/index.ts';
import { pdf } from '../src/media.ts';
import {
  changedPaths,
  compare,
  fingerprint,
  resourceReferences,
  stripResourcePaths,
  type Summary,
} from '../src/summary.ts';

const refs = (html: string, json = ''): string[] => resourceReferences(html, json);

test("references keep ( ) and ' and drop the query and the fragment", () => {
  expect(refs('<img src="{{context_path}}/content/resources/photo%20(1).png">')).toEqual([
    'content/resources/photo (1).png',
  ]);
  expect(refs(`<img src="{{context_path}}/l'eau.png">`)).toEqual(["content/resources/l'eau.png"]);
  expect(refs('<a href="{{context_path}}/content/resources/doc.pdf#page=2">')).toEqual(['content/resources/doc.pdf']);
  expect(refs('', '"url":"{{context_path}}/a.mp4?t=3\\"')).toEqual(['content/resources/a.mp4']);
});

test('a resource name keeps its spaces, as eXeLearning writes them in an attribute or a JSON string', () => {
  const name = ['content/resources/google drive/open with.png'];
  const src = '{{context_path}}/content/resources/google drive/open with.png';
  expect(refs(`<img src="${src}" width="800">`)).toEqual(name);
  expect(refs('', JSON.stringify({ text: `<img src="${src}" width="800">`, url: src }))).toEqual([...name, ...name]);
  // Elsewhere a space still ends the reference.
  expect(refs('<p>See {{context_path}}/a.png for "more".</p>')).toEqual(['content/resources/a.png']);
  expect(refs('<img srcset="{{context_path}}/a.png 1x, {{context_path}}/b.png 2x">')).toEqual([
    'content/resources/a.png',
    'content/resources/b.png',
  ]);
});

test('single quoted URLs and srcset keep their own boundaries', () => {
  expect(refs("<img src='{{context_path}}/open with.png'>")).toEqual(['content/resources/open with.png']);
  expect(refs('<img src="{{context_path}}/a b{c}.png">')).toEqual(['content/resources/a b{c}.png']);
  expect(refs('<img src="{{context_path}}/a.png  ">')).toEqual(['content/resources/a.png']);
  expect(refs('<img srcset="{{context_path}}/a.png 2x">')).toEqual(['content/resources/a.png']);
  expect(refs('<img srcset="{{context_path}}/a.png 1x, https://example.com/b.png 2x">')).toEqual([
    'content/resources/a.png',
  ]);
  expect(refs('<img srcset="{{context_path}}/a.png, {{context_path}}/b.png">')).toEqual([
    'content/resources/a.png',
    'content/resources/b.png',
  ]);
  expect(refs('<div>{"url":"{{context_path}}/open with.png"}</div>')).toEqual(['content/resources/open with.png']);
  expect(refs('<p>See "{{context_path}}/a.png for students".</p>')).toEqual(['content/resources/a.png']);
  expect(
    refs(
      '',
      JSON.stringify({ imagePath: '{{context_path}}/open with.png', description: '{{context_path}}/a.png is correct' }),
    ),
  ).toEqual(['content/resources/open with.png', 'content/resources/a.png']);
});

const content = (html: string, json = ''): Summary => ({
  metadata: {},
  pages: [
    {
      id: 'p',
      parent: '',
      position: 0,
      title: 'Page',
      props: {},
      blocks: [{ id: 'b', name: 'Text', props: {}, idevices: [{ id: 'd', type: 'text', props: {}, html, json }] }],
    },
  ],
});

test('resource normalization does not hide srcset descriptors, other candidates or quoted educational text', () => {
  const normalized = (html: string, json = '') => fingerprint(stripResourcePaths(content(html, json)));
  expect(normalized('<img srcset="{{context_path}}/a.png 1x">')).not.toBe(
    normalized('<img srcset="{{context_path}}/a.png 2x">'),
  );
  expect(normalized('<img srcset="{{context_path}}/a.png 1x, external-a.png 2x">')).not.toBe(
    normalized('<img srcset="{{context_path}}/a.png 1x, external-b.png 2x">'),
  );
  expect(normalized('<p>See "{{context_path}}/a.png for students".</p>')).not.toBe(
    normalized('<p>See "{{context_path}}/a.png for teachers".</p>'),
  );
  expect(normalized('', '{"text":"{{context_path}}/a.png for students"}')).not.toBe(
    normalized('', '{"text":"{{context_path}}/a.png for teachers"}'),
  );
  expect(normalized('<img src="{{context_path}}/open with.png" alt="Photo">')).toBe(
    normalized('<img src="{{context_path}}/new name.png" alt="Photo">'),
  );
  expect(normalized('', '{"url":"{{context_path}}/open with.png"}')).toBe(
    normalized('', '{"url":"{{context_path}}/new name.png"}'),
  );
});

test('normalization preserves JSON escapes and whitespace outside paths, including HTML inside JSON', () => {
  const original = String.raw`{ "text": "<img src=\"{{context_path}}/open with.png\" alt=\"\u0041\">", "label": "\u0042" }`;
  const expected = original.replace('{{context_path}}/open with.png', '{{resource}}');
  expect(stripResourcePaths(content('', original))).toEqual(content('', expected));
  const escapedPath = String.raw`{"url":"{{context_path}}/open\u0020with.png","label":"\u0042"}`;
  expect(refs('', escapedPath)).toEqual(['content/resources/open with.png']);
  expect(stripResourcePaths(content('', escapedPath))).toEqual(
    content('', escapedPath.replace(String.raw`{{context_path}}/open\u0020with.png`, '{{resource}}')),
  );
});

const page = (id: string, title: string) => ({ id, parent: '', position: 0, title, props: {}, blocks: [] });

test('compare keeps elements that share an id apart', () => {
  const a: Summary = { metadata: {}, pages: [page('p', 'One'), page('p', 'Two')] };
  const b: Summary = { metadata: {}, pages: [page('p', 'Uno'), page('p', 'Two')] };
  expect(changedPaths(a, b)).toEqual(['changed pages[p].title']);
  expect(compare(a, b)).toHaveLength(1);
});

test('changedPaths survives colons in keys', () => {
  const a: Summary = { metadata: { 'dc:title': 'a' }, pages: [] };
  const b: Summary = { metadata: { 'dc:title': 'b' }, pages: [] };
  expect(changedPaths(a, b)).toEqual(['changed metadata.dc:title']);
});

test('pdf measures lengths and offsets in bytes', () => {
  // Read as latin1: one character per byte, so string indexes are byte offsets.
  const text = strFromU8(pdf('Ficha: el ciclo del agua — año'), true);
  const length = Number(/\/Length (\d+)/.exec(text)?.[1]);
  const start = text.indexOf('stream\n') + 'stream\n'.length;
  expect(text.slice(start + length, start + length + 10)).toBe('\nendstream');
  const startxref = Number(/startxref\n(\d+)/.exec(text)?.[1]);
  expect(text.slice(startxref, startxref + 4)).toBe('xref');
  for (const [, offset] of text.matchAll(/^(\d{10}) 00000 n $/gm))
    expect(text.slice(Number(offset)).match(/^\d+ 0 obj/)).not.toBeNull();
});

test('corpusPath joins plain paths', () => {
  expect(corpusPath('a/100%#.elpx').endsWith(join('corpus', 'a', '100%#.elpx'))).toBe(true);
});

test('the library loads and summarizes without assets/ or content.dtd next to it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'corpus-lib-'));
  try {
    cpSync(join(import.meta.dir, '..', 'dist'), join(dir, 'dist'), { recursive: true });
    cpSync(join(import.meta.dir, '..', 'node_modules'), join(dir, 'node_modules'), { recursive: true });
    const p: Project = { format: 'v4', odeId: 'x', theme: 'base', meta: { pp_title: 'T' }, pages: [] };
    const file = join(dir, 'p.elpx');
    Bun.write(file, zip({ 'content.xml': contentXml(p) }));
    const r = spawnSync(
      'bun',
      [
        '-e',
        `import { summarize } from '${join(dir, 'dist', 'index.js')}'; import { readFileSync } from 'node:fs'; console.log(summarize(readFileSync('${file}')).metadata.pp_title)`,
      ],
      { encoding: 'utf8' },
    );
    expect(r.stderr).toBe('');
    expect(r.stdout.trim()).toBe('T');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('check on a missing corpus/ says to generate', () => {
  const dir = mkdtempSync(join(tmpdir(), 'corpus-cli-'));
  try {
    for (const p of ['src', 'node_modules', 'content.dtd', 'assets', 'package.json'])
      cpSync(join(import.meta.dir, '..', p), join(dir, p), { recursive: true });
    const r = spawnSync('bun', [join(dir, 'src', 'cli.ts'), 'check'], { encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('bun run generate');
    expect(r.stderr).not.toContain('ENOENT');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('xor146 works on UTF-16 code units, as eXeLearning helpers.encrypt does', async () => {
  const { xor146 } = await import('../src/cases.ts');
  const text = '🌋 ñ €';
  expect(xor146(text)).toHaveLength(text.length);
  expect(xor146(xor146(text))).toBe(text);
  expect(xor146(unescape(escape(xor146(text))))).toBe(text);
});
