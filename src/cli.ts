#!/usr/bin/env bun
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

import { buildAll } from './corpus.ts';
import { compare, fingerprint, summarize } from './summary.ts';

const CORPUS = join(import.meta.dir, '..', 'corpus');
/** index.json, entry-names.json and README.md. */
const NOT_PACKAGES = 3;
const USAGE = `elpx-corpus <command>

  generate              Rebuild corpus/ from src/cases.ts
  check                 Fail if corpus/ differs from what generate would write
  summary <file>        Print the semantic summary and fingerprint of a package
  compare <a> <b>       Exit 1 if two packages differ in content, metadata or navigation
`;

const listFiles = (dir: string): string[] =>
  !existsSync(dir)
    ? []
    : readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((d) => d.isFile())
        .map((d) => relative(CORPUS, join(d.parentPath, d.name)))
        .sort();

const [cmd, a, b] = process.argv.slice(2);

if (cmd === 'generate') {
  const files = buildAll();
  rmSync(CORPUS, { recursive: true, force: true });
  for (const [name, bytes] of files) {
    mkdirSync(dirname(join(CORPUS, name)), { recursive: true });
    writeFileSync(join(CORPUS, name), bytes);
  }
  console.log(`Wrote ${files.size - NOT_PACKAGES} packages to corpus/`);
} else if (cmd === 'check') {
  const want = buildAll();
  const have = listFiles(CORPUS);
  const problems = [
    ...[...want.keys()].filter((n) => !have.includes(n)).map((n) => `missing ${n}`),
    ...have.filter((n) => !want.has(n)).map((n) => `unexpected ${n}`),
    ...have
      .filter((n) => want.has(n) && !Buffer.from(readFileSync(join(CORPUS, n))).equals(want.get(n) as Uint8Array))
      .map((n) => `differs ${n}`),
  ];
  if (problems.length) {
    console.error(`${problems.join('\n')}\n\ncorpus/ is out of date or not reproducible: run \`bun run generate\`.`);
    process.exit(1);
  }
  console.log(`corpus/ is up to date (${want.size - NOT_PACKAGES} packages)`);
} else if (cmd === 'summary' && a) {
  const s = summarize(readFileSync(a));
  console.log(JSON.stringify({ fingerprint: fingerprint(s), summary: s }, null, 2));
} else if (cmd === 'compare' && a && b) {
  const diffs = compare(summarize(readFileSync(a)), summarize(readFileSync(b)));
  if (diffs.length) {
    console.log(diffs.join('\n'));
    process.exit(1);
  }
  console.log('Same content, metadata and navigation.');
} else {
  process.stdout.write(USAGE);
  process.exit(cmd ? 2 : 0);
}
