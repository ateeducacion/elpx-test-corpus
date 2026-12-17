import { type Element } from '@xmldom/xmldom';
import type { Project, Props } from './elpx.js';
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
export declare function openPackage(bytes: Uint8Array): Files;
export declare function detectVariant(files: Files): Variant | null;
/** Parses content.xml (strictly: any well-formedness error throws). */
export declare function parseContentXml(xml: string): Element;
/** Summary of a v4 or v3 package. Throws for anything eXeLearning 4 could not open, and for legacy .elp. */
export declare function summarize(bytes: Uint8Array): Summary;
/** The summary a project model must produce once written; the generator's independent oracle. */
export declare function summaryOf(p: Project): Summary;
/** Metadata that changes on every save or is a cache, not content: the save time and the thumbnail copy (upstream leak). */
export declare const VOLATILE_METADATA: string[];
/**
 * The summary with every resource reference replaced by a placeholder. Two packages that are equal
 * after this differ at most in where their files live: what renaming, moving, merging or converting
 * resources legitimately changes.
 */
export declare const stripResourcePaths: (s: Summary) => Summary;
export declare const fingerprint: (s: Summary) => string;
/** Human-readable differences between two summaries; empty when they are semantically equal. */
export declare const compare: (a: Summary, b: Summary) => string[];
/** `compare` without the values: `changed pages[id].title`, `added pages[id]`… */
export declare const changedPaths: (a: Summary, b: Summary) => string[];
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
/** The package path a `{{context_path}}/<path>` reference points at, in its long or its short form. */
export declare const resourcePath: (reference: string) => string;
/** The decoded package paths referenced by the two iDevice fields. */
export declare const resourceReferences: (html: string, json: string) => string[];
/**
 * The resources of any package: what it carries and what its htmlView and jsonProperties refer to.
 * References hidden in XOR-obfuscated DataGame payloads are not read; their sibling link anchors are.
 * Every reference is taken as eXeLearning's export takes it, as a file under content/resources/.
 * Throws, like summarize, for a package that cannot be read (not a ZIP, no content.xml, malformed
 * XML, legacy .elp, unsafe entry path).
 */
export declare function resourcesOf(bytes: Uint8Array): Resources;
