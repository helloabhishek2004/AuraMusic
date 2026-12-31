// Fetches the LGPL build of libmpv that the player loads at run time.
// The version and checksum are pinned, so every machine gets the same file.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, copyFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RELEASE = '2026-12-28-ec8b33a694';
const FILE = 'mpv-dev-lgpl-x86_64-20261228-git-ec8b33a694.7z';
const SHA256 = 'd28d36b846bed40e1cda4ab9bdc8ee25c9e8ad7e370f0eda8aa118bb6daac237';

const lib = join(dirname(fileURLToPath(import.meta.url)), '..', 'src-tauri', 'lib');
const target = join(lib, 'libmpv-2.dll');
if (existsSync(target)) {
  console.log('libmpv is already here');
  process.exit(0);
}

const response = await fetch(`https://github.com/zhongfly/mpv-winbuild/releases/download/${RELEASE}/${FILE}`);
if (!response.ok) throw new Error(`Download failed: ${response.status}`);
const bytes = Buffer.from(await response.arrayBuffer());
const actual = createHash('sha256').update(bytes).digest('hex');
if (actual !== SHA256) throw new Error(`Checksum does not match: ${actual}`);

const work = mkdtempSync(join(tmpdir(), 'aura-mpv-'));
try {
  writeFileSync(join(work, 'mpv.7z'), bytes);
  // Windows' own tar reads 7z archives.
  execFileSync(join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', 'mpv.7z', 'libmpv-2.dll'], { cwd: work });
  mkdirSync(lib, { recursive: true });
  copyFileSync(join(work, 'libmpv-2.dll'), target);
  console.log('libmpv is ready');
} finally {
  rmSync(work, { recursive: true, force: true });
}
