/**
 * PrivacyPolicyScreen — Real, Factually Grounded Privacy Policy
 *
 * Grounded in AuraMusic's verified architecture:
 *  - 100% on-device / local-first architecture (no proprietary backend server).
 *  - Room SQLite (`aura_music.db`) & AsyncStorage for playlists, history, and settings.
 *  - Android private storage for downloaded audio & art; backups in Documents/AuraMusic.
 *  - Direct network requests to YouTube/Google CDN (streaming) and LRCLIB, KuGou and Lyrics.ovh (lyrics).
 *  - Zero third-party analytics/tracking/advertising SDKs (no Firebase, Mixpanel, etc.).
 *  - Explicit Android Auto Backup rules (`backup_rules.xml`) preserving databases (< 1 MB)
 *    while excluding audio files and media caches.
 *  - Full user data controls (cache clearing, download deletion, library purging).
 */

import React, { memo } from 'react';
import { Linking, StatusBar, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GlassCard } from '@/src/components/ui/glass';
import { PAGE_BAR_HEIGHT, PageBar } from '@/src/components/ui/page-bar';
import { PageBackground } from '@/src/components/ui/page-background';
import { palette } from '@/src/design/tokens';
import { usePlaybackInsets } from '@/src/hooks/use-playback-insets';
import { useScreenLayout } from '@/src/hooks/use-screen-layout';

const PAD = 20;

const PolicySectionCard = memo(({ title, children }: { title: string; children: React.ReactNode }) => (
  <GlassCard style={styles.card}>
    <Text style={styles.sectionTitle} accessibilityRole="header">{title}</Text>
    {children}
  </GlassCard>
));
PolicySectionCard.displayName = 'PolicySectionCard';

