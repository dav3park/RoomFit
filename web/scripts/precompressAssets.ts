import {readFile, readdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {gzip} from 'node:zlib';
import type {Plugin} from 'vite';

const compress = promisify(gzip);
const TEXT = /\.(js|css|json|svg)$/;
/** Below about one network packet there is nothing to win. */
const MIN_BYTES = 1400;

/**
 * Writes `<file>.gz` next to every text asset, for nginx's `gzip_static` (see web-deploy.yml).
 *
 * Only the hashed files in the assets folder: a deploy never deletes old files, so a `.gz` of `index.html` left
 * behind by an earlier release would be served instead of the new page.
 */
export function precompressAssets(): Plugin {
  let assetsDir = 'assets';
  return {
    name:'roomfit-precompress-assets',
    apply:'build',
    configResolved(config) { assetsDir = config.build.assetsDir; },
    async writeBundle({dir}) {
      if (!dir) return;
      const directory = join(dir, assetsDir);
      const names = await readdir(directory);
      await Promise.all(names.filter(name => TEXT.test(name)).map(async name => {
        const source = await readFile(join(directory, name));
        if (source.length >= MIN_BYTES) await writeFile(join(directory, `${name}.gz`), await compress(source, {level:9}));
      }));
    },
  };
}
