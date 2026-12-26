// Building blocks: a seeded RNG, the project model, the content.xml writer and a deterministic ZIP.
import { strToU8, type ZipOptions, zipSync } from 'fflate';

// ---------- seeded randomness ----------

export type Rng = () => number;

/** mulberry32: small, fast, and identical on every JS engine. */
export function rng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const int = (r: Rng, min: number, max: number): number => min + Math.floor(r() * (max - min + 1));
export const pick = <T>(r: Rng, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)] as T;
const chars = (r: Rng, n: number, alphabet: string): string =>
  Array.from({ length: n }, () => pick(r, alphabet as unknown as string[])).join('');

/** `<prefix>-<8 base36>-<9 base36>`, the shape the eXeLearning 4 editor gives pages, blocks and iDevices. */
export const newId = (r: Rng, prefix: string): string =>
  `${prefix}-${chars(r, 8, '0123456789abcdefghijklmnopqrstuvwxyz')}-${chars(r, 9, '0123456789abcdefghijklmnopqrstuvwxyz')}`;

/** ODE id: 14 digits of timestamp + 6 of [A-Z0-9]. The timestamp is fixed so the id depends only on the seed. */
export const newOdeId = (r: Rng): string => `20260101000000${chars(r, 6, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789')}`;

// ---------- model ----------

export type Props = Record<string, string>;

export interface Idevice {
  id: string;
  type: string;
  html: string;
  json: string;
  props: Props;
}
export interface Block {
  id: string;
  name: string;
  props: Props;
  idevices: Idevice[];
}
export interface Page {
  id: string;
  parent: string;
  title: string;
  props: Props;
  blocks: Block[];
}
export interface Project {
  /** v4: eXeLearning 4 (DOCTYPE, namespace, CDATA). v3: the 3.0-era bare `<ode>`, one line, entity-escaped. */
  format: 'v4' | 'v3';
  odeId: string;
  theme: string;
  meta: Props;
  /** null writes no `<odeNavStructures>` at all. */
  pages: Page[] | null;
}

// ---------- content.xml ----------

export const escapeXml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const cdata = (s: string): string => `<![CDATA[${s.replaceAll(']]>', ']]]]><![CDATA[>')}]]>`;

/** content.xml as eXeLearning writes it (OdeXmlGenerator for v4; the PHP 3.0 writer for v3). */
export function contentXml(p: Project): string {
  const v3 = p.format === 'v3';
  const nl = v3 ? '' : '\n';
  const text = (s: string): string => (v3 ? escapeXml(s) : cdata(s));
  const tag = (name: string, value: string): string =>
    value === '' && name.endsWith('Id') && name !== 'odeParentPageId' ? '' : `<${name}>${escapeXml(value)}</${name}>`;
  const kv = (outer: string, inner: string, o: Props): string =>
    `<${outer}>${Object.entries(o)
      .map(([k, v]) => `<${inner}><key>${escapeXml(k)}</key><value>${escapeXml(v)}</value></${inner}>`)
      .join(nl)}</${outer}>`;

  const pages = (p.pages ?? []).map((page, i) =>
    [
      '<odeNavStructure>',
      tag('odePageId', page.id),
      tag('odeParentPageId', page.parent),
      tag('pageName', page.title),
      tag('odeNavStructureOrder', String(i)),
      kv('odeNavStructureProperties', 'odeNavStructureProperty', page.props),
      `<odePagStructures>${page.blocks
        .map((b, j) =>
          [
            '<odePagStructure>',
            tag('odePageId', page.id),
            tag('odeBlockId', b.id),
            tag('blockName', b.name),
            '<iconName></iconName>',
            tag('odePagStructureOrder', String(j)),
            kv('odePagStructureProperties', 'odePagStructureProperty', b.props),
            `<odeComponents>${b.idevices
              .map((d, k) =>
                [
                  '<odeComponent>',
                  tag('odePageId', page.id),
                  tag('odeBlockId', b.id),
                  tag('odeIdeviceId', d.id),
                  tag('odeIdeviceTypeName', d.type),
                  `<htmlView>${text(d.html)}</htmlView>`,
                  d.json === ''
                    ? '<jsonProperties></jsonProperties>'
                    : `<jsonProperties>${text(d.json)}</jsonProperties>`,
                  tag('odeComponentsOrder', String(k)),
                  kv('odeComponentsProperties', 'odeComponentsProperty', d.props),
                  '</odeComponent>',
                ].join(nl),
              )
              .join(nl)}</odeComponents>`,
            '</odePagStructure>',
          ].join(nl),
        )
        .join(nl)}</odePagStructures>`,
      '</odeNavStructure>',
    ].join(nl),
  );

  return [
    v3
      ? '<?xml version="1.0" encoding="UTF-8"?>'
      : '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE ode SYSTEM "content.dtd">',
    v3 ? '<ode>' : '<ode xmlns="http://www.intef.es/xsd/ode" version="2.0">',
    v3 ? '' : kv('userPreferences', 'userPreference', { theme: p.theme }),
    kv(
      'odeResources',
      'odeResource',
      v3
        ? { odeId: p.odeId, odeVersionName: '1', isDownload: 'false', eXeVersion: 'v3.0.2' }
        : { odeId: p.odeId, odeVersionId: p.odeId, exe_version: '4.0.6' },
    ),
    kv('odeProperties', 'odeProperty', p.meta),
    p.pages === null ? '' : `<odeNavStructures>${nl}${pages.join(nl)}${nl}</odeNavStructures>`,
    '</ode>',
    '',
  ]
    .filter((s, i, a) => s !== '' || i === a.length - 1)
    .join(nl);
}

// ---------- ZIP ----------

/** Extensions eXeLearning deflates; everything else (media, fonts, PDFs) is stored, as FflateZipProvider does. */
const DEFLATED = /\.(css|csv|dtd|htm|html|js|json|map|mjs|ncx|opf|svg|txt|xhtml|xlf|xml|xsl)$/i;
// ZIP timestamps are DOS local time: a local-time date gives the same bytes in every time zone,
// without changing the time zone of whoever imports this module.
const MTIME = new Date(2026, 0, 1);

/** A byte-for-byte reproducible ZIP: fixed order (as given), fixed timestamps, fixed levels. `options` is for one entry. */
export function zip(files: Record<string, string | Uint8Array>, options: Record<string, ZipOptions> = {}): Uint8Array {
  const entries: Record<string, [Uint8Array, ZipOptions]> = {};
  for (const [name, body] of Object.entries(files)) {
    entries[name] = [
      typeof body === 'string' ? strToU8(body) : body,
      { level: DEFLATED.test(name) ? 6 : 0, ...options[name] },
    ];
  }
  return zipSync(entries, { mtime: MTIME });
}
