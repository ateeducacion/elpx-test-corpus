import { type Project, type Rng } from './elpx.js';
export type Category = 'valid' | 'edge' | 'invalid';
export interface Case {
    /** `<category>/<name>`; also the path of the file under corpus/, without extension. */
    id: string;
    seed: number;
    description: string;
    tags: string[];
    /** Defaults to `.elpx`. */
    ext?: string;
    /** Would eXeLearning 4's importer open it? */
    opens: boolean;
    /** Diagnostic codes a validator should report (docs/expected-results.md). Resource codes are added automatically. */
    errors?: string[];
    warnings?: string[];
    /** `project` is the model of the content; for a legacy .elp, what eXeLearning 4 makes of it. */
    build(r: Rng): {
        bytes: Uint8Array;
        project?: Project;
    };
}
export declare const category: (c: Case) => Category;
/** eXeLearning's `helpers.encrypt`: XOR 146 per UTF-16 code unit, then legacy `escape()`. */
export declare const xor146: (s: string) => string;
/** One curriculum element as the lomloe editor stores it in `lomloeSelections`. */
type LomloeSelection = Record<string, unknown> & {
    type: string;
};
/** The official text, as curriculo_lomloe_canarias v1.1.5 has it; the dataset dropped its first word. */
export declare const B6RO01CE3_3_OFFICIAL = "Identificar oportunidades de desarrollo personal, social, acad\u00E9mico o profesional relacionadas con el \u00E1mbito art\u00EDstico, comprendiendo su valor a\u00F1adido y expresando la opini\u00F3n personal de forma cr\u00EDtica y respetuosa.";
/** `generateSummaryHtml()` of the lomloe editor (lomloe/edition/lomloe.js), with its English UI strings. */
export declare function lomloeSummary(sels: LomloeSelection[]): string;
export declare const CASES: Case[];
/**
 * Resources a project's HTML and JSON reference, as package paths, decoded. Both forms count:
 * `{{context_path}}/content/resources/<path>` and the short `{{context_path}}/<path>`.
 */
export declare function referencedResources(p: Project): string[];
/** A variant of a case with one known change, for tools that compare or transform packages. */
export interface Pair {
    /** `pairs/<name>`; the variant is written to corpus/<id>.elpx. */
    id: string;
    /** Id of the case it is a variant of. */
    base: string;
    description: string;
    tags: string[];
    /** Changes the project model; content.xml is rewritten from it. */
    mutate?(p: Project): void;
    /** Changes the package files, after content.xml is rewritten. */
    repack?(files: Record<string, Uint8Array>): Record<string, Uint8Array>;
}
export declare const PAIRS: Pair[];
export {};
