import type { Entry, PairEntry } from './corpus.js';
export { CASES, PAIRS } from './cases.js';
export { buildAll, type Entry, type Expected, type PairEntry, SCHEMA_VERSION } from './corpus.js';
export { changedPaths, compare, detectVariant, fingerprint, openPackage, type Resources, resourcesOf, stripResourcePaths, type Summary, summarize, type Variant, VOLATILE_METADATA, } from './summary.js';
/** Absolute path of a file of the committed corpus, e.g. `corpusPath('valid/minimal.elpx')`. */
export declare const corpusPath: (file?: string) => string;
/** corpus/index.json, typed. */
export declare const loadIndex: () => {
    schemaVersion: number;
    cases: Entry[];
    pairs: PairEntry[];
};
/** The bytes of a corpus file. */
export declare const readCorpusFile: (file: string) => Uint8Array;
