import { type Rng } from './elpx.js';
/** Why a platform must refuse a package or a name (docs/expected-results.md). */
export type Refusal = 'COMPRESSION_BOMB' | 'FALSE_SIZE' | 'PATH_TOO_DEEP' | 'SERVER_CONFIG' | 'SERVER_SCRIPT' | 'SYMLINK' | 'UNSAFE_PATH';
export interface Hostile {
    /** `hostile/<name>`; also the path of the file under corpus/, without extension. */
    id: string;
    seed: number;
    description: string;
    tags: string[];
    /** Would eXeLearning 4's importer open it? */
    opens: boolean;
    refuse: Refusal;
    build(r: Rng): Uint8Array;
}
export declare const HOSTILE: Hostile[];
export interface EntryName {
    name: string;
    /** null: a name that must be accepted. */
    refuse: Refusal | null;
    why: string;
}
/** Names of files in a ZIP, for testing the function that accepts or refuses them without making a ZIP. */
export declare const ENTRY_NAMES: EntryName[];
