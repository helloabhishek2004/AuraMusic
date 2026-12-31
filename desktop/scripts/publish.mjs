// Publishes the installer that "npm run bundle" made. Installed copies then update themselves.
//   npm run publish -- --dry-run   shows what would happen
//   npm run publish                does it
//
// Desktop releases have tags of their own and are never marked "latest": the website and
// older Android versions read that one. Installed copies read latest.json, which is always
// kept at the release "desktop-updates".
import './verify-installer.mjs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const REPO = 'helloabhishek2004/AuraMusic';
const CHANNEL = 'desktop-updates';
const root = path.join(import.meta.dirname, '..');
const dry = process.argv.includes('--dry-run');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'src-tauri/tauri.conf.json'), 'utf8'));
const folder = path.join(root, 'src-tauri/target/release/bundle/nsis');
const setup = path.join(folder, `AuraMusic_${version}_x64-setup.exe`);
const signature = `${setup}.sig`;
for (const file of [setup, signature]) if (!fs.existsSync(file)) throw new Error(`Missing: ${file}. Run "npm run bundle" first.`);
if (fs.statSync(signature).mtimeMs + 1000 < fs.statSync(setup).mtimeMs) throw new Error('The signature is older than the installer. Run "npm run bundle" again.');

const changes = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8').replaceAll('\r\n', '\n');
const notes = changes.split(/^## /m).find((part) => part.startsWith(`[${version}]`))?.split('\n').slice(1).join('\n').trim();
if (!notes) throw new Error(`CHANGELOG.md has nothing about ${version}.`);

const tag = `desktop-v${version}`;
const name = path.basename(setup);
const latest = path.join(folder, 'latest.json');
const sums = path.join(folder, 'SHA256SUMS.txt');
const notesFile = path.join(folder, 'notes.md');
fs.writeFileSync(notesFile, notes);
fs.writeFileSync(sums, `${createHash('sha256').update(fs.readFileSync(setup)).digest('hex')}  ${name}\n`);
fs.writeFileSync(latest, JSON.stringify({
  version,
  notes,
  pub_date: new Date().toISOString(),
  platforms: { 'windows-x86_64': { signature: fs.readFileSync(signature, 'utf8').trim(), url: `https://github.com/${REPO}/releases/download/${tag}/${name}` } },
}, null, 2));

const gh = (...args) => {
  console.log(dry ? 'Would run:' : 'Running:', 'gh', args.map((arg) => path.basename(arg)).join(' '));
  if (!dry) execFileSync('gh', [...args, '-R', REPO], { stdio: 'inherit' });
};
const exists = (release) => {
  try {
    execFileSync('gh', ['release', 'view', release, '-R', REPO], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};

if (exists(tag)) throw new Error(`${tag} is already published. Raise the version first.`);
gh('release', 'create', tag, setup, sums, '--title', `AuraMusic for Windows ${version}`, '--notes-file', notesFile, '--latest=false');
if (!exists(CHANNEL)) gh('release', 'create', CHANNEL, '--title', 'Desktop update channel', '--notes', 'AuraMusic for Windows reads this file to update itself. Download the app from the newest "AuraMusic for Windows" release instead.', '--prerelease', '--latest=false');
// Last, so nobody is offered an installer that isn't there yet.
gh('release', 'upload', CHANNEL, latest, '--clobber');
