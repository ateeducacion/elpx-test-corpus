// Rebuilds the published pages that a case ships: EXELEARNING_DIR=/path/to/exelearning bun scripts/player.ts <case id> <output.zip>
// The output holds what eXeLearning's exporter adds to the case: pages, iDevice runtimes, libraries and licences.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { strFromU8, strToU8, unzipSync } from 'fflate';

import { zip } from '../src/elpx.ts';
import { corpusPath, summarize } from '../src/index.ts';

const exe = process.env.EXELEARNING_DIR;
const [id, output] = process.argv.slice(2);
if (!exe || !id || !output)
  throw new Error('Usage: EXELEARNING_DIR=<dir> bun scripts/player.ts <case id> <output.zip>');

const dir = mkdtempSync(join(tmpdir(), 'elpx-player-'));
try {
  const exported = join(dir, 'export.elpx');
  const run = spawnSync('bun', ['run', 'src/cli/index.ts', 'elp:export', corpusPath(`${id}.elpx`), exported, 'elpx'], {
    cwd: exe,
    encoding: 'utf8',
  });
  if (run.status !== 0) throw new Error(`${run.stdout}${run.stderr}`);
  const files: Record<string, Uint8Array> = unzipSync(readFileSync(exported));
  for (const [name, source] of Object.entries({
    'libs/LICENSE.txt': 'LICENSE',
    'libs/THIRD-PARTY-NOTICES.md': 'THIRD-PARTY-NOTICES.md',
    'libs/jquery/LICENSE.txt': 'node_modules/jquery/LICENSE.txt',
    'libs/bootstrap/LICENSE.txt': 'node_modules/bootstrap/LICENSE',
  }))
    files[name] = readFileSync(join(exe, source));
  // eXeLearning 4.0.6: the command line loads the scripts of the 360° viewer in the opposite order to the editor, and
  // then nothing can turn the image ("THREE is not defined").
  for (const [name, bytes] of Object.entries(files)) {
    if (!name.endsWith('.html')) continue;
    const html = strFromU8(bytes);
    const tags = html.match(/<script[^>]*idevices\/three-sixty-viewer\/[^>]*><\/script>/g);
    if (!tags?.[0]?.includes('three-sixty-viewer.js')) continue;
    files[name] = strToU8(
      html.replace(/<script[^>]*idevices\/three-sixty-viewer\/[^>]*><\/script>/g, () => tags.pop()!),
    );
  }
  // The case writes the rest itself: the project, its resources and, when it has one, its own theme.
  const ownTheme = summarize(readFileSync(exported)).metadata.pp_theme !== 'base';
  const names = Object.keys(files)
    .filter((n) => !/^content(\.|\/resources\/)/.test(n) && !(ownTheme && n.startsWith('theme/')))
    .sort();
  writeFileSync(output, zip(Object.fromEntries(names.map((n) => [n, files[n] as Uint8Array]))));
  console.log(`${output}: ${names.length} files`);
} finally {
  rmSync(dir, { recursive: true });
}
