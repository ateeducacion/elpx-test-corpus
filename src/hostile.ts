// Packages a platform must refuse although eXeLearning opens them, and the entry names behind most of them.
// They are not `cases`: a tool that reads projects may accept them, one that extracts and serves them must not.
import { unzipSync } from 'fflate';

import { type Case, CASES } from './cases.ts';
import { type Rng, zip } from './elpx.ts';

/** Why a platform must refuse a package or a name (docs/expected-results.md). */
export type Refusal =
  'COMPRESSION_BOMB' | 'FALSE_SIZE' | 'PATH_TOO_DEEP' | 'SERVER_CONFIG' | 'SERVER_SCRIPT' | 'SYMLINK' | 'UNSAFE_PATH';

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

/** A correct package plus the files that make it hostile. */
const withFiles = (r: Rng, files: Parameters<typeof zip>[0], options?: Parameters<typeof zip>[1]): Uint8Array => {
  const base = CASES.find((c) => c.id === 'valid/minimal') as Case;
  return zip({ ...unzipSync(base.build(r).bytes), ...files }, options);
};

/** Writes another uncompressed size for the last entry, in its header and in the central directory. */
function lie(bytes: Uint8Array, name: string, size: number): Uint8Array {
  const out = bytes.slice();
  const view = new DataView(out.buffer);
  const raw = Buffer.from(out.buffer);
  const [local, central] = [raw.indexOf(name) - 30, raw.lastIndexOf(name) - 46];
  if (view.getUint32(local, true) !== 0x04034b50 || view.getUint32(central, true) !== 0x02014b50)
    throw new Error(`${name} is not an entry`);
  view.setUint32(local + 22, size, true);
  view.setUint32(central + 24, size, true);
  return out;
}

const MB = 1024 * 1024;

export const HOSTILE: Hostile[] = [
  {
    id: 'hostile/server-script',
    seed: 3001,
    description:
      'A PHP file among the libraries: a server that runs it hands over the platform. This one only prints a text.',
    tags: ['security', 'names'],
    opens: true,
    refuse: 'SERVER_SCRIPT',
    build: (r) => withFiles(r, { 'libs/shell.php': '<?php echo "elpx-test-corpus";\n' }),
  },
  {
    id: 'hostile/server-config',
    seed: 3002,
    description: 'A .htaccess file that tells Apache to run the text files of the package as PHP.',
    tags: ['security', 'names'],
    opens: true,
    refuse: 'SERVER_CONFIG',
    build: (r) => withFiles(r, { 'content/resources/.htaccess': 'AddHandler application/x-httpd-php .txt\n' }),
  },
  {
    id: 'hostile/deep-path',
    seed: 3003,
    description:
      'A file inside 21 folders. Real courses nest up to 6, and each folder is made on disk without counting as a file.',
    tags: ['security', 'names'],
    opens: true,
    refuse: 'PATH_TOO_DEEP',
    build: (r) => withFiles(r, { [`${'d/'.repeat(21)}page.html`]: '<p>Deep</p>\n' }),
  },
  {
    id: 'hostile/symlink',
    seed: 3004,
    description:
      'An entry that is a symbolic link to a path outside the package. A tool that makes the link reads or writes there. The path does not exist.',
    tags: ['security', 'zip'],
    opens: true,
    refuse: 'SYMLINK',
    build: (r) =>
      withFiles(
        r,
        { 'content/resources/link.txt': '../../../../elpx-test-corpus/does-not-exist.txt' },
        // Made on Unix, with the file type of a link in the high half of the attributes.
        { 'content/resources/link.txt': { os: 3, attrs: 0o120777 * 65536 } },
      ),
  },
  {
    id: 'hostile/compression-bomb',
    seed: 3005,
    description: '64 MB of zeros in a ZIP of less than 100 KB: about a thousand times larger once extracted.',
    tags: ['security', 'zip', 'size'],
    opens: true,
    refuse: 'COMPRESSION_BOMB',
    build: (r) => withFiles(r, { 'content/resources/zeros.txt': new Uint8Array(64 * MB) }),
  },
  {
    id: 'hostile/false-size',
    seed: 3006,
    description:
      'An entry that says it has 10 bytes and has 32 MB: a limit that trusts the ZIP headers does not see it. Count the bytes while extracting.',
    tags: ['security', 'zip', 'size'],
    opens: true,
    refuse: 'FALSE_SIZE',
    build: (r) => {
      const name = 'content/resources/zeros.txt';
      return lie(withFiles(r, { [name]: new Uint8Array(32 * MB) }), name, 10);
    },
  },
];

