// dist/ is what other projects import (compiled, with types), and it is committed because they install
// from git. This fails when it is stale: run `bun run build`.
import { expect, test } from 'bun:test';

import * as source from '../src/index.ts';

test('dist/ is built from the current source', async () => {
  const dist = (await import('../dist/index.js')) as typeof source;
  expect(Object.keys(dist).sort()).toEqual(Object.keys(source).sort());
  const [built, expected] = [dist.buildAll(), source.buildAll()];
  expect([...built.keys()]).toEqual([...expected.keys()]);
  for (const [name, bytes] of expected) expect(Buffer.from(built.get(name) as Uint8Array).equals(bytes)).toBe(true);
});

test('importing the library does not change the time zone', () => {
  expect(process.env.TZ).not.toBe('UTC');
});
