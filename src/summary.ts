// The semantic summary of a package: what a learner and a teacher see (metadata, navigation, blocks,
// iDevices and their content), independent of ZIP layout, compression, XML formatting and order numbers.
// A tool that transforms a package (optimize, convert, re-save) must keep the fingerprint unchanged
// unless changing content is its job.
import { createHash } from 'node:crypto';

import { DOMParser, type Element } from '@xmldom/xmldom';
import { strFromU8, unzipSync } from 'fflate';

import type { Project, Props } from './elpx.ts';
import { replaceResourceReferences, scanResourceReferences } from './resource-references.ts';

export interface IdeviceSummary {
  id: string;
  type: string;
  props: Props;
  html: string;
  json: string;
}
export interface BlockSummary {
  id: string;
  name: string;
  props: Props;
  idevices: IdeviceSummary[];
}
export interface PageSummary {
  id: string;
  parent: string;
  /** Rank among its siblings (0-based), not the stored order number. */
  position: number;
  title: string;
  props: Props;
  blocks: BlockSummary[];
}
export interface Summary {
  metadata: Props;
  pages: PageSummary[];
}

export type Variant = 'v4' | 'v3' | 'legacy';
export type Files = Record<string, Uint8Array>;

/**
 * Unzips a package the way eXeLearning's importer finds its content: a single top-level folder is
 * stripped, and a ZIP holding exactly one .elp/.elpx and no content.xml is opened recursively.
 */
export function openPackage(bytes: Uint8Array): Files {
  let files: Files = unzipSync(bytes);
  const unsafe = Object.keys(files).find((n) => /^([/\\]|[a-z]:)|(^|[/\\])\.\.([/\\]|$)/i.test(n));
  if (unsafe) throw new Error(`Unsafe entry path: ${unsafe}`);
  const names = Object.keys(files).filter((n) => !n.endsWith('/'));
  const top = names[0]?.split('/')[0];
  if (top && names.every((n) => n.startsWith(`${top}/`))) {
    files = Object.fromEntries(names.map((n) => [n.slice(top.length + 1), files[n] as Uint8Array]));
  }
  if (!files['content.xml'] && !files['contentv3.xml']) {
    const nested = Object.keys(files).filter((n) => !n.includes('/') && /\.elpx?$/i.test(n));
    if (nested.length > 1) throw new Error('More than one nested package');
    if (nested.length === 1) return openPackage(files[nested[0] as string] as Uint8Array);
  }
  return files;
}

export function detectVariant(files: Files): Variant | null {
  if (files['contentv3.xml']) return 'legacy';
  const xml = files['content.xml'];
  if (!xml) return null;
  // The first element, after the declaration, the DOCTYPE and any comments.
  const root = /<([a-z][\w:.-]*)[^>]*>/i.exec(strFromU8(xml).replace(/<!--[\s\S]*?-->/g, ''));
  if (root?.[1] !== 'ode') return null;
  return /\sxmlns=/.test(root[0]) ? 'v4' : 'v3';
}

const children = (el: Element, name: string): Element[] =>
  Array.from(el.childNodes as unknown as ArrayLike<Element>).filter((n) => n.nodeType === 1 && n.localName === name);
const child = (el: Element, name: string): Element | undefined => children(el, name)[0];
const text = (el: Element | undefined): string => el?.textContent ?? '';
const order = (el: Element, name: string): number => Number(text(child(el, name))) || 0;
const props = (el: Element | undefined, item: string): Props =>
  Object.fromEntries(el ? children(el, item).map((p) => [text(child(p, 'key')), text(child(p, 'value'))]) : []);
const byOrder =
  (name: string) =>
  (a: Element, b: Element): number =>
    order(a, name) - order(b, name);

/** Parses content.xml (strictly: any well-formedness error throws). */
export function parseContentXml(xml: string): Element {
  const doc = new DOMParser({
    onError: (level, message) => {
      if (level !== 'warning') throw new Error(`XML parsing error: ${message}`);
    },
  }).parseFromString(xml, 'text/xml');
  return doc.documentElement as Element;
}

