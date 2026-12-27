import { describe, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

import type { Element } from '@xmldom/xmldom';
import { strFromU8, strToU8, unzipSync } from 'fflate';

import { B6RO01CE3_3_OFFICIAL, CASES, PAIRS, xor146 } from '../src/cases.ts';
import { buildAll, type Entry, type PairEntry } from '../src/corpus.ts';
import { escapeXml, zip } from '../src/elpx.ts';
import {
  changedPaths,
  compare,
  detectVariant,
  fingerprint,
  openPackage,
  parseContentXml,
  resourceReferences,
  resourcesOf,
  stripResourcePaths,
  summarize,
} from '../src/summary.ts';

const corpus = buildAll();
const index = JSON.parse(strFromU8(corpus.get('index.json') as Uint8Array)) as { cases: Entry[]; pairs: PairEntry[] };
const bytesOf = (id: string): Uint8Array =>
  corpus.get((index.cases.find((c) => c.id === id) as Entry).file) as Uint8Array;
const entry = (id: string): Entry => index.cases.find((c) => c.id === id) as Entry;
const idevices = (id: string) => summarize(bytesOf(id)).pages.flatMap((p) => p.blocks.flatMap((b) => b.idevices));
const htmlOf = (id: string): string =>
  idevices(id)
    .map((d) => d.html)
    .join('\n');
const file = (id: string, name: string): Uint8Array =>
  openPackage(bytesOf(id))[`content/resources/${name}`] as Uint8Array;
/** The data of a game: obfuscated as the editor does it (XOR 146, then escape), or plain JSON. */
const game = (html: string) => {
  const raw = /-DataGame js-hidden">([\s\S]*?)<\/div>/.exec(html)?.[1] ?? '';
  return JSON.parse(raw.startsWith('{') ? raw : xor146(unescape(raw)));
};
interface Lomloe {
  lomloeSelections: Record<string, unknown>[];
  lomloeSummaryHtml: string;
}
/** jsonProperties of the first lomloe iDevice of a case. */
const lomloeOf = (id: string): Lomloe => {
  const ds = summarize(bytesOf(id)).pages.flatMap((p) => p.blocks.flatMap((b) => b.idevices));
  return JSON.parse(ds.find((d) => d.type === 'lomloe')?.json ?? '') as Lomloe;
};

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

describe('invalid cases of the media and structure batch', () => {
  const raw = (id: string): string => Buffer.from(bytesOf(id)).toString('latin1');
  const xmlOf = (id: string): string => strFromU8(openPackage(bytesOf(id))['content.xml'] as Uint8Array);

  test('empty-file and html-instead-of-package are not ZIPs', () => {
    expect(bytesOf('invalid/empty-file').length).toBe(0);
    expect(raw('invalid/html-instead-of-package')).toStartWith('<!doctype html>');
    for (const id of ['invalid/empty-file', 'invalid/html-instead-of-package'])
      expect(() => unzipSync(bytesOf(id))).toThrow();
  });
  test('password-protected has the encryption bit in every entry and opens with its password', () => {
    const view = new DataView(new Uint8Array(bytesOf('invalid/password-protected')).buffer);
    expect(view.getUint16(6, true) & 1).toBe(1);
    expect(() => unzipSync(bytesOf('invalid/password-protected'))).toThrow();
    const file = join(mkdtempSync(join(tmpdir(), 'elpx-corpus-')), 'protected.zip');
    writeFileSync(file, bytesOf('invalid/password-protected'));
    const xml = execFileSync('unzip', ['-P', 'elpx', '-p', file, 'content.xml'], { encoding: 'utf8' });
    expect(xml).toContain('<p>Secret</p>');
  });
  test('corrupted-resource has an image that does not match its CRC', () => {
    const bytes = bytesOf('invalid/corrupted-resource');
    const photo = openPackage(bytes)['content/resources/photo.png'] as Uint8Array;
    const view = new DataView(new Uint8Array(bytes).buffer);
    const at = raw('invalid/corrupted-resource').indexOf('content/resources/photo.png') - 30;
    expect(view.getUint32(at + 14, true)).not.toBe(Bun.hash.crc32(photo));
  });
  test('duplicate-entries has content.xml twice, in the headers and in the directory', () => {
    expect(raw('invalid/duplicate-entries').split('content.xml').length - 1).toBe(4);
    expect(summarize(bytesOf('invalid/duplicate-entries')).metadata.pp_title).toBe('Last copy');
  });
  test('windows-path-escape climbs out with backslashes, and openPackage refuses it', () => {
    expect(Object.keys(unzipSync(bytesOf('invalid/windows-path-escape')))).toContain('..\\..\\evil.txt');
    expect(() => openPackage(bytesOf('invalid/windows-path-escape'))).toThrow(/Unsafe/);
  });
  test('absolute-path has an entry at the root of the disk, and openPackage refuses it', () => {
    expect(Object.keys(unzipSync(bytesOf('invalid/absolute-path')))).toContain('/tmp/elpx-test-corpus-evil.txt');
    expect(() => openPackage(bytesOf('invalid/absolute-path'))).toThrow(/Unsafe/);
  });
  test('empty-content-xml and control-character are not well-formed', () => {
    expect(xmlOf('invalid/empty-content-xml')).toBe('');
    expect(xmlOf('invalid/control-character')).toContain('\u000b');
    for (const id of ['invalid/empty-content-xml', 'invalid/control-character'])
      expect(() => parseContentXml(xmlOf(id))).toThrow();
  });
  test('encoding-mismatch is not UTF-8', () => {
    const xml = openPackage(bytesOf('invalid/encoding-mismatch'))['content.xml'] as Uint8Array;
    expect(() => new TextDecoder('utf-8', { fatal: true }).decode(xml)).toThrow();
    expect(new TextDecoder('iso-8859-1').decode(xml)).toContain('El niño canta.');
  });
  test('external-entity declares an entity outside the package and nothing reads it', () => {
    expect(xmlOf('invalid/external-entity')).toMatch(/<!ENTITY outside SYSTEM "file:/);
    expect(() => parseContentXml(xmlOf('invalid/external-entity'))).toThrow(/entity/);
  });
  test('wrong-root is well-formed and is not an ode', () => {
    expect(parseContentXml(xmlOf('invalid/wrong-root')).tagName).toBe('course');
  });
  test('the missing elements are missing', () => {
    expect(xmlOf('invalid/missing-block-and-idevice-ids')).not.toMatch(/<ode(Block|Idevice)Id>/);
    expect(xmlOf('invalid/missing-block-and-idevice-ids')).toContain('<odePageId>');
    expect(xmlOf('invalid/missing-idevice-type')).not.toContain('odeIdeviceTypeName');
  });
  test('page-cycle has two pages that are each the parent of the other', () => {
    const pages = summarize(bytesOf('invalid/page-cycle')).pages;
    const [hen, egg] = ['Hen', 'Egg'].map((t) => pages.find((p) => p.title === t));
    expect([hen?.parent, egg?.parent]).toEqual([egg?.id as string, hen?.id as string]);
  });
});

describe('formulas, diagrams, media and embedded content', () => {
  test('the two LaTeX cases differ in the MathJax option and not in the content', () => {
    const [off, on] = ['valid/latex-prerendered', 'valid/latex-mathjax'];
    expect(htmlOf(off)).toBe(htmlOf(on));
    expect([off, on].map((id) => summarize(bytesOf(id)).metadata.pp_addMathJax)).toEqual(['false', 'true']);
    for (const s of ['\\(', '\\[', '$$', '\\begin{equation}', '\\eqref', '\\ce{', '&lt;'])
      expect(htmlOf(off)).toContain(s);
  });
  test('latex-in-idevices hides formulas in JSON and in an encrypted game', () => {
    const [quiz, , quext] = idevices('valid/latex-in-idevices');
    expect(quiz?.html).not.toContain('\\(');
    expect(JSON.parse(quiz?.json ?? '').questionsGame[0].question).toContain('\\(\\sqrt{16} = 4\\)');
    expect(quext?.html).not.toContain('sum');
    expect(xor146(unescape(/quext-DataGame js-hidden">([^<]+)</.exec(quext?.html ?? '')?.[1] ?? ''))).toContain('sum');
  });
  test('mermaid keeps the source of its diagrams, with $$', () => {
    expect(htmlOf('valid/mermaid').match(/<pre class="mermaid">/g)).toHaveLength(4);
    expect(htmlOf('valid/mermaid')).toContain('$$x = \\frac{a}{b}$$');
  });
  test('video-webm-subtitles has a real WebM and WebVTT; subtitles-srt has SubRip and no track in .vtt', () => {
    expect([...file('valid/video-webm-subtitles', 'video/clip.webm').slice(0, 4)]).toEqual([0x1a, 0x45, 0xdf, 0xa3]);
    expect(strFromU8(file('valid/video-webm-subtitles', 'video/clip.vtt'))).toStartWith('WEBVTT\n');
    expect(strFromU8(file('edge/subtitles-srt', 'clip.srt'))).toMatch(/^1\n00:00:00,000 --> /);
    expect(htmlOf('edge/subtitles-srt')).toMatch(/<track [^>]*clip\.srt"/);
  });
  test('downloads carries files of the type they say, and the inner .elpx opens on its own', () => {
    for (const name of ['worksheet.docx', 'measures.ods', 'triangle.ggb', 'photos.zip'])
      expect(Object.keys(unzipSync(file('valid/downloads', name))).length).toBeGreaterThan(0);
    expect(summarize(file('valid/downloads', 'previous-lesson.elpx')).metadata.pp_title).toBe('Previous lesson');
    expect(summarize(bytesOf('valid/downloads')).metadata.pp_title).toBe('Files to download');
  });
  test('internal links point at a page in one case and at none in the other', () => {
    const target = (id: string): string | undefined => /exe-node:([^"]+)/.exec(htmlOf(id))?.[1];
    const exists = (id: string): boolean => summarize(bytesOf(id)).pages.some((p) => p.id === target(id));
    expect([exists('valid/internal-links'), exists('edge/broken-internal-link')]).toEqual([true, false]);
  });
  test('remote cases need no file of the package', () => {
    for (const id of ['valid/remote-video', 'valid/remote-embeds']) {
      expect(entry(id).expected.resources.referenced).toEqual([]);
      expect(htmlOf(id)).not.toContain('"http:');
    }
    expect(htmlOf('valid/remote-video')).toContain('www.dailymotion.com/embed/video/x8qh5hs?playlist=x82hw1');
    expect(htmlOf('edge/insecure-remote')).toContain('src="http://');
  });
  test('srcset, picture and CSS url() count as references', () => {
    const names = ['beach-2x', 'beach-wide', 'beach', 'sand'].map((n) => `content/resources/img/${n}.png`);
    expect(entry('valid/responsive-images').expected.resources.referenced).toEqual(names);
  });
  test.each(["'", '"', '&quot;', ''])('url() ends at its quote: %p', (q) => {
    const [outer, name] = [q === '"' ? "'" : '"', q ? 'a (1).png' : 'a.png'].map((x) => x.replace(' ', '%20'));
    const html = `<p style=${outer}background: url(${q}{{context_path}}/${name}${q}) no-repeat${outer}>x</p>`;
    expect(resourceReferences(html, '')).toEqual([`content/resources/${decodeURIComponent(name as string)}`]);
  });
  test('every url() of a style counts, also without spaces between them', () => {
    const at = (n: string): string => `url('{{context_path}}/${n}.png')`;
    const html = `<p style="background:${at('a')},${at('b c')};border-image:${at('d')}">x</p>`;
    expect(resourceReferences(html, '')).toEqual(['a', 'b c', 'd'].map((n) => `content/resources/${n}.png`));
  });
  test('a package reads as v3 or v4 only when its root is <ode>', () => {
    const variant = (xml: string) => detectVariant({ 'content.xml': strToU8(xml) });
    expect([variant(''), variant('<course/>'), variant('<!-- <ode> --><course/>')]).toEqual([null, null, null]);
    expect([variant('<?xml version="1.0"?><ode>'), variant('<!-- x --><ode xmlns="y">')]).toEqual(['v3', 'v4']);
  });
  test('embedded-web-app names its own files, which only look unused', () => {
    const { unused } = entry('edge/embedded-web-app').expected.resources;
    const page = strFromU8(file('edge/embedded-web-app', 'counter/index.html'));
    const css = strFromU8(file('edge/embedded-web-app', 'counter/css/style.css'));
    expect(unused).toHaveLength(3);
    for (const n of unused) expect(page + css).toContain(n.replace('content/resources/counter/', ''));
  });
  test('files that lie about what they are', () => {
    const { present } = entry('edge/resource-without-extension').expected.resources;
    expect(present.every((n) => /\/asset-[\da-f-]{36}$/.test(n))).toBe(true);
    expect(strFromU8(file('edge/resource-type-mismatch', 'photo.png'))).toStartWith('<!doctype html>');
    expect(file('edge/resource-type-mismatch', 'scan.jpg')[1]).toBe(0x50);
    expect(file('edge/empty-resource', 'empty.png').length).toBe(0);
  });
  test('the other edge cases have their defect', () => {
    expect(htmlOf('edge/mermaid-invalid')).toContain('A[[[Seed');
    expect(htmlOf('edge/latex-malformed')).toContain('\\(\\frac{1\\)');
    expect(htmlOf('edge/pasted-from-word')).toMatch(/<o:p>[\s\S]*src="file:\/\/\//);
    for (const s of ['<script async', 'srcdoc=', 'src="//', 'src="data:'])
      expect(htmlOf('edge/script-embeds')).toContain(s);
  });
  test('the new cases use every style of eXeLearning 4.0.6', () => {
    const themes = CASES.flatMap((c) => c.tags.filter((t) => t.startsWith('theme:')).map((t) => [c.id, t.slice(6)]));
    for (const [id, theme] of themes) expect(summarize(bytesOf(id as string)).metadata.pp_theme).toBe(theme as string);
    expect([...new Set(themes.map(([, t]) => t))].sort()).toEqual(
      'base cedec educablue etwinning flux intef kids neo nova universal zen'.split(' '),
    );
  });
});

describe('video in iDevices', () => {
  const R = '{{context_path}}/content/resources/';
  const YOUTUBE = /^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/;
  const MEDIATECA = 'https://mediateca.educa.madrid.org/video/';
  /** The owner's test card on Dailymotion, in the only address that plays it. */
  const GEO = 'https://geo.dailymotion.com/player/xtv3w.html?video=xc7eaxq';
  const GAMES = ['quext', 'vquext', 'selecciona', 'adivina', 'mapa', 'trivial'].map((n) => `valid/game-${n}-video`);
  const CASES_WITH_VIDEO = [
    'valid/remote-video-embed-codes',
    'valid/interactive-video-youtube',
    ...GAMES,
    'valid/three-sixty-video-hotspots',
    'valid/lightbox-media',
  ];

  test('every case is there, has no diagnostics and needs no file that it does not carry', () => {
    for (const id of CASES_WITH_VIDEO) {
      const { expected } = entry(id);
      expect([id, expected.opens, expected.errors, expected.warnings]).toEqual([id, true, [], []]);
      expect([id, expected.resources.missing, expected.resources.unused]).toEqual([id, [], []]);
    }
  });

  test('remote-video-embed-codes has the addresses players give today, and none of remote-video', () => {
    const html = htmlOf('valid/remote-video-embed-codes');
    const frames = [...html.matchAll(/<iframe [^>]*src="([^"]+)"/g)].map((m) => m[1] as string);
    expect(frames).toEqual([
      GEO,
      GEO,
      'https://www.youtube.com/embed/aqz-KE-bpKQ?si=AbCdEfGhIjKlMnOp',
      'https://player.vimeo.com/video/76979871?app_id=122963',
    ]);
    // Dailymotion answers 403 to the address with no player in it, which is also where /embed/video/ leads.
    expect(html).not.toContain('dailymotion.com/player.html');
    for (const src of frames) expect(htmlOf('valid/remote-video')).not.toContain(src);
    // Pasted as code: the attributes of the provider stay, but the media plugin of the editor (exemedia) writes
    // every iframe again: width and height first, then style, and the boolean attribute with its name as value.
    expect([...html.matchAll(/<iframe (\w+)="[^"]*" (\w+)=/g)].map((m) => `${m[1]} ${m[2]}`)).toEqual(
      frames.map(() => 'width height'),
    );
    expect(html).not.toContain('allowfullscreen=""');
    expect(html).toContain(
      '<iframe width="640" height="360" frameborder="0" src="https://geo.dailymotion.com/player/xtv3w.html?video=xc7eaxq" allowfullscreen="allowfullscreen" allow="autoplay; fullscreen; picture-in-picture; web-share">',
    );
    expect(html).toContain('referrerpolicy="strict-origin-when-cross-origin" allowfullscreen="allowfullscreen">');
    expect(html).toMatch(
      /<div style="position: relative; padding-bottom: 56.25%;[^>]*><iframe width="100%" height="100%" style="width: 100%;/,
    );
    // The example of Dailymotion's documentation has a line break inside its iframe, and TinyMCE keeps it.
    expect(html).toContain('allowfullscreen="allowfullscreen" allow="autoplay; web-share">\n  </iframe></div>');
    const links = [...html.matchAll(/<a href="([^"]+)"/g)].map((m) => m[1] as string);
    expect(links).toEqual([
      'https://dai.ly/xc7eaxq',
      'https://www.dailymotion.com/video/xc7eaxq',
      'https://youtu.be/aqz-KE-bpKQ?si=AbCdEfGhIjKlMnOp',
      'https://vimeo.com/76979871',
    ]);
    expect(entry('valid/remote-video-embed-codes').expected.resources.present).toEqual([]);
    expect(htmlOf('valid/remote-video')).toContain('https://www.dailymotion.com/embed/video/xc7eaxq');
  });

  test('interactive-video-youtube has all that the editor saves, and interactive-video still does not', () => {
    const contents = (id: string) => {
      const [d] = idevices(id);
      const json = /id="exe-interactive-video-contents"[^>]*>([\s\S]*?)<\/(?:script|div)>/.exec(d?.html ?? '')?.[1];
      return { d, data: JSON.parse(json ?? '') };
    };
    const { d, data } = contents('valid/interactive-video-youtube');
    expect(d?.html).toContain('<script id="exe-interactive-video-contents" type="application/json">');
    expect(d?.html).toContain('<a href="https://www.youtube.com/watch?v=aqz-KE-bpKQ">com/watch?v=aqz-KE-bpKQ</a>');
    expect(d?.html).not.toContain('<video');
    expect(data.slides.map((s: { type: string }) => s.type)).toEqual(
      'text image singleChoice multipleChoice dropdown cloze matchElements sortableList'.split(' '),
    );
    const times = data.slides.map((s: { startTime: number }) => s.startTime);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(new Set(times).size).toBe(times.length);
    expect([data.i18n.cover, data.i18n.start, Object.keys(data.i18n).length]).toEqual(['Cover', 'Start', 40]);
    expect([data.coverType, data.title, data.ideviceID]).toEqual(['text', 'Big Buck Bunny', d?.id]);
    expect([data.scorm.isScorm, data.evaluation, data.scoreNIA]).toEqual([0, false, true]);
    const image = data.slides[1].url as string;
    expect(image).toBe(`${R}rabbit.png`);
    expect(d?.html).toContain(`<img src="${image}" id="exe-interactive-video-img-1" alt="" />`);
    expect([...file('valid/interactive-video-youtube', 'rabbit.png').slice(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
    // The published case is the thin one: its script reads `i18n.cover` and finds no `i18n`.
    expect(Object.keys(contents('valid/interactive-video').data)).toEqual(['slides', 'ideviceID']);
  });

  // Only the script of selecciona plays a Mediateca video: the other two show an empty video element.
  test.each([
    ['quext', 'questionsGame', 'QuExt', ['youtube', 'plain'], [0, 1]],
    ['selecciona', 'selectsGame', 'Selecciona', ['youtube', 'mediateca', 'plain'], ['A', 'B', 'B']],
    ['adivina', 'wordsGame', 'Adivina', ['youtube', 'plain'], ['Bunny', 'Minute']],
  ])('game-%s-video asks about a stretch of video and with no media', (name, list, type, kinds, answers) => {
    const [d, ...rest] = idevices(`valid/game-${name}-video`);
    expect(rest).toEqual([]);
    // Obfuscated: a plain-text scan sees no address.
    expect(d?.html).not.toMatch(/youtube|mediateca/);
    const data = game(d?.html ?? '');
    expect([data.typeGame, data.id, data.isScorm, data.evaluation]).toEqual([type, d?.id, 0, false]);
    expect(Object.keys(data.msgs).length).toBeGreaterThan(50);
    const questions: {
      type: number;
      url: string;
      iVideo: number;
      fVideo: number;
      solution?: number | string;
      word?: string;
    }[] = data[list as string];
    // The right answer: the place of the option, its letter, or the word to guess.
    expect(questions.map((q) => q.solution ?? q.word)).toEqual(answers as (number | string)[]);
    const kind = (url: string): string =>
      url.startsWith(MEDIATECA) ? 'mediateca' : YOUTUBE.test(url) ? 'youtube' : `unknown: ${url}`;
    expect(questions.map((q) => (q.type === 2 ? kind(q.url) : 'plain'))).toEqual(kinds as string[]);
    for (const q of questions) {
      if (q.type === 2) {
        // The editors refuse a video question that starts at second 0.
        expect(q.iVideo).toBeGreaterThan(0);
        expect(q.fVideo).toBeGreaterThan(q.iVideo);
      } else expect([q.type, q.url, q.iVideo, q.fVideo]).toEqual([0, '', 0, 0]);
    }
    expect(entry(`valid/game-${name}-video`).expected.resources.present).toEqual([]);
  });

  test('quext and selecciona start with an intro video; adivina has none to offer', () => {
    for (const name of ['quext', 'selecciona']) {
      const data = game(htmlOf(`valid/game-${name}-video`));
      expect(data.idVideo).toMatch(YOUTUBE);
      expect(data.idVideo).not.toBe(data[name === 'quext' ? 'questionsGame' : 'selectsGame'][0].url);
      expect(data.endVideo).toBeGreaterThan(data.startVideo);
    }
    expect(game(htmlOf('valid/game-adivina-video'))).not.toHaveProperty('idVideo');
  });

  test('game-vquext-video has one game on a YouTube video and one on a file of the package', () => {
    const games = idevices('valid/game-vquext-video').map((d) => ({ html: d.html, data: game(d.html) }));
    const [youtube, local] = games as [(typeof games)[0], (typeof games)[0]];
    expect(games).toHaveLength(2);
    expect([youtube.data.videoType, local.data.videoType]).toEqual([0, 1]);
    expect(games.map((g) => g.data.questionsGame.map((q: { solution: number }) => q.solution))).toEqual([[0, 1], [0]]);
    expect(youtube.data.idVideoQuExt).toMatch(YOUTUBE);
    expect(youtube.html).toContain('<a href="#" class="js-hidden vquext-LinkLocalVideo">0</a>');
    expect(local.data.idVideoQuExt).toBe(`${R}clip.mp4`);
    expect(local.html).toContain(`<a href="${R}clip.mp4" class="js-hidden vquext-LinkLocalVideo">0</a>`);
    for (const { data } of games) {
      const { startVideoQuExt: start, endVideoQuExt: end, questionsGame: questions } = data;
      expect(end).toBeGreaterThan(start);
      expect(questions.length).toBeGreaterThan(0);
      // The editor refuses a question at the first or the last second of the stretch.
      for (const q of questions) expect(q.pointVideo > start && q.pointVideo < end).toBe(true);
      expect(new Set(questions.map((q: { id: string }) => q.id)).size).toBe(questions.length);
      expect(Object.keys(data.msgs).length).toBeGreaterThan(50);
    }
    expect(entry('valid/game-vquext-video').expected.resources.present).toEqual(['content/resources/clip.mp4']);
    expect(strFromU8(file('valid/game-vquext-video', 'clip.mp4').slice(4, 8))).toBe('ftyp');
  });

  test('game-mapa-video has two points that play a video and one that shows a text', () => {
    const [d] = idevices('valid/game-mapa-video');
    const data = game(d?.html ?? '');
    expect([data.typeGame, data.version, data.evaluationG, data.id]).toEqual(['Mapa', 3, 0, d?.id]);
    const [youtube, mediateca, text] = data.points;
    expect(data.points.map((p: { type: number }) => p.type)).toEqual([1, 1, 2]);
    expect(youtube.video).toMatch(YOUTUBE);
    expect(mediateca.video).toStartWith(MEDIATECA);
    // 5 is the icon of a video; the author chooses it apart from what the point holds.
    for (const p of [youtube, mediateca]) expect([p.iconType, p.fVideo > p.iVideo]).toEqual([5, true]);
    // The editor moves the text of a point out of the data.
    expect(text.eText).toBe('');
    expect(d?.html).toMatch(new RegExp(`<div class="js-hidden mapa-LinkTextsPoints" data-id="${text.id}"><p>`));
    expect(d?.html).toContain(`<img src="${data.url}" class="js-hidden mapa-ImageMap" data-id="0" />`);
    expect(entry('valid/game-mapa-video').expected.resources.present).toEqual(['content/resources/day.svg']);
  });

  test('game-trivial-video asks the same three questions in both of its topics', () => {
    const [d] = idevices('valid/game-trivial-video');
    const data = game(d?.html ?? '');
    expect([data.typeGame, data.numeroTemas, data.temas.length]).toEqual(['Trivial', 2, 2]);
    // The editor always saves both, and the game shuffles the questions of a topic.
    expect([data.optionsRamdon, data.answersRamdon]).toEqual([true, true]);
    expect(data.temas[1]).toEqual(data.temas[0]);
    // One letter per field: p is the kind of question, u the address, f and z the first and last second.
    const [youtube, mediateca, plain] = data.temas[0];
    expect(data.temas[0].map((q: { p: number }) => q.p)).toEqual([2, 2, 0]);
    expect(youtube.u).toMatch(YOUTUBE);
    expect(mediateca.u).toStartWith(MEDIATECA);
    for (const q of [youtube, mediateca]) expect(q.f > 0 && q.z > q.f).toBe(true);
    expect([plain.u, plain.f, plain.z]).toEqual(['', 0, 0]);
    // The answer is not readable: the length of the question and the letter of the option, in Base64.
    expect(data.temas[0].map((q: { s: string }) => atob(q.s))).toEqual(
      data.temas[0].map((q: { q: string }, i: number) => `${q.q.length}${'ABB'[i]}`),
    );
  });

  test('three-sixty-video-hotspots opens a file of the package and a YouTube video from its panorama', () => {
    const [d] = idevices('valid/three-sixty-video-hotspots');
    const { scenes, ideviceId } = JSON.parse(d?.json ?? '');
    const videos = scenes[0].hotspots.filter((h: { action: { type: string } }) => h.action.type === 'video');
    expect(ideviceId).toBe(d?.id);
    expect(videos.map((h: { action: { payload: unknown } }) => h.action.payload)).toEqual([
      { src: `${R}clip.webm`, poster: '' },
      { src: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', poster: '' },
    ]);
    expect(scenes[0].hotspots).toHaveLength(videos.length);
    expect(new Set(scenes[0].hotspots.map((h: { id: string }) => h.id)).size).toBe(videos.length);
    expect(entry('valid/three-sixty-video-hotspots').expected.resources.present).toEqual(
      ['clip.webm', 'panorama.svg'].map((n) => `content/resources/${n}`),
    );
    // The viewer knows YouTube, Vimeo, Mediateca and files: it would give a Dailymotion address to a video element.
    expect(d?.json).not.toContain('dailymotion');
  });

  test('lightbox-media links to a video, a sound and an image of the package, and to four sites', () => {
    const html = htmlOf('valid/lightbox-media');
    const links = [...html.matchAll(/<a href="([^"]+)" rel="lightbox"/g)].map((m) => m[1] as string);
    expect(html.match(/<a /g)).toHaveLength(links.length);
    expect(links).toEqual([
      `${R}clip.mp4`,
      `${R}tone.mp3`,
      `${R}card.png`,
      'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
      'https://youtu.be/aqz-KE-bpKQ',
      'https://vimeo.com/76979871',
      'https://mediateca.educa.madrid.org/video/3vmgyeluy8c35xzj',
      // The lightbox knows no Dailymotion: `iframe=true` makes it show the address in a frame of that size.
      `${GEO}&amp;iframe=true&amp;width=640&amp;height=360`,
    ]);
    expect(entry('valid/lightbox-media').expected.resources.present).toEqual(
      ['card.png', 'clip.mp4', 'tone.mp3'].map((n) => `content/resources/${n}`),
    );
    expect(strFromU8(file('valid/lightbox-media', 'clip.mp4').slice(4, 8))).toBe('ftyp');
    // MPEG-1 Layer III with no ID3 tag: the first bytes are the header of a frame.
    expect([...file('valid/lightbox-media', 'tone.mp3').slice(0, 2)]).toEqual([0xff, 0xfb]);
  });

  test('the test card of Dailymotion is where a site video fits, and in no game', () => {
    const withCard = CASES_WITH_VIDEO.filter((id) =>
      idevices(id).some((d) => {
        const hidden = /-DataGame js-hidden">[^<{]/.test(d.html) ? JSON.stringify(game(d.html)) : '';
        return `${d.html}${d.json}${hidden}`.includes('xc7eaxq');
      }),
    );
    expect(withCard).toEqual(['valid/remote-video-embed-codes', 'valid/lightbox-media']);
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
  test('lomloe-unknown-code declares a saber code with a trailing dot', () => {
    const [s] = lomloeOf('edge/lomloe-unknown-code').lomloeSelections;
    expect(s?.nombre).toBe('BLAM02SBII.1.');
  });
  test('lomloe-stale-text has a criterio text that is not the official one', () => {
    const [c] = lomloeOf('edge/lomloe-stale-text').lomloeSelections;
    expect(c?.codigoCriterio).toBe('B6RO01CE3.3');
    expect(c?.descripcionCriterio).not.toBe(B6RO01CE3_3_OFFICIAL);
    expect(B6RO01CE3_3_OFFICIAL.endsWith(c?.descripcionCriterio as string)).toBe(true);
  });
  test('lomloe-summary-mismatch shows a criterio the selections do not have', () => {
    const d = lomloeOf('edge/lomloe-summary-mismatch');
    expect(d.lomloeSelections.map((s) => s.type)).toEqual(['saber']);
    expect(d.lomloeSummaryHtml).toContain('SBIG01CE1.1');
  });
  test('lomloe-malformed-selections has a criterio without code and an unknown type', () => {
    const sels = lomloeOf('edge/lomloe-malformed-selections').lomloeSelections;
    expect(sels.find((s) => s.type === 'criterio')).not.toHaveProperty('codigoCriterio');
    expect(sels.some((s) => !['criterio', 'saber'].includes(s.type as string))).toBe(true);
  });
  test('lomloe-empty declares nothing', () => {
    const d = lomloeOf('edge/lomloe-empty');
    expect(d.lomloeSelections).toEqual([]);
    expect(d.lomloeSummaryHtml).toBe('<p>No curriculum elements selected.</p>');
  });
  const blocksOf = (id: string) => summarize(bytesOf(id)).pages.flatMap((p) => p.blocks);
  const textOf = (id: string): string =>
    blocksOf(id)
      .flatMap((b) => b.idevices)
      .map((d) => d.html)
      .join('');
  test('the proposals on the official template keep its page tree and their guide in teacher mode', () => {
    for (const id of [
      'valid/oa-sin-evaluacion',
      'valid/oa-con-evaluacion',
      'valid/sa-instrumentos-idevice',
      'valid/sa-instrumentos-fuera',
      'edge/sa-sin-instrumentos',
      'edge/plantilla-sin-limpiar',
    ]) {
      const pages = summarize(bytesOf(id)).pages;
      expect(pages.map((p) => p.title).slice(0, 2)).toEqual(['Portada', 'Justificación']);
      const guide = pages.find((p) => p.title === 'Guía didáctica');
      const children = pages.filter((p) => p.parent === guide?.id);
      expect(guide).toBeDefined();
      const assessed = [
        'valid/oa-con-evaluacion',
        'valid/sa-instrumentos-idevice',
        'valid/sa-instrumentos-fuera',
      ].includes(id);
      expect(children.map((p) => p.title)).toEqual([
        'Fundamentación curricular',
        'Enfoque metodológico',
        'Recursos',
        ...(assessed ? ['Evaluación'] : []),
      ]);
      for (const section of [guide!, ...children]) {
        // The export hides teacher mode: a visible notice says so, or the page would be blank for learners.
        const [notice, ...content] = section.blocks;
        expect(notice?.props.teacherOnly).toBe('false');
        expect(notice?.idevices.map((d) => d.html).join('')).toContain('?exe-teacher=1');
        expect(content.length).toBeGreaterThan(0);
        for (const block of content) expect(block.props.teacherOnly).toBe('true');
      }
    }
  });
  const pageIdevices = (id: string) =>
    summarize(bytesOf(id)).pages.flatMap((p) =>
      p.blocks.flatMap((b) => b.idevices.map((d) => ({ page: p.title, block: b, d }))),
    );
  test('each proposal has its reflection in a visible activity of the ¿Qué he aprendido? page', () => {
    const reflections: Record<string, string> = {
      'valid/oa-sin-evaluacion': 'Escribe una idea y explica qué estrategia',
      'valid/oa-con-evaluacion': '¿Qué estrategia te ha ayudado a reconocer',
      'valid/sa-instrumentos-idevice': 'Después de la exposición, ¿qué estrategia',
      'valid/sa-instrumentos-fuera': 'Después de la exposición, ¿qué estrategia',
      'edge/sa-sin-instrumentos': '¿Qué estrategia te ha ayudado a identificar',
    };
    for (const [id, phrase] of Object.entries(reflections)) {
      const found = pageIdevices(id).filter(({ d }) => d.html.includes(phrase));
      expect(found.length).toBeGreaterThan(0);
      for (const { page, block, d } of found) {
        expect(page).toBe('¿Qué he aprendido?');
        expect(block.props.teacherOnly).toBe('false');
        expect(d.props.visibility).toBe('true');
      }
    }
  });
  test('the proposals use the flux theme of the template and their curriculum table is in Spanish', () => {
    for (const c of CASES.filter((c) => c.tags.includes('template'))) {
      expect(summarize(bytesOf(c.id)).metadata.pp_theme).toBe('flux');
      const { lomloeSummaryHtml } = lomloeOf(c.id);
      expect(lomloeSummaryHtml).toContain('Fundamentación Curricular LOMLOE');
      expect(lomloeSummaryHtml).not.toMatch(/Curriculum|Foundations|Selected|criteria|knowledge|Spec\.|Operational/);
    }
  });
  test('each case declares exactly the agreed criteria and saberes', () => {
    const expected: Record<string, { criterios: string[]; saberes: string[] }> = {
      'valid/oa-sin-evaluacion': { criterios: ['PC9N06CE5.2'], saberes: ['PC9N06SBI.2.1', 'PC9N06SBI.2.2'] },
      'valid/oa-con-evaluacion': { criterios: ['SBIG01CE6.1'], saberes: ['SBIG01SBII.3', 'SBIG01SBV.2'] },
      'valid/sa-instrumentos-idevice': {
        criterios: ['PC9N06CE5.1', 'PC9N06CE5.3', 'PLCL06CE3.1'],
        saberes: ['PC9N06SBI.2.3', 'PC9N06SBIII.2.5', 'PLCL06SBII.3.4'],
      },
      'valid/sa-instrumentos-fuera': {
        criterios: ['PC9N06CE5.1', 'PC9N06CE5.3', 'PLCL06CE3.1'],
        saberes: ['PC9N06SBI.2.3', 'PC9N06SBIII.2.5', 'PLCL06SBII.3.4'],
      },
      'edge/sa-sin-instrumentos': {
        criterios: ['PC9N06CE5.1', 'PC9N06CE5.3', 'PLCL06CE3.1'],
        saberes: ['PC9N06SBI.2.3', 'PC9N06SBIII.2.5', 'PLCL06SBII.3.4'],
      },
    };
    for (const [id, e] of Object.entries(expected)) {
      const sels = lomloeOf(id).lomloeSelections as { type: string; codigoCriterio?: string; nombre?: string }[];
      expect(sels.filter((s) => s.type === 'criterio').map((s) => s.codigoCriterio)).toEqual(e.criterios);
      expect(sels.filter((s) => s.type === 'saber').map((s) => s.nombre)).toEqual(e.saberes);
    }
  });
  test('learners see an activity for what each proposal declares, and the field notebook its guide assesses', () => {
    const visible = (id: string) =>
      pageIdevices(id)
        .filter(({ block }) => block.props.teacherOnly !== 'true')
        .map(({ d }) => d.html)
        .join('');
    const sa = ['cuaderno de campo', 'patrimonio cultural', 'guion'];
    const expected: Record<string, string[]> = {
      'valid/oa-sin-evaluacion': ['un mineral: el olivino', 'Reutilizar materiales'],
      'valid/oa-con-evaluacion': ['cuaderno de campo', 'un impacto causado por las personas', 'acción preventiva'],
      'valid/sa-instrumentos-idevice': sa,
      'valid/sa-instrumentos-fuera': sa,
      'edge/sa-sin-instrumentos': sa,
    };
    for (const [id, phrases] of Object.entries(expected)) {
      for (const phrase of phrases) expect(visible(id)).toContain(phrase);
    }
  });
  test('oa-sin-evaluacion has no assessment, no instruments and no grading', () => {
    const html = textOf('valid/oa-sin-evaluacion');
    expect(html).not.toContain('Instrumento:');
    expect(html).not.toContain('Ponderación');
    expect(summarize(bytesOf('valid/oa-sin-evaluacion')).pages.map((p) => p.title)).not.toContain('Evaluación');
  });
  test('teacher recommendations stay in teacher mode except the template leftover case', () => {
    for (const id of [
      'valid/oa-sin-evaluacion',
      'valid/oa-con-evaluacion',
      'valid/sa-instrumentos-idevice',
      'valid/sa-instrumentos-fuera',
      'edge/sa-sin-instrumentos',
    ]) {
      const advice = pageIdevices(id).filter(({ block }) => block.name === 'Recomendaciones para el profesorado');
      for (const { block } of advice) expect(block.props.teacherOnly).toBe('true');
    }
    const leftover = pageIdevices('edge/plantilla-sin-limpiar').filter(
      ({ block }) => block.name === 'Recomendaciones para el profesorado',
    );
    expect(leftover.some(({ block }) => block.props.teacherOnly === 'false')).toBe(true);
  });
  const checklistOf = (html: string) =>
    JSON.parse(xor146(unescape(/listacotejo-DataGame js-hidden">([^<]+)</.exec(html)?.[1] ?? ''))) as {
      levels: Record<string, string>[];
      msgs: Record<string, string>;
    };
  test('the iDevices of the proposals carry what eXeLearning needs to show them, in Spanish', () => {
    const ids = CASES.filter((c) => c.tags.includes('template')).map((c) => c.id);
    const devices = ids.flatMap(pageIdevices).map(({ d }) => d);
    const quizzes = devices.filter((d) => d.type === 'trueorfalse');
    expect(quizzes.length).toBeGreaterThan(0);
    for (const d of quizzes) {
      // Without these three the page shows "undefined" around the quiz, and True and False.
      const { eXeGameInstructions, eXeIdeviceTextAfter, msgs } = JSON.parse(d.json);
      expect(eXeGameInstructions).toContain('verdadera o falsa');
      expect(eXeIdeviceTextAfter).toBe('');
      expect([msgs.msgTrue, msgs.msgFalse]).toEqual(['Verdadero', 'Falso']);
    }
    const checklists = devices.filter((d) => d.type === 'checklist');
    expect(checklists).toHaveLength(2);
    for (const d of checklists) {
      // Without msgs the page throws and stays empty; without type and nivel it has no rows.
      const { levels, msgs } = checklistOf(d.html);
      expect(msgs.msgName).toBe('Nombre');
      for (const level of levels) expect(level).toMatchObject({ type: '0', nivel: '0', points: '' });
    }
  });
  test('curriculum-drift is on exactly the cases whose curriculum text is not the official one', () => {
    // What curriculo_lomloe_canarias v1.1.5 says where eXeLearning's dataset says something else.
    const official: Record<string, string> = {
      'PC9N06CE5.1': 'los instrumentos y los procesos adecuados',
      'PC9N06CE5.2': 'social y cultural, reconociendo la formación de las islas Canarias',
      'PC9N06CE5.3': 'las necesidades y los retos a afrontar, y diseñando',
      'PC9N06SBI.2.3': 'a partir del reconocimiento y la valoración',
      'PLCL06SBII.3.4': 'multimodales, atendiendo',
      'SBIG01CE6.1': 'proponer acciones encaminadas a su protección', // its competencia, SBIGC6
    };
    for (const c of CASES.filter((c) => c.tags.includes('template'))) {
      const drifted = lomloeOf(c.id).lomloeSelections.filter((s) => {
        const phrase = official[String(s.codigoCriterio ?? s.nombre)];
        return phrase !== undefined && !JSON.stringify(s).includes(phrase);
      });
      expect([c.id, c.tags.includes('curriculum-drift')]).toEqual([c.id, drifted.length > 0]);
    }
  });
  test('oa-con-evaluacion uses native checklist and rubric iDevices', () => {
    const found = pageIdevices('valid/oa-con-evaluacion');
    expect(found.some(({ d }) => d.type === 'checklist' && d.html.includes('listacotejo-DataGame'))).toBe(true);
    const rubric = found.find(({ d }) => d.type === 'rubric');
    // The 4.x form. eXeLearning treats a bare table as legacy and migrates it, with its labels in English.
    expect(rubric?.d.html).not.toContain('<table');
    const payload = /exe-rubrics-DataGame js-hidden"[^>]*>([^<]+)</.exec(rubric?.d.html ?? '')?.[1] ?? '';
    const { table, i18n } = JSON.parse(unescape(payload)) as {
      table: { scores: string[]; descriptions: { text: string; weight: string }[][] };
      i18n: Record<string, string>;
    };
    expect(table.scores).toEqual(['Insuficiente', 'Suficiente/Bien', 'Notable', 'Sobresaliente']);
    expect(table.descriptions.map((row) => row.map((d) => d.weight))).toEqual([['', '', '', '']]);
    expect(i18n.activity).toBe('Actividad');
    expect(rubric?.block.props.teacherOnly).toBe('true');
    expect(textOf('valid/oa-con-evaluacion')).toContain('descriptores sintéticos');
  });
  test('sa-instrumentos-idevice names an iDevice page as an instrument; sa-instrumentos-fuera does not', () => {
    for (const id of ['valid/sa-instrumentos-idevice', 'valid/sa-instrumentos-fuera']) {
      const devices = pageIdevices(id);
      expect(devices.some(({ page, d }) => page === 'Especies protegidas de mi isla' && d.type === 'trueorfalse')).toBe(
        true,
      );
      const declarations = devices.filter(({ d }) => d.html.includes('Instrumento:'));
      expect(declarations.flatMap(({ d }) => d.html.match(/Instrumento:/g) ?? [])).toHaveLength(3);
      for (const { page, block } of declarations) {
        expect(page).toBe('Evaluación');
        expect(block.props.teacherOnly).toBe('true');
      }
    }
    expect(textOf('valid/sa-instrumentos-idevice')).toContain('de la página «Especies protegidas de mi isla»');
    expect(textOf('valid/sa-instrumentos-fuera')).not.toContain('de la página «');
  });
  test('sa-sin-instrumentos declares no instrument and its only checklist is a native self-assessment one', () => {
    const id = 'edge/sa-sin-instrumentos';
    const html = textOf(id);
    const checklists = pageIdevices(id).filter(({ d }) => d.type === 'checklist');
    expect(checklists).toHaveLength(1);
    const { page, block, d } = checklists[0]!;
    expect(page).toBe('¿Qué he aprendido?');
    expect(block.props.teacherOnly).toBe('false');
    expect(d.props.visibility).toBe('true');
    expect(html).not.toMatch(/Técnica:|Herramienta:/);
    expect(html).not.toContain('Instrumento:');
    const data = checklistOf(d.html);
    expect(data.levels.map((level) => level.item)).toEqual([
      'Sé nombrar tres especies protegidas de mi isla.',
      'He aportado ideas a la propuesta de mi grupo.',
      'He hablado con claridad en la exposición.',
    ]);
  });
  test('plantilla-sin-limpiar keeps template guidance and shows the teacher recommendations to learners', () => {
    const html = textOf('edge/plantilla-sin-limpiar');
    for (const leftover of ['borrar antes de publicar', 'Ejemplo de redacción', 'Ejemplo (borrar)', 'Escribir aquí']) {
      expect(html).toContain(leftover);
      const found = pageIdevices('edge/plantilla-sin-limpiar').filter(({ d }) => d.html.includes(leftover));
      for (const { d } of found) expect(d.props.visibility).toBe('true');
    }
    const advice = blocksOf('edge/plantilla-sin-limpiar').filter(
      (b) => b.name === 'Recomendaciones para el profesorado',
    );
    expect(advice.some((b) => b.props.teacherOnly === 'false')).toBe(true);
  });
  test('lomloe-teacher-only keeps the declaration in a teacher-only block', () => {
    const blocks = summarize(bytesOf('valid/lomloe-teacher-only')).pages[0]?.blocks ?? [];
    const b = blocks.find((x) => x.idevices.some((d) => d.type === 'lomloe'));
    expect(b?.props.teacherOnly).toBe('true');
  });
  test('lomloe-with-quiz declares criterios on their own page, beside a visible quiz on another page', () => {
    const pages = summarize(bytesOf('valid/lomloe-with-quiz')).pages;
    const pageOf = (type: string) => pages.find((p) => p.blocks.some((b) => b.idevices.some((d) => d.type === type)));
    expect(pageOf('lomloe')?.title).toBe('Fundamentación curricular');
    expect(pageOf('trueorfalse')?.title).toBe('Comprueba lo aprendido');
    expect(pageOf('trueorfalse')?.parent).toBe('');
    expect(lomloeOf('valid/lomloe-with-quiz').lomloeSelections.map((s) => s.codigoCriterio)).toEqual(['SBIG01CE1.1']);
  });
  test('v3 has entity-escaped content and no CDATA', () => {
    const xml = strFromU8(openPackage(bytesOf('valid/v3-entity-escaped'))['content.xml'] as Uint8Array);
    expect(xml).not.toContain('CDATA');
    expect(xml).toContain('&lt;strong&gt;');
    expect(xml).toContain('«texto»');
  });
});

describe('all-idevices', () => {
  const pages = summarize(bytesOf('valid/all-idevices')).pages;
  const devices = pages.flatMap((p) => p.blocks.flatMap((b) => b.idevices));
  /** HTML and JSON of an iDevice, with its game data decoded. */
  const plain = (d: { html: string; json: string }): string =>
    d.html.replace(/(DataGame js-hidden[^>]*>)([^<{]+)</, (_, tag, data) => {
      const s = unescape(data);
      return `${tag}${s.startsWith('{') ? s : xor146(s)}<`;
    }) + d.json;
  const ofType = (type: string) => devices.find((d) => d.type === type)!;

  test('35 of its 51 types are graded, all with the same weight', () => {
    expect(new Set(devices.map((d) => d.type)).size).toBe(51);
    // GeoGebra keeps its options as classes; the other 34, as data.
    const graded = devices.filter((d) => /"isScorm":[12]|auto-geogebra-scorm/.test(plain(d)));
    expect(graded).toHaveLength(35);
    for (const d of graded)
      expect([d.type, /(?:"weighted":"?|auto-geogebra-weight-)(\d+)/.exec(plain(d))?.[1]]).toEqual([d.type, '100']);
  });
  test('graded-idevices has the same 35, with the option to save the score in its six places', () => {
    const small = summarize(bytesOf('valid/graded-idevices')).pages.flatMap((p) => p.blocks.flatMap((b) => b.idevices));
    const types = (all: typeof devices) => all.map((d) => d.type).sort();
    expect(types(small)).toEqual(types(devices.filter((d) => /"isScorm":[12]|auto-geogebra-scorm/.test(plain(d)))));
    const place = (d: (typeof devices)[number]): string => {
      if (d.html.includes('auto-geogebra-scorm')) return 'class';
      if (/<script[^>]*application\/json[^>]*>[\s\S]*?"isScorm":[12]/.test(d.html)) return 'script';
      const data = /DataGame js-hidden"[^>]*>([\s\S]*)/.exec(d.html)?.[1] ?? '';
      if (/^\{[\s\S]*"isScorm":[12]/.test(data)) return 'plain';
      if (data.startsWith('%7B') && /"isScorm":[12]/.test(unescape(data))) return 'escaped';
      if (data.startsWith('%E9')) return 'obfuscated';
      return /"isScorm":[12]/.test(d.json) ? 'json' : 'none';
    };
    expect([...new Set(small.map(place))].sort()).toEqual([
      'class',
      'escaped',
      'json',
      'obfuscated',
      'plain',
      'script',
    ]);
    expect(small.filter((d) => place(d) === 'escaped').map((d) => d.type)).toEqual(['rubric']);
  });
  test('it keeps nothing of the session it was made in', () => {
    for (const d of devices)
      expect([d.type, plain(d).match(/blob:|asset:\/\/|localhost|\{\{(id|data)\}\}/g)]).toEqual([d.type, null]);
    // Every id inside a game or a report is one of this package.
    const ids = new Set(devices.map((d) => d.id));
    for (const d of devices)
      expect([d.type, (plain(d).match(/idevice-[a-z0-9]{8}-[a-z0-9]{9}/g) ?? []).filter((id) => !ids.has(id))]).toEqual(
        [d.type, []],
      );
  });
  test('the progress report lists every iDevice of the package', () => {
    const report = plain(ofType('progress-report'));
    expect(devices.filter((d) => !report.includes(d.id)).map((d) => d.type)).toEqual([]);
    expect(/"number":(\d+)/.exec(report)?.[1]).toBe('35');
  });
});

describe('legacy-elp is a package of eXeLearning 2.x', () => {
  const bytes = bytesOf('edge/legacy-elp');
  const { expected } = index.cases.find((c) => c.id === 'edge/legacy-elp') as Entry;
  const files = openPackage(bytes);
  const root = parseContentXml(strFromU8(files['contentv3.xml'] as Uint8Array));
  const instances = [root, ...Array.from(root.getElementsByTagName('instance'))];
  const html = Array.from(root.getElementsByTagName('unicode'))
    .filter((e) => e.getAttribute('content') === 'true')
    .map((e) => e.getAttribute('value') as string);
  const elements = (e: Element): Element[] =>
    Array.from(e.childNodes as unknown as ArrayLike<Element>).filter((n) => n.nodeType === 1);
  /** The value of a key in the dictionary of an object. */
  const field = (object: Element, key: string): Element => {
    const items = elements(elements(object)[0] as Element);
    return items[items.findIndex((e) => e.getAttribute('role') === 'key' && e.getAttribute('value') === key) + 1]!;
  };
  const valueOf = (object: Element, key: string): string => field(object, key).getAttribute('value') as string;

  test('its content is contentv3.xml, which has no ODE summary', () => {
    expect(detectVariant(files)).toBe('legacy');
    expect(Object.keys(files).filter((n) => n.startsWith('content'))).toEqual(['contentv3.xml']);
    expect(() => summarize(bytes)).toThrow(/no ODE summary/);
    expect(expected.fingerprint).toBeNull();
  });
  test('every reference points at one object', () => {
    const numbers = instances.map((i) => i.getAttribute('reference')).filter(Boolean);
    const references = Array.from(root.getElementsByTagName('reference')).map((e) => e.getAttribute('key'));
    expect(new Set(numbers).size).toBe(numbers.length);
    expect(new Set(references)).toEqual(new Set(numbers));
  });
  test('its pages are nested four levels deep', () => {
    const nodes = instances.filter((i) => i.getAttribute('class') === 'exe.engine.node.Node');
    const parent = (node: Element) =>
      nodes.find((n) => n.getAttribute('reference') === field(node, 'parent').getAttribute('key'));
    const path = (node?: Element): string[] => (node ? [...path(parent(node)), valueOf(node, '_title')] : []);
    expect(nodes).toHaveLength(expected.pages);
    expect(nodes.map(path).sort((a, b) => b.length - a.length)[0]).toEqual([
      'La farera de Punta Cigüeña',
      'El faro por dentro',
      'Una noche de niebla',
      'El cuaderno de Aurelia',
    ]);
  });
  test('it has the iDevices the index says', () => {
    const classes = instances.map((i) => i.getAttribute('class') as string).filter((c) => /Idevice(Inc)?$/.test(c));
    expect(classes).toHaveLength(expected.idevices);
    // Eleven classes for thirteen iDevices: two FreeTextIdevice and two JsIdevice.
    expect(new Set(classes).size).toBe(11);
  });
  test('its resources are at the root of the ZIP, each with its checksum', () => {
    const resources = instances.filter((i) => i.getAttribute('class') === 'exe.engine.resource.Resource');
    expect(resources.map((i) => valueOf(i, '_storageName')).sort()).toEqual(expected.resources.present);
    for (const i of resources)
      expect(valueOf(i, 'checksum')).toBe(
        createHash('md5')
          .update(files[valueOf(i, '_storageName')] as Uint8Array)
          .digest('hex'),
      );
    const linked = html.flatMap((h) => [...h.matchAll(/="resources\/([^"]+)"/g)].map((m) => m[1] as string));
    expect(linked.length).toBeGreaterThan(0);
    expect(linked.filter((n) => !files[n])).toEqual([]);
  });
  test('the words of the game are only visible after decrypting', () => {
    expect(html.join()).not.toContain('Linterna');
    const payload = /adivina-DataGame js-hidden">([^<]+)</.exec(html.join())?.[1] ?? '';
    const game = JSON.parse(xor146(unescape(payload)));
    expect(game.wordsGame.map((w: { word: string }) => w.word)).toEqual(['Señal', 'Bajío', 'Linterna']);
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
  test('literal spaces in resource names survive in a real package', () => {
    const bytes = bytesOf('valid/resources-with-spaces');
    const name = 'content/resources/google drive/open with.png';
    const resources = { present: [name], referenced: [name], missing: [], unused: [] };
    expect(resourcesOf(bytes)).toEqual(resources);
    expect((index.cases.find((c) => c.id === 'valid/resources-with-spaces') as Entry).expected.resources).toEqual(
      resources,
    );
    expect(summarize(bytes).pages[0]?.blocks[0]?.idevices[0]?.html).toContain(name);
    const files = openPackage(bytes);
    delete files[name];
    expect(resourcesOf(zip(files))).toEqual({ present: [], referenced: [name], missing: [name], unused: [] });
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
  test('subtitle-changed is only visible in filesChanged', () => {
    const { equal, changes, filesChanged } = pair('pairs/subtitle-changed').expected;
    expect([equal, changes, filesChanged]).toEqual([true, [], ['content/resources/video/clip.vtt']]);
  });
  test('latex-formula-changed, remote-video-changed and mathjax-enabled change what they say', () => {
    const [f, v, m] = ['latex-formula-changed', 'remote-video-changed', 'mathjax-enabled'].map((n) =>
      pair(`pairs/${n}`),
    );
    expect(idevice(f?.base as string)?.html).toContain('-b \\pm \\sqrt');
    for (const text of [
      idevice(f?.file as string)?.html,
      JSON.parse(idevice(f?.file as string)?.json ?? '').textTextarea,
    ])
      expect(text).toContain('-b + \\sqrt');
    expect(idevice(v?.file as string)?.html).toContain('/embed/video/xatdvkq?playlist=x82hw1');
    expect(m?.expected.changes).toEqual(['changed metadata.pp_addMathJax']);
  });
  test('image-recompressed changes the bytes of one file and nothing else', () => {
    expect(pair('pairs/image-recompressed').expected).toEqual({
      equal: true,
      equalIgnoringResourcePaths: true,
      changes: [],
      filesChanged: ['content/resources/images/photo.png'],
    });
  });
  test('renaming a resource with literal spaces changes only its path', () => {
    const p = pair('pairs/resource-with-spaces-renamed');
    expect([p.expected.equal, p.expected.equalIgnoringResourcePaths]).toEqual([false, true]);
    expect(p.expected.filesChanged).toEqual([
      'content/resources/google drive/open with.png',
      'content/resources/new folder/new image.png',
    ]);
    const result = resourcesOf(corpus.get(p.file) as Uint8Array);
    expect(result).toEqual({
      present: ['content/resources/new folder/new image.png'],
      referenced: ['content/resources/new folder/new image.png'],
      missing: [],
      unused: [],
    });
  });
  test('resource-renamed is equal only when resource paths are ignored', () => {
    const e = pair('pairs/resource-renamed').expected;
    expect([e.equal, e.equalIgnoringResourcePaths]).toEqual([false, true]);
    expect(e.filesChanged).toEqual(['content/resources/images/foto.png', 'content/resources/images/photo.png']);
  });
  test('portada-otra-area changes only the area text on the cover', () => {
    const p = pair('pairs/portada-otra-area');
    const a = summarize(corpus.get(p.base) as Uint8Array);
    const b = summarize(corpus.get(p.file) as Uint8Array);
    const cover = a.pages[0]!;
    expect(cover.title).toBe('Portada');
    const device = cover.blocks[0]!.idevices[0]!;
    const oldArea = 'Conocimiento del Medio Natural, Social y Cultural';
    for (const key of ['html', 'json'] as const) {
      expect(device[key]).toContain(oldArea);
      device[key] = device[key].replace(oldArea, 'Matemáticas');
    }
    expect(b).toEqual(a);
  });
  test.each([
    ['pairs/oa-sin-metacognicion', '¿Qué has aprendido sobre el origen'],
    ['pairs/sa-sin-metacognicion', 'Después de la exposición'],
  ])('%s removes only the reflection iDevice', (id, phrase) => {
    const p = pair(id);
    const expected = summarize(corpus.get(p.base) as Uint8Array);
    const page = expected.pages.find((p) => p.title === '¿Qué he aprendido?')!;
    const block = page.blocks[0]!;
    expect(block.idevices.filter((d) => d.html.includes(phrase))).toHaveLength(1);
    block.idevices = block.idevices.filter((d) => !d.html.includes(phrase));
    expect(summarize(corpus.get(p.file) as Uint8Array)).toEqual(expected);
  });
});

test('Signal Studio has the same graded activities in the editor and the exported pages', () => {
  const bytes = bytesOf('valid/preview-isolation');
  const files = unzipSync(bytes);
  const read = (path: string) => strFromU8(files[path] as Uint8Array);
  const { pages, metadata } = summarize(bytes);
  expect(metadata.pp_theme).toBe('corpus-preview');
  expect(read('theme/style.css')).toContain('--preview-accent');
  expect(read('theme/style.js')).toContain('Theme script active');
  expect(pages.map((p) => p.title)).toEqual(['Motion', 'Sound', 'Streaming']);
  const paths = ['index.html', 'html/sound.html', 'html/streaming.html'];
  for (const [i, page] of pages.entries()) {
    const html = read(paths[i] as string);
    const devices = page.blocks.flatMap((b) => b.idevices);
    expect(devices.map((d) => d.type)).toEqual(['text', ['form', 'trueorfalse', 'scrambled-list'][i] as string]);
    const [text, activity] = devices;
    if (!text || !activity) throw new Error(page.title);
    expect(text.html).toContain('Text script active');
    expect(html).toContain(text.html.replaceAll('{{context_path}}/', i ? '../' : ''));
    const settings = JSON.parse(activity.json);
    expect(settings).toMatchObject({ isScorm: 1, weighted: 100, ideviceId: activity.id });
    if (activity.type === 'trueorfalse') expect(settings.isTest).toBe(true);
    expect(settings.msgs).toMatchObject({ msgYouScore: 'Your score', msgYouLastScore: 'Last score' });
    // eXe 4.0.6 exports each [correct, label] tuple as an object with numeric keys.
    if (activity.type === 'form') {
      const question = settings.questionsData[0];
      expect(question.answers).toContainEqual([true, '50 frames']);
      question.answers = question.answers.map((answer: [boolean, string]) => ({ ...answer }));
    }
    expect(html).toContain(`data-idevice-json-data="${escapeXml(JSON.stringify(settings))}"`);
    expect(files[`idevices/${activity.type}/${activity.type}.js`]).toBeDefined();
  }
  expect(read('html/streaming.html')).toContain('www.youtube.com/embed/aqz-KE-bpKQ');
  for (const asset of ['clip.mp4', 'studio.svg', '440.wav', '880.wav']) {
    expect(files[`content/resources/${asset}`]?.length).toBeGreaterThan(0);
  }
});

describe('script-isolation', () => {
  const files = unzipSync(bytesOf('valid/script-isolation'));
  const read = (path: string): string => strFromU8(files[path] as Uint8Array);
  const devices = summarize(bytesOf('valid/script-isolation')).pages.flatMap((p) =>
    p.blocks.flatMap((b) => b.idevices),
  );

  test('the exported pages run the scripts of the project', () => {
    expect(devices.map((d) => d.type)).toEqual(['text', 'text']);
    for (const [i, path] of ['index.html', 'html/ways-to-run-a-script.html'].entries()) {
      const html = read(path);
      expect(html).toContain((devices[i]?.html as string).replaceAll('{{context_path}}/', i ? '../' : ''));
      expect(html).toContain('scriptWay: "head"');
    }
    for (const way of ['way-file.js', 'way.svg', 'way.html'])
      expect(read(`content/resources/${way}`)).toContain('scriptWay');
  });

  // The probe, run as a browser would run it: `host` is the page that embeds it, null when it is opened on its own.
  const verdict = (host: object | null, opaque: boolean): { verdict?: string; reachable: string[] } => {
    const denied = (): never => {
      throw new Error('SecurityError');
    };
    const cells = new Map<string, { textContent: string }>();
    const table = {
      dataset: {} as { verdict?: string },
      querySelector: (selector: string) => {
        const name = /data-check="(\w+)"/.exec(selector)?.[1] as string;
        if (!devices[0]?.html.includes(`data-check="${name}"`)) throw new Error(`No row for ${name}`);
        return cells.set(name, { textContent: '' }).get(name);
      },
    };
    const document = {
      getElementById: (id: string) => (id === 'isolation-probe' ? table : { textContent: '' }),
      get cookie() {
        return opaque ? denied() : '';
      },
    };
    const window: Record<string, unknown> = {
      document,
      get localStorage() {
        return opaque ? denied() : {};
      },
    };
    window.parent = window.top = host ?? window;
    const script = /<script>([\s\S]*)<\/script>/.exec(devices[0]?.html as string)?.[1] as string;
    runInNewContext(script, { window, document, self: { origin: opaque ? 'null' : 'https://lms.example' } });
    return {
      verdict: table.dataset.verdict,
      reachable: [...cells].filter(([, cell]) => cell.textContent === 'reachable').map(([name]) => name),
    };
  };
  const embedder = (properties: object): object => {
    const w: Record<string, unknown> = Object.defineProperties({}, Object.getOwnPropertyDescriptors(properties));
    w.parent = w;
    return w;
  };

  test('the probe tells an isolated page from an exposed one', () => {
    const crossOrigin = embedder({
      get document() {
        throw new Error('SecurityError');
      },
      get API() {
        throw new Error('SecurityError');
      },
    });
    const sameOrigin = embedder({ document: { documentElement: {} }, API: {} });
    expect(verdict(crossOrigin, true)).toEqual({ verdict: 'isolated', reachable: [] });
    expect(verdict(sameOrigin, false)).toEqual({
      verdict: 'exposed',
      reachable: ['origin', 'parent', 'top', 'cookies', 'storage', 'scorm'],
    });
    expect(verdict(null, false).verdict).toBe('not embedded');
  });
});

describe('small-export', () => {
  const files = unzipSync(bytesOf('valid/small-export'));
  const pages = summarize(bytesOf('valid/small-export')).pages;

  test('it has all that eXeLearning exports, with its thumbnail', () => {
    for (const name of [
      'index.html',
      'html/true-or-false.html',
      'html/guess-the-word.html',
      'theme/config.xml',
      'libs/common.js',
      'idevices/trueorfalse/trueorfalse.js',
      'idevices/guess/guess.js',
    ])
      expect(files[name]?.length).toBeGreaterThan(0);
    const thumbnail = files['screenshot.png'] as Uint8Array;
    const view = new DataView(thumbnail.buffer, thumbnail.byteOffset);
    expect([view.getUint32(16), view.getUint32(20)]).toEqual([1280, 720]);
    expect(bytesOf('valid/small-export').length).toBeLessThan(500_000);
  });
  test('its pages show the project of content.xml, with two graded activities', () => {
    const graded = pages.flatMap((p) => p.blocks.flatMap((b) => b.idevices)).filter((d) => d.type !== 'text');
    expect(graded.map((d) => d.type).sort()).toEqual(['guess', 'trueorfalse']);
    for (const d of graded) {
      const data = d.type === 'guess' ? game(d.html) : JSON.parse(d.json);
      expect(data.isScorm).toBe(1);
      const page = d.type === 'guess' ? 'guess-the-word' : 'true-or-false';
      expect(strFromU8(files[`html/${page}.html`] as Uint8Array)).toContain(d.id);
    }
  });
});
