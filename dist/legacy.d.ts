import { type Project, type Rng } from './elpx.js';
/** A byte string. A JS string is a `unicode`, an array a list and a plain object a dictionary. */
declare class Str {
    readonly value: string;
    constructor(value: string);
}
/** The `unicode` with the HTML of a field, which eXe marks with content="true". */
declare class Html {
    readonly value: string;
    constructor(value: string);
}
declare class Tuple {
    readonly items: Value[];
    constructor(items: Value[]);
}
declare class Instance {
    readonly cls: string;
    dict: Fields;
    constructor(cls: string, dict: Fields);
}
type Fields = {
    [key: string]: Value;
};
type Value = string | number | boolean | null | Value[] | Fields | Str | Html | Tuple | Instance;
export interface LegacyIdevice {
    object: Instance;
    /** The iDevice type eXeLearning 4 turns it into, and the HTML (texts and files) that has to survive. */
    type: string;
    html: string;
}
export declare const freeText: (r: Rng, title: string, html: string) => LegacyIdevice;
export declare const reflection: (r: Rng, title: string, question: string, button: string, answer: string) => LegacyIdevice;
/** `activities`: the task, the caption of its feedback button, the feedback. */
export declare const caseStudy: (r: Rng, title: string, story: string, activities: [string, string, string][]) => LegacyIdevice;
export interface LegacyStatement {
    text: string;
    correct: boolean;
    feedback: string;
    hint: string;
}
export declare const trueFalse: (r: Rng, title: string, instructions: string, statements: LegacyStatement[]) => LegacyIdevice;
/** One right answer; every option has its own feedback. */
export declare const multiChoice: (r: Rng, title: string, text: string, hint: string, options: [string, boolean, string][]) => LegacyIdevice;
/** Several right answers; the feedback belongs to the question. */
export declare const multiSelect: (r: Rng, title: string, text: string, options: [string, boolean][], feedback: string) => LegacyIdevice;
/** Fill in the gaps: the words to guess are the underlined ones. */
export declare const cloze: (r: Rng, title: string, instructions: string, html: string, feedback: string) => LegacyIdevice;
/** `images`: the file, its thumbnail, the caption and the size in pixels. */
export declare const gallery: (r: Rng, title: string, images: {
    file: string;
    thumbnail: string;
    caption: string;
    size: [number, number];
}[]) => LegacyIdevice;
export declare const fileAttachment: (r: Rng, title: string, intro: string, file: string, description: string) => LegacyIdevice;
export declare const externalUrl: (title: string, url: string, height: 200 | 300 | 500 | 800) => LegacyIdevice;
/** iDevices eXe 2.9 loads from a folder: they keep everything in the HTML of one field. */
declare const JS: {
    text: {
        dir: string;
        name: string;
        class: string;
        category: string;
    };
    guess: {
        dir: string;
        name: string;
        class: string;
        category: string;
    };
};
/** `type` is the one eXeLearning 4 gives it. */
export declare const jsIdevice: (r: Rng, title: string, type: keyof typeof JS, html: string) => LegacyIdevice;
export interface LegacyPage {
    title: string;
    idevices: LegacyIdevice[];
    children?: LegacyPage[];
}
/**
 * A .elp with its resources at the root of the ZIP, and the project eXeLearning 4 makes of it: one block for
 * each iDevice, and the children of the first page moved up to its level. Its ids are placeholders, because
 * eXeLearning creates new ones every time it imports the file.
 */
export declare function legacyPackage(meta: {
    title: string;
    author: string;
    description: string;
    lang: string;
    name: string;
}, root: LegacyPage, files: Record<string, string | Uint8Array>): {
    bytes: Uint8Array;
    project: Project;
};
/** A link to a page: 2.x points at its titles from the root down, not at its id. */
export declare const nodeLink: (...titles: string[]) => string;
export {};
