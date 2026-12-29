import {readFile} from 'node:fs/promises';
import {basename} from 'node:path';
import {createHash} from 'node:crypto';
import type {Plugin} from 'vite';

/**
 * Mesh points are exported with 17 digits. 0.01 mm looks the same and halves the download; 0.1 mm already
 * tilts the shading of finely divided meshes. Everything else is checked against the catalog, so it stays exact.
 */
function roundMeshPoints(key: string, value: unknown): unknown {
  if (key !== 'vertices' || !Array.isArray(value)) return value;
  // `+ 0` turns -0 into 0.
  return value.map(point => typeof point === 'number' ? Math.round(point * 1e5) / 1e5 + 0 : point);
}

/** The model as it is downloaded. */
export function shippedModel(json: string): string {
  return JSON.stringify(JSON.parse(json), roundMeshPoints);
}

/** Compact model JSON before hashing; source geometry and development files stay intact. */
export function furnitureModelAssets(): Plugin {
  let base = '/';
  let assetsDir = 'assets';
  return {
    name:'roomfit-furniture-model-assets',
    enforce:'pre',
    apply:'build',
    configResolved(config) { base = config.base; assetsDir = config.build.assetsDir; },
    async load(id) {
      const [file, query] = id.split('?');
      if (!/\/data\/furniture\/variants\/[^/]+\.json$/.test(file) || !new URLSearchParams(query).has('url')) return;
      const source = shippedModel(await readFile(file, 'utf8'));
      const hash = createHash('sha256').update(source).digest('hex').slice(0, 12);
      const fileName = `${assetsDir}/${basename(file, '.json')}-${hash}.json`;
      this.emitFile({type:'asset', fileName, source});
      // RoomFit uses a root-based Vite base; literals also work in classic Workers.
      return `export default ${JSON.stringify(`${base}${fileName}`)};`;
    },
  };
}
