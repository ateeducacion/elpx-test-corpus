// Turns the case definitions into files and their expected results.
import { createHash } from 'node:crypto';

import { strToU8, unzipSync } from 'fflate';

import { type Case, CASES, category, type Pair, PAIRS, referencedResources } from './cases.ts';
import { contentXml, rng, zip } from './elpx.ts';
import { ENTRY_NAMES, type EntryName, HOSTILE, type Hostile, type Refusal } from './hostile.ts';
import {
  changedPaths,
  detectVariant,
  fingerprint,
  openPackage,
  stripResourcePaths,
  summaryOf,
  type Variant,
} from './summary.ts';

export interface Expected {
  opens: boolean;
  /** No errors. */
  valid: boolean;
  variant: Variant | null;
  pages: number;
  blocks: number;
  idevices: number;
  ideviceTypes: Record<string, number>;
  resources: { present: string[]; referenced: string[]; missing: string[]; unused: string[] };
  errors: string[];
  warnings: string[];
  /** sha256 of the semantic summary (src/summary.ts); null when the package does not open, cannot be read safely or is legacy. */
  fingerprint: string | null;
}

export interface Entry {
  id: string;
  file: string;
  category: string;
  seed: number;
  description: string;
  tags: string[];
  sha256: string;
  size: number;
  expected: Expected;
}

export interface PairEntry {
  id: string;
  /** The variant, under corpus/. */
  file: string;
  /** The case it is a variant of, under corpus/. */
  base: string;
  description: string;
  tags: string[];
  sha256: string;
  size: number;
  expected: {
    /** Same semantic fingerprint as the base. */
    equal: boolean;
    /** Same fingerprint once resource references are replaced by a placeholder (stripResourcePaths). */
    equalIgnoringResourcePaths: boolean;
    /** What changed in the summary, as `compare` paths without values. */
    changes: string[];
    /** Package files added, removed or with different bytes, content.xml aside. */
    filesChanged: string[];
  };
}

export interface HostileEntry {
  id: string;
  file: string;
  seed: number;
  description: string;
  tags: string[];
  sha256: string;
  size: number;
  expected: {
    /** eXeLearning 4 imports it. */
    opens: boolean;
    /** Why a platform that extracts packages must refuse it. */
    refuse: Refusal;
  };
}

/** corpus/entry-names.json. */
export interface EntryNames {
  schemaVersion: number;
  names: EntryName[];
}

export const SCHEMA_VERSION = 1;

const sha256 = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');
const safeOpen = (bytes: Uint8Array) => {
  try {
    return openPackage(bytes);
  } catch {
    return null;
  }
};

export function build(c: Case): { entry: Entry; bytes: Uint8Array } {
  const { bytes, project } = c.build(rng(c.seed));
  const files = safeOpen(bytes);
  const idevices = (project?.pages ?? []).flatMap((p) => p.blocks.flatMap((b) => b.idevices));
  const variant = files ? detectVariant(files) : null;
  const folder = 'content/resources/';
  // A legacy .elp has its resources at the root, beside content.*; its project refers to where they end up.
  const legacy = variant === 'legacy';
  const present = Object.keys(files ?? {})
    .filter((n) => (legacy ? !/^content(v3)?\./.test(n) : n.startsWith(folder)) && !n.endsWith('/'))
    .sort();
  const referenced = (project ? referencedResources(project) : []).map((n) => (legacy ? n.slice(folder.length) : n));
  const missing = referenced.filter((n) => !present.includes(n));
  const unused = present.filter((n) => !referenced.includes(n));
  const warnings = [
    ...(c.warnings ?? []),
    ...(missing.length ? ['MISSING_RESOURCE'] : []),
    ...(unused.length ? ['UNUSED_RESOURCE'] : []),
  ].sort();
  const errors = [...(c.errors ?? [])].sort();
  const ideviceTypes: Record<string, number> = {};
  for (const d of idevices) ideviceTypes[d.type] = (ideviceTypes[d.type] ?? 0) + 1;
  const file = `${c.id}${c.ext ?? '.elpx'}`;
  return {
    bytes,
    entry: {
      id: c.id,
      file,
      category: category(c),
      seed: c.seed,
      description: c.description,
      tags: c.tags,
      sha256: sha256(bytes),
      size: bytes.length,
      expected: {
        opens: c.opens,
        valid: errors.length === 0,
        variant,
        pages: project?.pages?.length ?? 0,
        blocks: (project?.pages ?? []).reduce((n, p) => n + p.blocks.length, 0),
        idevices: idevices.length,
        ideviceTypes: Object.fromEntries(Object.entries(ideviceTypes).sort()),
        resources: { present, referenced, missing, unused },
        errors,
        warnings,
        fingerprint: project && c.opens && files && !legacy ? fingerprint(summaryOf(project)) : null,
      },
    },
  };
}

export function buildHostile(h: Hostile): { entry: HostileEntry; bytes: Uint8Array } {
  const bytes = h.build(rng(h.seed));
  const { id, seed, description, tags, opens, refuse } = h;
  const file = `${id}.elpx`;
  return {
    bytes,
    entry: {
      id,
      file,
      seed,
      description,
      tags,
      sha256: sha256(bytes),
      size: bytes.length,
      expected: { opens, refuse },
    },
  };
}

