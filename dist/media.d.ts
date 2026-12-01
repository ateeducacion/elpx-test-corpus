/** A solid-colour RGB PNG. `level` changes the bytes, not the pixels. */
export declare function png(rgb: [number, number, number], w?: number, h?: number, level?: 0 | 9): Uint8Array;
/** 8 kHz mono 16-bit PCM sine. */
export declare function wav(seconds: number, hz: number): Uint8Array;
/** A one-page PDF with a line of Helvetica text and a correct xref table. */
export declare function pdf(text: string): Uint8Array;
export declare const svg: (label: string) => string;
