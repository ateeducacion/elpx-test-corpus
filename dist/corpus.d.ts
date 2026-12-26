import { type Case, type Pair } from './cases.js';
import { type EntryName, type Hostile, type Refusal } from './hostile.js';
import { type Variant } from './summary.js';
export interface Expected {
    opens: boolean;
    /** No errors. */
    valid: boolean;
    variant: Variant | null;
    pages: number;
    blocks: number;
    idevices: number;
    ideviceTypes: Record<string, number>;
    resources: {
        present: string[];
        referenced: string[];
        missing: string[];
        unused: string[];
    };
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
export declare const SCHEMA_VERSION = 1;
export declare function build(c: Case): {
    entry: Entry;
    bytes: Uint8Array;
};
export declare function buildHostile(h: Hostile): {
    entry: HostileEntry;
    bytes: Uint8Array;
};
export declare function buildPair(pair: Pair): {
    entry: PairEntry;
    bytes: Uint8Array;
};
/** The whole corpus in memory: index.json, entry-names.json, README.md and every file, keyed by path under corpus/. */
export declare function buildAll(): Map<string, Uint8Array>;
