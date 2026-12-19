import { useEffect, useState, type ReactNode } from 'react';
import { Download } from 'lucide-react';
import { FALLBACK_RELEASE, fetchLatestRelease } from '../lib/release';
import { trackDownload } from '../lib/analytics';
import { GlassLink } from './GlassLink';

export function ApkLink({ source, primary, children, className }: { className?: string; source: string; primary?: boolean; children?: ReactNode }) {
  const [release, setRelease] = useState(FALLBACK_RELEASE);
  useEffect(() => { fetchLatestRelease().then(setRelease); }, []);
  return (
    <GlassLink className={className} href={release.apkUrl} download={release.apkName} primary={primary}
      onClick={() => trackDownload(release.version, release.apkName, source)}>
      {children ?? <><Download size={17} /> Download APK {release.version}</>}
    </GlassLink>
  );
}
