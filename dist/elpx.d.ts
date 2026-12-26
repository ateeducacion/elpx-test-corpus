import { type ZipOptions } from 'fflate';
export type Rng = () => number;
/** mulberry32: small, fast, and identical on every JS engine. */
export declare function rng(seed: number): Rng;
export declare const int: (r: Rng, min: number, max: number) => number;
export declare const pick: <T>(r: Rng, xs: readonly T[]) => T;
/** `<prefix>-<8 base36>-<9 base36>`, the shape the eXeLearning 4 editor gives pages, blocks and iDevices. */
export declare const newId: (r: Rng, prefix: string) => string;
/** ODE id: 14 digits of timestamp + 6 of [A-Z0-9]. The timestamp is fixed so the id depends only on the seed. */
export declare const newOdeId: (r: Rng) => string;
export type Props = Record<string, string>;
export interface Idevice {
    id: string;
    type: string;
    html: string;
    json: string;
    props: Props;
}
export interface Block {
    id: string;
    name: string;
    props: Props;
    idevices: Idevice[];
}
export interface Page {
    id: string;
    parent: string;
    title: string;
    props: Props;
    blocks: Block[];
}
export interface Project {
    /** v4: eXeLearning 4 (DOCTYPE, namespace, CDATA). v3: the 3.0-era bare `<ode>`, one line, entity-escaped. */
    format: 'v4' | 'v3';
    odeId: string;
    theme: string;
    meta: Props;
    /** null writes no `<odeNavStructures>` at all. */
    pages: Page[] | null;
}
export declare const escapeXml: (s: string) => string;
/** content.xml as eXeLearning writes it (OdeXmlGenerator for v4; the PHP 3.0 writer for v3). */
export declare function contentXml(p: Project): string;
/** A byte-for-byte reproducible ZIP: fixed order (as given), fixed timestamps, fixed levels. `options` is for one entry. */
export declare function zip(files: Record<string, string | Uint8Array>, options?: Record<string, ZipOptions>): Uint8Array;
