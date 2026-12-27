import { createHash, randomUUID, sign, verify } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';

const [exportDirectory, outputDirectory, keyPath] = process.argv.slice(2);
if (!exportDirectory || !outputDirectory || !keyPath) {
  throw new Error('Usage: node scripts/pack-android-update.mjs EXPO_EXPORT OUTPUT PRIVATE_KEY');
}

const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'));
const { expo: config } = await readJson(new URL('../app.json', import.meta.url));
const metadata = (await readJson(join(exportDirectory, 'metadata.json'))).fileMetadata?.android;
if (!metadata?.bundle?.endsWith('.hbc') || !Array.isArray(metadata.assets)) {
  throw new Error('A production Android Expo export with a Hermes bundle is required.');
}

const key = await readFile(keyPath);
const certificate = await readFile(new URL('../certs/certificate.pem', import.meta.url));
const challenge = Buffer.from('AuraMusic update signing key check');
if (!verify('RSA-SHA256', challenge, certificate, sign('RSA-SHA256', challenge, key))) {
  throw new Error('The private key does not match the certificate in the app.');
}

const id = randomUUID();
if (config.runtimeVersion !== 'auramusic-android-' + config.android.versionCode) throw new Error('Unexpected runtime');
const updateRoot = `https://raw.githubusercontent.com/helloabhishek2004/AuraMusic/ota-android-${config.android.versionCode}`;
const mimeTypes = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  ttf: 'font/ttf',
  otf: 'font/otf',
};
const sourceRoot = resolve(exportDirectory);
const targetRoot = resolve(outputDirectory);
await mkdir(targetRoot);

async function packAsset(sourcePath, extension) {
  const source = resolve(sourceRoot, sourcePath);
  const withinRoot = relative(sourceRoot, source);
  if (withinRoot.startsWith('..') || isAbsolute(withinRoot)) throw new Error('Export asset is outside the export directory.');

  const fileHash = createHash('sha256').update(await readFile(source));
  const hash = fileHash.digest('base64url');
  const ext = extension?.toLowerCase();
  if (ext && !/^[a-z0-9]+$/.test(ext)) throw new Error('Invalid asset extension.');

  const assetPath = ext ? `assets/${hash}.${ext}` : `bundles/${id}.hbc`;
  const target = join(targetRoot, assetPath);
  await mkdir(dirname(target), { recursive: true });
  await copyFile(source, target);

  return {
    hash,
    key: ext ? basename(source) : `bundle-${id}`,
    contentType: ext ? mimeTypes[ext] || 'application/octet-stream' : 'application/javascript',
    ...(ext && { fileExtension: `.${ext}` }),
    url: `${updateRoot}/${assetPath}`,
  };
}

const launchAsset = await packAsset(metadata.bundle);
const assets = await Promise.all(metadata.assets.map(({ path, ext }) => packAsset(path, ext)));
const manifest = JSON.stringify({
  id,
  createdAt: new Date().toISOString(),
  runtimeVersion: config.runtimeVersion,
  launchAsset,
  assets: [...new Map(assets.map((asset) => [asset.key, asset])).values()],
  metadata: {},
  extra: { expoClient: config },
});
await writeFile(join(targetRoot, 'manifest.json'), manifest);
await writeFile(join(targetRoot, 'manifest.sig'), sign('RSA-SHA256', Buffer.from(manifest), key).toString('base64'));
console.log(`Packaged ${assets.length} Android assets for runtime ${config.runtimeVersion}.`);