/** Summary of a v4 or v3 package. Throws for anything eXeLearning 4 could not open, and for legacy .elp. */
export function summarize(bytes: Uint8Array): Summary {
  const files = openPackage(bytes);
  const variant = detectVariant(files);
  if (variant === null) throw new Error('content.xml is missing or is not an eXeLearning project');
  if (variant === 'legacy') throw new Error('Legacy eXe 2.x packages (contentv3.xml) have no ODE summary');
  const root = parseContentXml(strFromU8(files['content.xml'] as Uint8Array));
  const nav = child(root, 'odeNavStructures');
  const pages = nav ? children(nav, 'odeNavStructure') : [];
  const sorted = [...pages].sort(byOrder('odeNavStructureOrder'));
  return canonical({
    metadata: props(child(root, 'odeProperties'), 'odeProperty'),
    pages: pages.map((p) => {
      const parent = text(child(p, 'odeParentPageId'));
      return {
        id: text(child(p, 'odePageId')),
        parent,
        position: sorted.filter((s) => text(child(s, 'odeParentPageId')) === parent).indexOf(p),
        title: text(child(p, 'pageName')),
        props: props(child(p, 'odeNavStructureProperties'), 'odeNavStructureProperty'),
        blocks: children(child(p, 'odePagStructures') ?? p, 'odePagStructure')
          .sort(byOrder('odePagStructureOrder'))
          .map((b) => ({
            id: text(child(b, 'odeBlockId')),
            name: text(child(b, 'blockName')),
            props: props(child(b, 'odePagStructureProperties'), 'odePagStructureProperty'),
            idevices: children(child(b, 'odeComponents') ?? b, 'odeComponent')
              .sort(byOrder('odeComponentsOrder'))
              .map((c) => ({
                id: text(child(c, 'odeIdeviceId')),
                type: text(child(c, 'odeIdeviceTypeName')),
                props: props(child(c, 'odeComponentsProperties'), 'odeComponentsProperty'),
                html: text(child(c, 'htmlView')),
                json: text(child(c, 'jsonProperties')),
              })),
          })),
      };
    }),
  });
}

/** The summary a project model must produce once written; the generator's independent oracle. */
export function summaryOf(p: Project): Summary {
  const pages = p.pages ?? [];
  return canonical({
    metadata: p.meta,
    pages: pages.map((page) => ({
      id: page.id,
      parent: page.parent,
      position: pages.filter((s) => s.parent === page.parent).indexOf(page),
      title: page.title,
      props: page.props,
      blocks: page.blocks.map((b) => ({
        id: b.id,
        name: b.name,
        props: b.props,
        idevices: b.idevices.map(({ id, type, props, html, json }) => ({ id, type, props, html, json })),
      })),
    })),
  });
}

const sortKeys = (o: Props): Props => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));

/** Metadata that changes on every save or is a cache, not content: the save time and the thumbnail copy (upstream leak). */
export const VOLATILE_METADATA = ['pp_modified', 'pp_screenshot'];

/** Fixed key order everywhere, pages sorted by (parent, position, id), so equal content gives equal JSON. */
function canonical(s: Summary): Summary {
  return {
    metadata: sortKeys(Object.fromEntries(Object.entries(s.metadata).filter(([k]) => !VOLATILE_METADATA.includes(k)))),
    pages: s.pages
      .map((p) => ({
        id: p.id,
        parent: p.parent,
        position: p.position,
        title: p.title,
        props: sortKeys(p.props),
        blocks: p.blocks.map((b) => ({
          id: b.id,
          name: b.name,
          props: sortKeys(b.props),
          idevices: b.idevices.map((d) => ({
            id: d.id,
            type: d.type,
            props: sortKeys(d.props),
            html: d.html,
            json: d.json,
          })),
        })),
      }))
      .sort((a, b) =>
        a.parent !== b.parent ? (a.parent < b.parent ? -1 : 1) : a.position - b.position || (a.id < b.id ? -1 : 1),
      ),
  };
}

/**
 * The summary with every resource reference replaced by a placeholder. Two packages that are equal
 * after this differ at most in where their files live: what renaming, moving, merging or converting
 * resources legitimately changes.
 */
export const stripResourcePaths = (s: Summary): Summary =>
  JSON.parse(
    JSON.stringify(s, (key, value: unknown) =>
      typeof value === 'string' ? replaceResourceReferences(value, key === 'json') : value,
    ),
  );