export default function PrivacyPolicyScreen() {
  const insets = useSafeAreaInsets();
  const { bottomPadding } = usePlaybackInsets();
  const { gutter } = useScreenLayout();
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.value = event.contentOffset.y;
  });

  return (
    <View style={styles.root}>
      <StatusBar barStyle="light-content" translucent backgroundColor="transparent" />
      <PageBackground />
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingHorizontal: gutter, paddingTop: insets.top + PAGE_BAR_HEIGHT + 6, paddingBottom: bottomPadding }}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.headerBlock}>
          <Text style={styles.mainTitle}>Privacy & Data Transparency</Text>
          <Text style={styles.lastUpdated}>Last Updated: December 2026 • v5.0.1</Text>
          <Text style={styles.introParagraph}>
            AuraMusic is built on a <Text style={styles.boldWhite}>local-first, account-free</Text> architecture.
            Your privacy is respected by design: no user accounts, no tracking profiles, and no intermediary
            collection servers. Below is an exact technical accounting of how data is stored, transmitted,
            and managed on your Android device.
          </Text>
        </View>

        {/* ── Section 1: Overview ── */}
        <PolicySectionCard title="1. Overview">
          <Text style={styles.bodyText}>
            AuraMusic is a client-side Android music player providing high-fidelity streaming and offline
            playback. You do not need to create an account, register, or provide an email address to use
            AuraMusic&apos;s core playback and local file management features. For users who wish to browse and
            play their personal playlists from external platforms, AuraMusic offers an optional Connected
            Libraries feature (including YouTube Music via official Google Sign-In and Spotify via PKCE OAuth).
          </Text>
        </PolicySectionCard>

        {/* ── Section 2: Information Stored Locally ── */}
        <PolicySectionCard title="2. Information Stored Locally">
          <Text style={styles.bodyText}>
            All application data is maintained locally in private Android application storage:
          </Text>
          <View style={styles.bulletList}>
            <Text style={styles.bulletItem}>
              • <Text style={styles.boldWhite}>SQLite Database (`aura_music.db`):</Text> Manages your playlists,
              liked songs, cached track catalog metadata, listening history, and downloaded track references.
            </Text>
            <Text style={styles.bulletItem}>
              • <Text style={styles.boldWhite}>AsyncStorage & Preferences (`aura_player_prefs`):</Text> Stores your
              custom settings such as streaming audio quality, download preferences, theme selections, volume
              normalization, and playback shuffle modes.
            </Text>
            <Text style={styles.bulletItem}>
              • <Text style={styles.boldWhite}>Downloads:</Text> Downloaded audio and album artwork are stored
              in the app&apos;s private storage.
            </Text>
            <Text style={styles.bulletItem}>
              • <Text style={styles.boldWhite}>Local Playback Telemetry:</Text> Affinity metrics (play counts, skip
              frequencies, listening duration) are calculated purely on-device to power recommendations.
            </Text>
            <Text style={styles.bulletItem}>
              • <Text style={styles.boldWhite}>Backup File (`Documents/AuraMusic`):</Text> When backup is on, your
              playlists, likes, listening history, music taste and settings are saved in your phone&apos;s Documents
              folder. Apps you allow to manage all files can read it, and it stays after an uninstall until you delete it.
              Sign-in tokens are left out.
            </Text>
          </View>
        </PolicySectionCard>

        {/* ── Section 3: Network Requests ── */}
        <PolicySectionCard title="3. Network Requests">
          <Text style={styles.bodyText}>
            AuraMusic makes outbound network requests only to fulfill core user-initiated actions:
          </Text>
          <View style={styles.bulletList}>
            <Text style={styles.bulletItem}>
              • <Text style={styles.boldWhite}>YouTube & Google CDN:</Text> Music catalog search, artist/album
              metadata, and streaming audio playback chunks are fetched directly from public YouTube Music endpoints.
            </Text>
            <Text style={styles.bulletItem}>
              • <Text style={styles.boldWhite}>Lyrics (LRCLIB, KuGou, Lyrics.ovh):</Text> The song&apos;s title,
              artist and, where supported, length are sent to find its lyrics.
            </Text>
            <Text style={styles.bulletItem}>
              • <Text style={styles.boldWhite}>App Updates:</Text> AuraMusic checks its own website and GitHub for new
              versions.
            </Text>
            <Text style={styles.bulletItem}>
              • <Text style={styles.boldWhite}>No Backend Intermediary:</Text> AuraMusic does not route your network
              requests through any proprietary server. All API requests originate directly from your device.
            </Text>
          </View>
        </PolicySectionCard>

        {/* ── Section 4: Downloads and Storage Isolation ── */}
        <PolicySectionCard title="4. Downloads and Storage Isolation">
          <Text style={styles.bodyText}>
            Downloaded tracks and cached artwork are stored in AuraMusic&apos;s private Android sandbox:
          </Text>
          <View style={styles.bulletList}>
            <Text style={styles.bulletItem}>
              • Audio files are saved to <Text style={styles.codeText}>/files/download/</Text> and artwork to{' '}
              <Text style={styles.codeText}>/files/artwork/</Text>.
            </Text>
            <Text style={styles.bulletItem}>
              • Android&apos;s application sandbox prevents other non-root applications from accessing your downloaded
              audio files.
            </Text>
            <Text style={styles.bulletItem}>
              • If you uninstall AuraMusic, the Android operating system permanently deletes all sandboxed files
              and databases. The backup in your Documents folder is not deleted.
            </Text>
          </View>
        </PolicySectionCard>

        {/* ── Section 5: Analytics and Diagnostics ── */}
        <PolicySectionCard title="5. Analytics & Zero Third-Party Tracking">
          <Text style={styles.bodyText}>
            AuraMusic contains <Text style={styles.boldWhite}>NO</Text> third-party analytics SDKs, advertising
            trackers, or user profiling tools:
          </Text>
          <View style={styles.bulletList}>
            <Text style={styles.bulletItem}>• No Google Analytics, Firebase Analytics, or Mixpanel SDKs.</Text>
            <Text style={styles.bulletItem}>• No Facebook SDK or advertising identifiers (IDFA/GAID).</Text>
            <Text style={styles.bulletItem}>• No behavioral data is sold, monetized, or shared with third parties.</Text>
            <Text style={styles.bulletItem}>
              • Internal performance metrics (such as frame timing diagnostics in development) run entirely in
              volatile device memory and are never uploaded.
            </Text>
          </View>
        </PolicySectionCard>

        {/* ── Section 6: Android Backup Rules ── */}
        <PolicySectionCard title="6. Android Auto Backup Configuration">
          <Text style={styles.bodyText}>
            AuraMusic configures Android&apos;s official Auto Backup system via explicit XML rules:
          </Text>
          <View style={styles.bulletList}>
            <Text style={styles.bulletItem}>
              • <Text style={styles.boldWhite}>Included in Backup:</Text> Your Room database (`aura_music.db`,
              `-wal`, `-shm`), AsyncStorage stores, and user preferences (`aura_player_prefs.xml`). This preserves
              your playlists, favorites, and settings across device upgrades.
            </Text>
            <Text style={styles.bulletItem}>
              • <Text style={styles.boldWhite}>Excluded from Backup:</Text> Audio files, album art, and temporary
              media caches are strictly excluded, keeping the total backup footprint under 1 MB.
            </Text>
            <Text style={styles.bulletItem}>
              • Cloud backup requires system-level encryption capabilities (<Text style={styles.codeText}>disableIfNoEncryptionCapabilities=&quot;true&quot;</Text>).
            </Text>
          </View>
        </PolicySectionCard>

        {/* ── Section 7: Optional Connected Services (YouTube Music & Google Sign-In) ── */}
        <PolicySectionCard title="7. Optional Connected Services — YouTube Music & Google Sign-In">
          <Text style={styles.bodyText}>
            AuraMusic includes an optional Connected Libraries feature that allows you to connect your Google
            account to import and browse your personal YouTube Music playlists directly in your library:
          </Text>
          <View style={styles.bulletList}>
            <Text style={styles.bulletItem}>
              • <Text style={styles.boldWhite}>YouTube API Services:</Text> AuraMusic uses official Google Sign-In
              and YouTube API Services. By connecting your account, you acknowledge and agree to be bound by the{' '}
              <Text
                style={styles.linkText}
                onPress={() => Linking.openURL('https://www.youtube.com/t/terms').catch(() => { })}
              >
                YouTube Terms of Service
              </Text>{' '}
              and the{' '}
              <Text
                style={styles.linkText}
                onPress={() => Linking.openURL('https://policies.google.com/privacy').catch(() => { })}
              >
                Google Privacy Policy
              </Text>.
            </Text>
            <Text style={styles.bulletItem}>
              • <Text style={styles.boldWhite}>Requested Scope:</Text> AuraMusic requests only the minimum read-only
              OAuth scope required to display your playlists:{' '}
              <Text style={styles.codeText}>https://www.googleapis.com/auth/youtube.readonly</Text>.
            </Text>
            <Text style={styles.bulletItem}>
              • <Text style={styles.boldWhite}>Accessed Information:</Text> Only your Google account display name or
              email (for identification in the Connected Apps UI), your personal playlist metadata (IDs, titles,
              artwork URLs, and item counts), and constituent track details (video IDs, titles, thumbnails, and durations)
              are accessed. AuraMusic never sees, handles, or stores your Google password.
            </Text>
            <Text style={styles.bulletItem}>
              • <Text style={styles.boldWhite}>Token Handling & Storage:</Text> Google OAuth 2.0 access tokens are
              managed natively in volatile memory by Google Play Services on your Android device. Tokens are NEVER
              stored in AuraMusic&apos;s Room SQLite database, AsyncStorage, SecureStore, or any developer server. AuraMusic
              explicitly sets offlineAccess to false, meaning no refresh tokens exist on your device.
            </Text>
            <Text style={styles.bulletItem}>
              • <Text style={styles.boldWhite}>Local Caching & 30-Day Retention:</Text> In compliance with YouTube
              API Services Developer Policies (Section III.D), cached playlist metadata and track references are
              retained on-device for a maximum of 30 calendar days. Any cached data that cannot be verified or
              refreshed within 30 days is deterministically purged.
            </Text>
            <Text style={styles.bulletItem}>
              • <Text style={styles.boldWhite}>In-App Disconnect & Programmatic Revocation:</Text> You can disconnect
              YouTube Music at any time via Settings → Connected Apps. Disconnecting attempts programmatic OAuth
              revocation via Google Play Services, terminates the local authentication session, and permanently deletes all
              imported YouTube playlists and cached track listings from your device. If device network connectivity prevents
              immediate server-side revocation confirmation, AuraMusic alerts the user and provides a direct link to Google
              Account Security Settings to verify or revoke access manually.
            </Text>
            <Text style={styles.bulletItem}>
              • <Text style={styles.boldWhite}>Google Security Settings Revocation:</Text> You can also revoke
              AuraMusic&apos;s access directly at any time from{' '}
              <Text
                style={styles.linkText}
                onPress={() => Linking.openURL('https://myaccount.google.com/permissions').catch(() => { })}
              >
                Google Account Security Settings
              </Text>.
              When authorization is revoked externally, AuraMusic detects the revocation, transitions the service to
              expired status, and immediately purges all cached YouTube Authorized Data.
            </Text>
          </View>
        </PolicySectionCard>

        {/* ── Section 8: General Outbound Network Requests ── */}
        <PolicySectionCard title="8. General Outbound Network Requests">
          <Text style={styles.bodyText}>
            When streaming media or fetching lyrics, AuraMusic communicates directly with upstream endpoints (YouTube
            content CDN, LRCLIB, KuGou and Lyrics.ovh). Standard network transport metadata (such as your IP address and device User-Agent)
            is transmitted as required by HTTP protocols. Consult the respective privacy documentation of those
            services for their connection policies.
          </Text>
        </PolicySectionCard>

        {/* ── Section 9: Data Retention & User Controls ── */}
        <PolicySectionCard title="9. Data Retention & User Controls">
          <Text style={styles.bodyText}>
            You have full control over your stored data directly inside AuraMusic:
          </Text>
          <View style={styles.bulletList}>
            <Text style={styles.bulletItem}>
              • <Text style={styles.boldWhite}>Clear Song Cache:</Text> Available in Settings → Storage.
              Immediately wipes cached audio chunks and artwork.
            </Text>
            <Text style={styles.bulletItem}>
              • <Text style={styles.boldWhite}>Delete Downloads:</Text> Individual tracks can be deleted from the
              Downloads tab, or wiped entirely via Settings → Remove All Downloads.
            </Text>
            <Text style={styles.bulletItem}>
              • <Text style={styles.boldWhite}>Delete Playlists:</Text> Custom playlists and liked tracks can be
              edited or removed at any time from the Library tab.
            </Text>
            <Text style={styles.bulletItem}>
              • <Text style={styles.boldWhite}>Disconnect Connected Libraries:</Text> Settings → Connected Apps.
              Attempts to revoke OAuth authorization programmatically, clears locally stored connected-library data,
              and provides a link to Google Account Security Settings if remote revocation cannot be confirmed because
              the device is offline.
            </Text>
          </View>
        </PolicySectionCard>

        {/* ── Section 10: Children's Privacy ── */}
        <PolicySectionCard title="10. Children's Privacy">
          <Text style={styles.bodyText}>
            AuraMusic is a general-audience audio utility. It does not solicit, collect, or store personal
            identifying information from any user, including children under 13 years of age.
          </Text>
        </PolicySectionCard>

        {/* ── Section 11: Policy Updates ── */}
        <PolicySectionCard title="11. Changes to This Policy">
          <Text style={styles.bodyText}>
            Any future adjustments reflecting architecture or feature changes will be published directly within
            application releases with an updated date.
          </Text>
        </PolicySectionCard>

        {/* ── Section 12: Contact & Project Info ── */}
        <PolicySectionCard title="12. Project Information">
          <Text style={styles.bodyText}>
            AuraMusic is a source-available personal software project developed for technical research, education,
            and Android audio experimentation. Source code, issue tracking, and technical inquiries are available
            via the project&apos;s official GitHub repository.
          </Text>
        </PolicySectionCard>
      </Animated.ScrollView>
      <PageBar title="Privacy Policy" scrollY={scrollY} titleAt={36} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.background },
  headerBlock: { marginBottom: 18 },
  mainTitle: { fontFamily: 'Manrope_700Bold', fontSize: 34, letterSpacing: -0.8, color: palette.ink },
  lastUpdated: { fontFamily: 'Inter_400Regular', fontSize: 14, color: palette.inkMuted, marginTop: 4, marginBottom: 14 },
  introParagraph: { fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 22, color: palette.inkMuted },
  boldWhite: { fontFamily: 'Inter_600SemiBold', color: palette.ink },
  codeText: { fontFamily: 'monospace', fontSize: 13, color: palette.ink },
  card: { padding: 18, marginBottom: 14 },
  sectionTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 17, letterSpacing: -0.2, color: palette.ink, marginBottom: 8 },
  bodyText: { fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 22, color: palette.inkMuted },
  bulletList: { marginTop: 10, gap: 8 },
  bulletItem: { fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 22, color: palette.inkMuted },
  linkText: { fontFamily: 'Inter_600SemiBold', color: palette.ink, textDecorationLine: 'underline' },
});
