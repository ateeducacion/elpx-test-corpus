// Tiny, valid, deterministic media files. Pure JS (fflate), so the bytes do not depend on the runtime's zlib.
import { strToU8, zlibSync } from 'fflate';

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (b: Uint8Array): number => {
  let c = 0xffffffff;
  for (const x of b) c = (CRC[(c ^ x) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const be32 = (n: number): number[] => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const le = (n: number, bytes: number): number[] => Array.from({ length: bytes }, (_, i) => (n >>> (8 * i)) & 255);

/** A solid-colour RGB PNG. `level` changes the bytes, not the pixels. */
export function png(rgb: [number, number, number], w = 16, h = 16, level: 0 | 9 = 9): Uint8Array {
  const chunk = (type: string, data: Uint8Array): number[] => {
    const td = new Uint8Array([...strToU8(type), ...data]);
    return [...be32(data.length), ...td, ...be32(crc32(td))];
  };
  const raw = new Uint8Array(h * (1 + w * 3));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(rgb, y * (1 + w * 3) + 1 + x * 3);
  return new Uint8Array([
    137,
    80,
    78,
    71,
    13,
    10,
    26,
    10,
    ...chunk('IHDR', new Uint8Array([...be32(w), ...be32(h), 8, 2, 0, 0, 0])),
    ...chunk('IDAT', zlibSync(raw, { level })),
    ...chunk('IEND', new Uint8Array()),
  ]);
}

/** 8 kHz mono 16-bit PCM sine. */
export function wav(seconds: number, hz: number): Uint8Array {
  const n = Math.round(8000 * seconds);
  const pcm: number[] = [];
  for (let i = 0; i < n; i++) pcm.push(...le(Math.round(Math.sin((2 * Math.PI * hz * i) / 8000) * 8000) & 0xffff, 2));
  return new Uint8Array([
    ...strToU8('RIFF'),
    ...le(36 + pcm.length, 4),
    ...strToU8('WAVEfmt '),
    ...le(16, 4),
    ...le(1, 2),
    ...le(1, 2),
    ...le(8000, 4),
    ...le(16000, 4),
    ...le(2, 2),
    ...le(16, 2),
    ...strToU8('data'),
    ...le(pcm.length, 4),
    ...pcm,
  ]);
}

/** A one-page PDF with a line of Helvetica text and a correct xref table. */
export function pdf(text: string): Uint8Array {
  const stream = `BT /F1 12 Tf 20 50 Td (${text.replace(/[()\\]/g, '\\$&')}) Tj ET`;
  const bytes = (s: string): number => strToU8(s).length;
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 100]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>',
    `<</Length ${bytes(stream)}>>\nstream\n${stream}\nendstream`,
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
  ];
  let out = '%PDF-1.4\n';
  const offsets = objects.map((o, i) => {
    const at = bytes(out);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return at;
  });
  const xref = bytes(out);
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`;
  return strToU8(out);
}

export const svg = (label: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"><rect width="120" height="40" fill="#e8f0fe"/><text x="10" y="25" font-family="sans-serif" font-size="14">${label}</text></svg>\n`;
