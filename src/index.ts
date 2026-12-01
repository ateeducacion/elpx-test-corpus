// Library entry: read packages the way the corpus does, and compare them semantically.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Entry, PairEntry } from './corpus.ts';

export { CASES, PAIRS } from './cases.ts';
export { buildAll, type Entry, type Expected, type PairEntry, SCHEMA_VERSION } from './corpus.ts';
export {
  changedPaths,
  compare,
  detectVariant,
  fingerprint,
  openPackage,
  type Resources,
  resourcesOf,
  stripResourcePaths,
  type Summary,
  summarize,
  type Variant,
  VOLATILE_METADATA,
} from './summary.ts';

/** Absolute path of a file of the committed corpus, e.g. `corpusPath('valid/minimal.elpx')`. */
export const corpusPath = (file = ''): string => join(fileURLToPath(new URL('../corpus/', import.meta.url)), file);

/** corpus/index.json, typed. */
export const loadIndex = (): { schemaVersion: number; cases: Entry[]; pairs: PairEntry[] } =>
  JSON.parse(readFileSync(corpusPath('index.json'), 'utf8'));

/** The bytes of a corpus file. */
export const readCorpusFile = (file: string): Uint8Array => new Uint8Array(readFileSync(corpusPath(file)));