export const fingerprint = (s: Summary): string => createHash('sha256').update(JSON.stringify(s)).digest('hex');

/** Differences as `[path, line]`: the path alone, and the line `compare` prints. */
function differences(a: Summary, b: Summary): [string, string][] {
  const out: [string, string][] = [];
  const walk = (x: unknown, y: unknown, path: string): void => {
    if (Array.isArray(x) && Array.isArray(y)) {
      // By id; a repeated (or empty) id is told apart by how many times it came before.
      const keyed = (xs: unknown[]): Map<string, unknown> => {
        const seen = new Map<string, number>();
        return new Map(
          xs.map((v, i) => {
            const id = String((v as { id?: string })?.id ?? i);
            const n = seen.get(id) ?? 0;
            seen.set(id, n + 1);
            return [n ? `${id}#${n}` : id, v];
          }),
        );
      };
      const [xm, ym] = [keyed(x), keyed(y)];
      for (const [k, v] of xm) {
        if (ym.has(k)) walk(v, ym.get(k), `${path}[${k}]`);
        else out.push([`removed ${path}[${k}]`, `removed ${path}[${k}]`]);
      }
      for (const k of ym.keys()) if (!xm.has(k)) out.push([`added ${path}[${k}]`, `added ${path}[${k}]`]);
    } else if (x && y && typeof x === 'object' && typeof y === 'object') {
      for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) {
        walk((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k], path ? `${path}.${k}` : k);
      }
    } else if (x !== y) {
      const line = `changed ${path}: ${JSON.stringify(x)?.slice(0, 80)} → ${JSON.stringify(y)?.slice(0, 80)}`;
      out.push([`changed ${path}`, line]);
    }
  };
  walk(a, b, '');
  return out;
}

/** Human-readable differences between two summaries; empty when they are semantically equal. */
export const compare = (a: Summary, b: Summary): string[] => differences(a, b).map(([, line]) => line);

/** `compare` without the values: `changed pages[id].title`, `added pages[id]`… */
export const changedPaths = (a: Summary, b: Summary): string[] => differences(a, b).map(([path]) => path);

export interface Resources {
  /** Files under content/resources/. */
  present: string[];
  /** Files the content refers to, as package paths. */
  referenced: string[];
  /** Referenced, not present. */
  missing: string[];
  /** Present, not referenced. */
  unused: string[];
}

/** A reference's path, percent-decoded; kept as written when it is not valid percent-encoding ("100%"). */
const decodePath = (path: string): string => {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
};

/** The package path a `{{context_path}}/<path>` reference points at, in its long or its short form. */
export const resourcePath = (reference: string): string => {
  const path = decodePath(reference.replace(/[?#].*$/, ''));
  return path.startsWith('content/resources/') ? path : `content/resources/${path}`;
};

/** The decoded package paths referenced by the two iDevice fields. */
export const resourceReferences = (html: string, json: string): string[] =>
  [...scanResourceReferences(html), ...scanResourceReferences(json, true)].map(({ path }) => resourcePath(path));

/**
 * The resources of any package: what it carries and what its htmlView and jsonProperties refer to.
 * References hidden in XOR-obfuscated DataGame payloads are not read; their sibling link anchors are.
 * Every reference is taken as eXeLearning's export takes it, as a file under content/resources/.
 * Throws, like summarize, for a package that cannot be read (not a ZIP, no content.xml, malformed
 * XML, legacy .elp, unsafe entry path).
 */
export function resourcesOf(bytes: Uint8Array): Resources {
  const present = Object.keys(openPackage(bytes))
    .filter((n) => n.startsWith('content/resources/') && !n.endsWith('/'))
    .sort();
  const refs = new Set<string>();
  for (const page of summarize(bytes).pages)
    for (const block of page.blocks)
      for (const d of block.idevices) for (const path of resourceReferences(d.html, d.json)) refs.add(path);
  const referenced = [...refs].sort();
  return {
    present,
    referenced,
    missing: referenced.filter((n) => !present.includes(n)),
    unused: present.filter((n) => !refs.has(n)),
  };
}
