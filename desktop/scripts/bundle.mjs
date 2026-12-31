// Builds the installer and signs it, so installed copies accept it as an update.
// Anything after "npm run bundle --" goes on to Tauri.
import { execFileSync, spawnSync } from 'node:child_process';
import path from 'node:path';

const here = import.meta.dirname;
const password = execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(here, 'signing.ps1'), 'unlock'], { encoding: 'utf8' });
const { status } = spawnSync(process.execPath, [path.join(here, '../node_modules/@tauri-apps/cli/tauri.js'), 'build', ...process.argv.slice(2)], {
  cwd: path.join(here, '..'),
  stdio: 'inherit',
  env: {
    ...process.env,
    TAURI_SIGNING_PRIVATE_KEY: path.join(process.env.LOCALAPPDATA, 'AuraMusicSigning', 'auramusic-desktop-updates.key'),
    TAURI_SIGNING_PRIVATE_KEY_PASSWORD: password,
  },
});
process.exit(status ?? 1);
