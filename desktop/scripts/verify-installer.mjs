import { createHash, createPublicKey, verify } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
const config = JSON.parse(fs.readFileSync(path.join(root, 'src-tauri/tauri.conf.json'), 'utf8'));
const name = 'AuraMusic_' + config.version + '_x64-setup.exe';
const file = path.join(root, 'src-tauri/target/release/bundle/nsis', name);
const bytes = fs.readFileSync(file);
const decode = (text) => Buffer.from(text, 'base64');
const lines = (text) => decode(text).toString('utf8').trim().split(/\r?\n/);
const key = decode(lines(config.plugins.updater.pubkey)[1]);
const [, encoded, comment, globalSignature] = lines(fs.readFileSync(file + '.sig', 'utf8'));
const packet = decode(encoded);
const signature = packet.subarray(10);
const trusted = comment.slice('trusted comment: '.length);

// Tauri's prehashed Minisign format uses a detached signature and a second
// signature over the first signature plus the exact trusted comment.
const publicKey = createPublicKey({
  key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), key.subarray(10)]),
  format: 'der', type: 'spki',
});
if (packet.subarray(0, 2).toString() !== 'ED' ||
    !packet.subarray(2, 10).equals(key.subarray(2, 10)) ||
    !verify(null, createHash('blake2b512').update(bytes).digest(), publicKey, signature) ||
    !verify(null, Buffer.concat([signature, Buffer.from(trusted)]), publicKey, decode(globalSignature)) ||
    !comment.startsWith('trusted comment: ') ||
    !trusted.split('\t').includes('version:' + config.version) ||
    !trusted.split('\t').includes('file:' + name)) {
  throw new Error('The installer signature, filename or version does not match the updater configuration.');
}
console.log('Verified updater signature for', name);
const built = fs.statSync(file).mtimeMs;
const inputs = ['src', 'src-tauri/src', 'src-tauri/nsis', 'src-tauri/icons', 'src-tauri/capabilities',
  'src-tauri/tauri.conf.json', 'src-tauri/build.rs', 'src-tauri/Cargo.toml', 'src-tauri/Cargo.lock',
  'src-tauri/lib/libmpv-2.dll', 'index.html', 'vite.config.ts', 'package-lock.json', 'package.json', 'THIRD-PARTY-NOTICES.md'];
function check(input) {
  const entry = path.join(root, input);
  const stat = fs.statSync(entry);
  if (stat.isDirectory()) {
    for (const child of fs.readdirSync(entry)) check(path.join(input, child));
  } else if (stat.mtimeMs > built) {
    throw new Error(input + ' is newer than the installer. Run npm run bundle again.');
  }
}
inputs.forEach(check);
console.log('SHA-256', createHash('sha256').update(bytes).digest('hex'));
