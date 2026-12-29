import {readFile, readdir} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import {expect, it} from 'vitest';
import {shippedModel} from '../furnitureModelAssets';

const LIMIT = 500_000;

it('keeps every furniture model small enough to download on a phone', async () => {
  const directory = new URL('../../src/data/furniture/variants/', import.meta.url);
  const files = (await readdir(directory)).filter(file => file.endsWith('.json'));
  const sizes = await Promise.all(files.map(async file => ({file, bytes:gzipSync(shippedModel(await readFile(new URL(file, directory), 'utf8'))).length})));
  expect(sizes.length).toBeGreaterThan(0);
  expect(sizes.filter(({bytes}) => bytes > LIMIT)).toEqual([]);
});