/** corpus/README.md: the cases at a glance, for people browsing the repository. */
function table(entries: Entry[], pairs: PairEntry[], hostile: HostileEntry[]): string {
  const cell = (s: string): string => s.replaceAll('|', '\\|');
  const rows = entries.map((e) => {
    const x = e.expected;
    const codes = [...x.errors.map((c) => `❌ ${c}`), ...x.warnings.map((c) => `⚠️ ${c}`)].join('<br>');
    return `| [${e.id}](${e.file}) | ${cell(e.description)} | ${x.opens ? 'yes' : 'no'} | ${x.pages} / ${x.idevices} | ${codes} |`;
  });
  return [
    '# Corpus',
    '',
    'Generated by `bun run generate` from `src/cases.ts`; do not edit. Expected results: [index.json](index.json),',
    'described in [docs/expected-results.md](../docs/expected-results.md).',
    '',
    '| Case | What it is | Opens in eXeLearning | Pages / iDevices | Diagnostics |',
    '| --- | --- | --- | --- | --- |',
    ...rows,
    '',
    '## Pairs',
    '',
    'A case and a variant of it with one known change, for tools that compare or transform packages.',
    '',
    '| Pair | Variant of | What changed | Same content | Same, ignoring resource paths |',
    '| --- | --- | --- | --- | --- |',
    ...pairs.map(
      (p) =>
        `| [${p.id}](${p.file}) | [${p.base.replace(/\.[a-z]+$/, '')}](${p.base}) | ${cell(p.description)} | ${p.expected.equal ? 'yes' : 'no'} | ${p.expected.equalIgnoringResourcePaths ? 'yes' : 'no'} |`,
    ),
    '',
    '## Hostile',
    '',
    'Packages that a platform that extracts and serves them must refuse, although eXeLearning may open them.',
    '[entry-names.json](entry-names.json) has the names of files that must be accepted or refused.',
    '',
    '| Package | What it is | Opens in eXeLearning | Refuse because |',
    '| --- | --- | --- | --- |',
    ...hostile.map(
      (h) =>
        `| [${h.id}](${h.file}) | ${cell(h.description)} | ${h.expected.opens ? 'yes' : 'no'} | ${h.expected.refuse} |`,
    ),
    '',
  ].join('\n');
}

export function buildPair(pair: Pair): { entry: PairEntry; bytes: Uint8Array } {
  const base = CASES.find((c) => c.id === pair.base);
  if (!base) throw new Error(`${pair.id}: unknown base ${pair.base}`);
  const built = base.build(rng(base.seed));
  if (!built.project) throw new Error(`${pair.id}: ${pair.base} has no project model`);
  const project = structuredClone(built.project);
  pair.mutate?.(project);
  const before: Record<string, Uint8Array> = unzipSync(built.bytes);
  let files = { ...before };
  if (pair.mutate) files['content.xml'] = strToU8(contentXml(project));
  if (pair.repack) files = pair.repack(files);
  const bytes = zip(files);
  const [a, b] = [summaryOf(built.project), summaryOf(project)];
  const same = (x: Uint8Array | undefined, y: Uint8Array | undefined): boolean =>
    x !== undefined && y !== undefined && Buffer.from(x).equals(y);
  return {
    bytes,
    entry: {
      id: pair.id,
      file: `${pair.id}.elpx`,
      base: `${base.id}${base.ext ?? '.elpx'}`,
      description: pair.description,
      tags: pair.tags,
      sha256: sha256(bytes),
      size: bytes.length,
      expected: {
        equal: fingerprint(a) === fingerprint(b),
        equalIgnoringResourcePaths: fingerprint(stripResourcePaths(a)) === fingerprint(stripResourcePaths(b)),
        changes: changedPaths(a, b),
        filesChanged: [...new Set([...Object.keys(before), ...Object.keys(files)])]
          .filter((n) => n !== 'content.xml' && !same(before[n], files[n]))
          .sort(),
      },
    },
  };
}

/** The whole corpus in memory: index.json, entry-names.json, README.md and every file, keyed by path under corpus/. */
export function buildAll(): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  const entries = CASES.map((c) => {
    const { entry, bytes } = build(c);
    out.set(entry.file, bytes);
    return entry;
  });
  const pairs = PAIRS.map((p) => {
    const { entry, bytes } = buildPair(p);
    out.set(entry.file, bytes);
    return entry;
  });
  const hostile = HOSTILE.map((h) => {
    const { entry, bytes } = buildHostile(h);
    out.set(entry.file, bytes);
    return entry;
  });
  const json = (value: object): Uint8Array => strToU8(`${JSON.stringify(value, null, 2)}\n`);
  const names: EntryNames = { schemaVersion: SCHEMA_VERSION, names: ENTRY_NAMES };
  out.set(
    'index.json',
    json({ schemaVersion: SCHEMA_VERSION, generator: 'elpx-test-corpus', cases: entries, pairs, hostile }),
  );
  out.set('entry-names.json', json(names));
  out.set('README.md', strToU8(table(entries, pairs, hostile)));
  return out;
}
