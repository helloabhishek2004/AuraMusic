import { verify } from 'node:crypto';
import { readFileSync } from 'node:fs';

const feeds = new Map([['auramusic-android-7', 'ota-android-7'], ['auramusic-android-8', 'ota-android-8'], ['auramusic-android-9', 'ota-android-9']]);
const certificate = readFileSync(new URL('../certs/certificate.pem', import.meta.url));
const headers = {
  'expo-protocol-version': '1',
  'expo-sfv-version': '0',
  'cache-control': 'private, max-age=0',
  vary: 'expo-platform, expo-runtime-version, expo-channel-name',
};

export default async function handler(request, response) {
  for (const [key, value] of Object.entries(headers)) response.setHeader(key, value);
  const finish = (status) => {
    response.statusCode = status;
    response.end();
  };

  if (request.method !== 'GET') {
    response.setHeader('allow', 'GET');
    return finish(405);
  }
  const runtime = request.headers['expo-runtime-version'];
  const feed = feeds.get(runtime);
  if (request.headers['expo-platform'] !== 'android' ||
      !feed ||
      request.headers['expo-channel-name'] !== 'production') return finish(204);

  const updateRoot = `https://raw.githubusercontent.com/helloabhishek2004/AuraMusic/${feed}`;
  try {
    const [manifestResult, signatureResult] = await Promise.all([
      fetch(`${updateRoot}/manifest.json`, { signal: AbortSignal.timeout(3500) }),
      fetch(`${updateRoot}/manifest.sig`, { signal: AbortSignal.timeout(3500) }),
    ]);
    if (manifestResult.status === 404 && signatureResult.status === 404) return finish(204);
    if (!manifestResult.ok || !signatureResult.ok) return finish(503);

    const manifestBytes = Buffer.from(await manifestResult.arrayBuffer());
    const signature = (await signatureResult.text()).trim();
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(signature) ||
        !verify('RSA-SHA256', manifestBytes, certificate, Buffer.from(signature, 'base64'))) return finish(503);
    const manifest = JSON.parse(manifestBytes.toString('utf8'));
    if (manifest.runtimeVersion !== runtime) return finish(204);
    if (manifest.id === request.headers['expo-current-update-id']) return finish(204);

    response.setHeader('content-type', 'application/expo+json');
    response.setHeader('expo-signature', `sig="${signature}", keyid="main", alg="rsa-v1_5-sha256"`);
    response.end(manifestBytes);
  } catch {
    return finish(503);
  }
}
