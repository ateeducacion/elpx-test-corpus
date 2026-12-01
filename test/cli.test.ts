import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const cli = (...args: string[]) =>
  spawnSync('bun', [join(import.meta.dir, '../src/cli.ts'), ...args], { encoding: 'utf8' });
const file = (name: string): string => join(import.meta.dir, '../corpus', name);

test('check: the committed corpus is what the generator writes', () => {
  const r = cli('check');
  expect(r.stderr).toBe('');
  expect(r.status).toBe(0);
});

test('compare: same package is equal, different packages are not', () => {
  expect(cli('compare', file('valid/minimal.elpx'), file('edge/wrapped-in-folder.elpx')).status).toBe(1);
  const same = cli('compare', file('valid/minimal.elpx'), file('valid/minimal.elpx'));
  expect([same.status, same.stdout.trim()]).toEqual([0, 'Same content, metadata and navigation.']);
});

test('summary prints the fingerprint from index.json', async () => {
  const index = await Bun.file(file('index.json')).json();
  const minimal = index.cases.find((c: { id: string }) => c.id === 'valid/minimal');
  expect(JSON.parse(cli('summary', file('valid/minimal.elpx')).stdout).fingerprint).toBe(minimal.expected.fingerprint);
});

test('usage', () => {
  expect(cli().status).toBe(0);
  expect(cli('nope').status).toBe(2);
});
