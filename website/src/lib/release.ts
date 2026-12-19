/**
 * Official Release Configuration and Direct APK Download Service
 */

export const GITHUB_OWNER = "helloabhishek2004";
export const GITHUB_REPO = "AuraMusic";
export const GITHUB_RELEASES_PAGE = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`;

// Verified direct download URL for the universal signed Android APK
export const DIRECT_APK_DOWNLOAD_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/download/v4.1.0/AuraMusic-v4.1.0-universal.apk`;

export interface ReleaseInfo {
  version: string;
  tag: string;
  apkUrl: string;
  apkName: string;
  apkSize: string;
  publishedDate: string;
  releasesPage: string;
}

export const FALLBACK_RELEASE: ReleaseInfo = {
  version: "v4.1.0",
  tag: "v4.1.0",
  apkUrl: DIRECT_APK_DOWNLOAD_URL,
  apkName: "AuraMusic-v4.1.0-universal.apk",
  apkSize: "100.9 MB",
  publishedDate: "December 6, 2026",
  releasesPage: GITHUB_RELEASES_PAGE,
};

let releaseRequest: Promise<ReleaseInfo> | undefined;

export function fetchLatestRelease() {
  return releaseRequest ??= loadRelease();
}

async function loadRelease(): Promise<ReleaseInfo> {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2500);
    const res = await fetch(`https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`, {
      headers: {
        Accept: "application/vnd.github.v3+json",
      },
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!res.ok) {
      return FALLBACK_RELEASE;
    }

    const data = await res.json();
    const tag = data.tag_name || FALLBACK_RELEASE.tag;
    const assets: Array<{ name: string; size: number; browser_download_url: string }> = data.assets || [];

    // Find the APK file
    const apkAsset = assets.find(a => /-universal\.apk$/i.test(a.name) &&
      a.browser_download_url.startsWith(GITHUB_RELEASES_PAGE + '/download/' + tag + '/'));
    if (!apkAsset) return FALLBACK_RELEASE;

    const sizeMb = (apkAsset.size / (1000 * 1000)).toFixed(1) + " MB";

    return {
      version: tag,
      tag,
      apkUrl: apkAsset.browser_download_url,
      apkName: apkAsset.name,
      apkSize: sizeMb,
      publishedDate: data.published_at ? new Date(data.published_at).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "",
      releasesPage: data.html_url || GITHUB_RELEASES_PAGE,
    };
  } catch {
    return FALLBACK_RELEASE;
  }
}
