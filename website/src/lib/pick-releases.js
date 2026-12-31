// Finds the newest file for each kind of device in GitHub's list of releases.
// Used when the site is built (releases.mjs) and again in the visitor's browser (release.ts).
// A new release shows up by itself. So will Linux and Mac, once a desktop release has their files.
const OWNER = 'https://github.com/helloabhishek2004/AuraMusic/releases/download/';

const FILES = {
  windows: { tag: /^desktop-v(\d+\.\d+\.\d+)$/, file: /_x64-setup\.exe$/ },
  android: { tag: /^v(\d+\.\d+\.\d+)$/, file: /-universal\.apk$/i },
  ubuntu: { tag: /^desktop-v(\d+\.\d+\.\d+)$/, file: /_amd64\.deb$/ },
  linux: { tag: /^desktop-v(\d+\.\d+\.\d+)$/, file: /\.AppImage$/ },
  mac: { tag: /^desktop-v(\d+\.\d+\.\d+)$/, file: /\.dmg$/ },
};

const newer = (a, b) => {
  const [x, y] = [a, b].map((version) => version.split('.').map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
};

export function pickReleases(releases) {
  const found = {};
  for (const release of releases) {
    if (release.draft || release.prerelease) continue;
    for (const [device, { tag, file }] of Object.entries(FILES)) {
      const version = tag.exec(release.tag_name)?.[1];
      if (!version || (found[device] && newer(version, found[device].version.slice(1)) <= 0)) continue;
      const asset = release.assets.find((one) => file.test(one.name) && one.browser_download_url.startsWith(OWNER + release.tag_name + '/'));
      if (!asset) continue;
      found[device] = {
        version: 'v' + version,
        tag: release.tag_name,
        name: asset.name,
        url: asset.browser_download_url,
        size: (asset.size / 1e6).toFixed(1) + ' MB',
        // The maintainer's day, as in the release notes
        date: new Date(release.published_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }),
        sha256: /^sha256:([0-9a-f]{64})$/.exec(asset.digest ?? '')?.[1] ?? '',
      };
    }
  }
  return found;
}
