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
  resourcesOf,
  stripResourcePaths,
  summarize,
} from '../src/summary.ts';

const corpus = buildAll();
const index = JSON.parse(strFromU8(corpus.get('index.json') as Uint8Array)) as { cases: Entry[]; pairs: PairEntry[] };
const bytesOf = (id: string): Uint8Array =>
  corpus.get((index.cases.find((c) => c.id === id) as Entry).file) as Uint8Array;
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
