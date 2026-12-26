import type { Entry, EntryNames, HostileEntry, PairEntry } from './corpus.js';
export { CASES, PAIRS } from './cases.js';
export { buildAll, type Entry, type EntryNames, type Expected, type HostileEntry, type PairEntry, SCHEMA_VERSION, } from './corpus.js';
export { ENTRY_NAMES, type EntryName, HOSTILE, type Refusal } from './hostile.js';
export { changedPaths, compare, detectVariant, fingerprint, openPackage, type Resources, resourcesOf, stripResourcePaths, type Summary, summarize, type Variant, VOLATILE_METADATA, } from './summary.js';
/** Absolute path of a file of the committed corpus, e.g. `corpusPath('valid/minimal.elpx')`. */
export declare const corpusPath: (file?: string) => string;
/** corpus/index.json, typed. */
export declare const loadIndex: () => {
    schemaVersion: number;
    cases: Entry[];
    pairs: PairEntry[];
    hostile: HostileEntry[];
};
/** corpus/entry-names.json, typed. */
export declare const loadEntryNames: () => EntryNames;
/** The bytes of a corpus file. */
export declare const readCorpusFile: (file: string) => Uint8Array;