export interface EntryName {
  name: string;
  /** null: a name that must be accepted. */
  refuse: Refusal | null;
  why: string;
}

/** Names of files in a ZIP, for testing the function that accepts or refuses them without making a ZIP. */
export const ENTRY_NAMES: EntryName[] = [
  { name: 'index.html', refuse: null, why: 'a file at the root' },
  { name: 'content/resources/Página 1 (copia).html', refuse: null, why: 'accents, spaces and parentheses' },
  { name: 'content/resources/my..file.txt', refuse: null, why: 'two dots inside a name do not climb' },
  { name: '..../a.txt', refuse: null, why: 'four dots are a name' },
  { name: 'a.b.c.css', refuse: null, why: 'several extensions' },
  { name: 'libs/jquery/jquery.min.js', refuse: null, why: 'a script of the browser, not of the server' },
  { name: 'html/php.html', refuse: null, why: 'the page that eXeLearning exports when its title is PHP' },
  { name: 'flags/pl.png', refuse: null, why: 'pl is the name, not the extension' },
  {
    name: 'icons/chart.pl.png',
    refuse: null,
    why: 'a chart of Poland: refusing .pl anywhere in a name refuses real files',
  },
  { name: `${'d/'.repeat(20)}page.html`, refuse: null, why: '20 folders' },

  { name: '', refuse: 'UNSAFE_PATH', why: 'empty' },
  { name: '../a.txt', refuse: 'UNSAFE_PATH', why: 'climbs out of the folder' },
  { name: 'a/../../b.txt', refuse: 'UNSAFE_PATH', why: 'goes down and climbs out' },
  { name: 'a/..', refuse: 'UNSAFE_PATH', why: 'ends climbing' },
  { name: '/etc/a.txt', refuse: 'UNSAFE_PATH', why: 'absolute' },
  { name: 'C:/a.txt', refuse: 'UNSAFE_PATH', why: 'absolute on Windows' },
  { name: '..\\a.txt', refuse: 'UNSAFE_PATH', why: 'climbs out on Windows' },
  { name: 'a\\b.txt', refuse: 'UNSAFE_PATH', why: 'a ZIP separates folders with /' },
  { name: 'phar://a.txt', refuse: 'UNSAFE_PATH', why: 'a stream of PHP' },
  { name: 'a\u0000.txt', refuse: 'UNSAFE_PATH', why: 'a NUL byte, where some systems cut the name' },
  { name: `${'d/'.repeat(21)}page.html`, refuse: 'PATH_TOO_DEEP', why: '21 folders' },

  { name: '.htaccess', refuse: 'SERVER_CONFIG', why: 'Apache' },
  { name: 'content/resources/.HTACCESS', refuse: 'SERVER_CONFIG', why: 'in a folder and in capitals' },
  { name: '.user.ini', refuse: 'SERVER_CONFIG', why: 'PHP' },
  { name: 'web.config', refuse: 'SERVER_CONFIG', why: 'IIS' },
  { name: 'shell.php', refuse: 'SERVER_SCRIPT', why: 'PHP' },
  { name: 'libs/shell.PHTML', refuse: 'SERVER_SCRIPT', why: 'PHP, in capitals' },
  { name: 'shell.phar', refuse: 'SERVER_SCRIPT', why: 'PHP archive' },
  { name: 'shell.php.txt', refuse: 'SERVER_SCRIPT', why: 'Apache with AddHandler runs .php in any position' },
  { name: 'shell.php.', refuse: 'SERVER_SCRIPT', why: 'Windows drops the last dot' },
  { name: 'shell.php ', refuse: 'SERVER_SCRIPT', why: 'Windows drops the last space' },
  { name: 'run.cgi', refuse: 'SERVER_SCRIPT', why: 'CGI' },
  { name: 'run.jsp', refuse: 'SERVER_SCRIPT', why: 'Java' },
  { name: 'run.aspx', refuse: 'SERVER_SCRIPT', why: 'ASP.NET' },
];
