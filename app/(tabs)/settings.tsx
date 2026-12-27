/** Settings: storage, playback, audio quality, downloads, backup and about. */

import * as Haptics from "@/src/utils/haptics";
import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, StatusBar, StyleSheet, Text, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { getInstalledAppVersion } from "../../src/features/update/utils/app-version";

import { LiquidToggle } from "@/src/components/ui/liquid-toggle";
import { CacheManager, StorageStats } from "../../src/features/cache/services/cache-manager.service";
import { downloadCleanupService } from "../../src/features/download/services/download-cleanup.service";
import { useDownloadStore } from "../../src/features/download/store/download.store";
import { AudioQuality, useSettingsStore } from "../../src/features/settings/store/settings.store";
import { useTasteProfileStore } from "../../src/features/taste-profile/store/taste-profile.store";
import { useUpdateStore } from "../../src/features/update/store/update.store";
import { useScrollToTopOnTabPress } from "../../src/hooks/use-scroll-to-top";
import { usePlaybackInsets } from "@/src/hooks/use-playback-insets";
import { useScreenLayout } from "@/src/hooks/use-screen-layout";
import { palette } from "@/src/design/tokens";
import { MotionEasing } from "@/src/design/motion";
import { PageBackground } from "@/src/components/ui/page-background";
import { PressScale } from "@/src/components/ui/press-scale";
import { SegmentedTabs } from "@/src/components/ui/segmented-tabs";
import { Alert, GlassCard, LiquidSheet, SheetAction, SheetGroup, useLastValue } from "@/src/components/ui/glass";

const APP_VERSION = getInstalledAppVersion();
const { Light } = Haptics.ImpactFeedbackStyle;

type IconName = React.ComponentProps<typeof Ionicons>["name"];
type QualitySetting = "streamingWifi" | "streamingCellular" | "downloadWifi" | "downloadCellular";

const QUALITY: Record<QualitySetting, { label: string; title: string; icon: IconName }> = {
  streamingWifi: { label: "Streaming on Wi-Fi", title: "Streaming · Wi-Fi", icon: "wifi" },
  streamingCellular: { label: "Streaming on mobile data", title: "Streaming · Mobile Data", icon: "cellular" },
  downloadWifi: { label: "Downloads on Wi-Fi", title: "Download · Wi-Fi", icon: "cloud-download-outline" },
  downloadCellular: { label: "Downloads on mobile data", title: "Download · Mobile Data", icon: "download-outline" },
};
const QUALITY_OPTIONS: { value: AudioQuality; label: string; detail: string }[] = [
  { value: "low", label: "Low", detail: "96 kbps, saves data" },
  { value: "normal", label: "Normal", detail: "128 kbps, balanced" },
  { value: "high", label: "High", detail: "160 kbps" },
  { value: "best", label: "Best", detail: "The original quality" },
];
const CACHE_LIMITS = ["2 GB", "5 GB", "10 GB", "No limit"] as const;

const Section = ({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) => {
  const rows = React.Children.toArray(children);
  return (
    <View style={st.section}>
      <Text style={st.sectionTitle} accessibilityRole="header">{title}</Text>
      <GlassCard>
        {rows.map((row, index) => (
          <React.Fragment key={index}>
            {index > 0 && <View style={st.divider} />}
            {row}
          </React.Fragment>
        ))}
      </GlassCard>
      {!!note && <Text style={st.note}>{note}</Text>}
    </View>
  );
};

interface RowProps {
  icon: IconName;
  label: string;
  sub?: string;
  value?: string;
  busy?: boolean;
  badge?: boolean;
  destructive?: boolean;
  onPress?: () => void;
  toggle?: { value: boolean; onChange: () => void };
}

const Row = ({ icon, label, sub, value, busy = false, badge = false, destructive = false, onPress, toggle }: RowProps) => {
  const content = (
    <>
      <View style={st.rowIcon}>
        <Ionicons name={icon} size={21} color={destructive ? palette.coral : palette.ink} />
        {badge && <View style={st.badge} />}
      </View>
      <View style={st.flex}>
        <Text style={[st.rowLabel, destructive && st.destructive]}>{label}</Text>
        {!!sub && <Text style={st.rowSub}>{sub}</Text>}
      </View>
      {!!value && <Text style={st.rowValue}>{value}</Text>}
      {busy && <ActivityIndicator size="small" color={palette.inkMuted} />}
    </>
  );

  if (toggle) {
    return (
      <View style={st.row}>
        {content}
        <LiquidToggle value={toggle.value} onChange={toggle.onChange} accessibilityLabel={label} accessibilityHint={sub} />
      </View>
    );
  }
  return (
    <PressScale
      haptic={Light}
      scaleTo={0.985}
      disabled={busy || !onPress}
      onPress={onPress}
      style={st.row}
      accessibilityRole="button"
      accessibilityLabel={[label, value, sub].filter(Boolean).join(", ")}
      accessibilityState={{ busy, disabled: busy }}
    >
      {content}
      {!busy && <Ionicons name="chevron-forward" size={16} color={palette.inkDim} />}
    </PressScale>
  );
};

const StorageBar = ({ downloads, cache }: { downloads: number; cache: number }) => {
  const downloadShare = useSharedValue(0);
  const cacheShare = useSharedValue(0);
  useEffect(() => {
    const timing = { duration: 600, easing: MotionEasing.DECELERATE };
    downloadShare.value = withTiming(downloads, timing);
    cacheShare.value = withTiming(cache, timing);
  }, [cache, cacheShare, downloadShare, downloads]);
  const downloadStyle = useAnimatedStyle(() => ({ width: `${downloadShare.value * 100}%` }));
  const cacheStyle = useAnimatedStyle(() => ({ width: `${cacheShare.value * 100}%` }));
  return (
    <View style={st.bar}>
      <Animated.View style={[st.barDownloads, downloadStyle]} />
      <Animated.View style={[st.barCache, cacheStyle]} />
    </View>
  );
};

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { bottomPadding } = usePlaybackInsets();
  const { gutter } = useScreenLayout();

  // Settings selectors
  const toggleSetting = useSettingsStore(s => s.toggleSetting);
  const normalizeVolume = useSettingsStore(s => s.normalizeVolume);
  const autoplayEnabled = useSettingsStore(s => s.autoplayEnabled);
  const smartShuffleEnabled = useSettingsStore(s => s.smartShuffleEnabled);
  const hapticsEnabled = useSettingsStore(s => s.hapticsEnabled);
  const reduceMotion = useSettingsStore(s => s.reduceMotion);
  const streamingQualityWifi = useSettingsStore(s => s.streamingQualityWifi);
  const streamingQualityCellular = useSettingsStore(s => s.streamingQualityCellular);
  const downloadQualityWifi = useSettingsStore(s => s.downloadQualityWifi);
  const downloadQualityCellular = useSettingsStore(s => s.downloadQualityCellular);
  const downloadOnlyOnWifi = useSettingsStore(s => s.downloadOnlyOnWifi);
  const autoDownloadLikedSongs = useSettingsStore(s => s.autoDownloadLikedSongs);
  const maxSongCacheGB = useSettingsStore(s => s.maxSongCacheGB);
  const setMaxSongCache = useSettingsStore(s => s.setMaxSongCache);
  const setStreamingQuality = useSettingsStore(s => s.setStreamingQuality);
  const setDownloadQuality = useSettingsStore(s => s.setDownloadQuality);

  const scrollRef = useRef<ScrollView>(null);
  useScrollToTopOnTabPress(scrollRef);
  const downloadedTracks = useDownloadStore(s => s.downloadedTracks);
  // Local Backup selector
  const localAutoBackupEnabled = useSettingsStore(s => s.localAutoBackupEnabled);
  const lastLocalBackupAt = useSettingsStore(s => s.lastLocalBackupAt);

  // Update store selectors
  const hasUpdate = useUpdateStore(s => s.hasUpdate);
  const releaseInfo = useUpdateStore(s => s.releaseInfo);
  const checkForUpdates = useUpdateStore(s => s.checkForUpdates);
  const tasteProfile = useTasteProfileStore();

  // Background update check on settings view (cached, respects 4hr interval)
  useEffect(() => {
    checkForUpdates(false);
  }, [checkForUpdates]);

  const [storageStats, setStorageStats] = useState<StorageStats | null>(null);
  const [qualitySheet, setQualitySheet] = useState<QualitySetting | null>(null);
  const shownQuality = useLastValue(qualitySheet);
  const [isClearing, setIsClearing] = useState(false);

  // Local backup states
  const [isLocalBackingUp, setIsLocalBackingUp] = useState(false);
  const [isLocalRestoring, setIsLocalRestoring] = useState(false);
  const [isScanningBackup, setIsScanningBackup] = useState(false);
  const [localBackupMeta, setLocalBackupMeta] = useState<any>(null);
  const [localBackupStatus, setLocalBackupStatus] = useState<{
    isExporting: boolean;
    hasPendingExport: boolean;
    lastSuccessfulBackupAt: number | null;
    lastError: string | null;
  }>({
    isExporting: false,
    hasPendingExport: false,
    lastSuccessfulBackupAt: lastLocalBackupAt ?? null,
    lastError: null,
  });

  const refreshStats = async () => {
    const stats = await CacheManager.getCacheStats();
    setStorageStats(stats);
  };

  const scanLocalBackup = async (): Promise<any> => {
    setIsScanningBackup(true);
    try {
      const { LocalBackupService } = await import("@/src/services/local-backup.service");
      const meta = await LocalBackupService.checkForBackup();
      setLocalBackupMeta(meta);
      return meta;
    } catch (_) {
      return null;
    } finally {
      setIsScanningBackup(false);
    }
  };

  useEffect(() => {
    refreshStats();
    scanLocalBackup();
    let unsubBackup: (() => void) | null = null;
    let active = true;
    import("@/src/services/local-backup.service")
      .then(({ LocalBackupService }) => {
        if (!active) return;
        unsubBackup = LocalBackupService.subscribeStatus((status) => {
          setLocalBackupStatus({
            isExporting: status.isExporting,
            hasPendingExport: status.hasPendingExport,
            lastSuccessfulBackupAt: status.lastSuccessfulBackupAt,
            lastError: status.lastError,
          });
          if (status.lastMetadata?.exists) {
            setLocalBackupMeta(status.lastMetadata);
          }
        });
      })
      .catch(() => {});
    return () => {
      active = false;
      unsubBackup?.();
    };
  }, []);

  useFocusEffect(
    useCallback(() => {
      refreshStats();
      scanLocalBackup();
    }, [])
  );

  const formatSize = (bytes: number) => {
    if (bytes === 0) return "0 MB";
    const mb = bytes / (1024 * 1024);
    if (mb < 1) return "< 1 MB";
    if (mb > 1024) return `${(mb / 1024).toFixed(1)} GB`;
    return `${mb.toFixed(1)} MB`;
  };

  const downloadCount = useMemo(() => Object.keys(downloadedTracks).length, [downloadedTracks]);

  const handleClearCache = () => {
    Alert.alert("Clear Cache?", "Songs you play again will need to load from the internet.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Clear", style: "destructive",
        onPress: async () => {
          setIsClearing(true);
          try {
            await CacheManager.clearSongCache();
            await CacheManager.clearArtworkCache();
            await CacheManager.clearLyricsCache();
            await refreshStats();
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          } finally { setIsClearing(false); }
        },
      },
    ]);
  };

  const handleClearDownloads = () => {
    Alert.alert("Remove All Downloads?", `${downloadCount} ${downloadCount === 1 ? "song" : "songs"} will be removed from this phone. You can still play them online.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove All", style: "destructive",
        onPress: async () => {
          setIsClearing(true);
          try {
            const res = await downloadCleanupService.clearAllDownloads();
            if (res.success) { await refreshStats(); Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); }
          } finally { setIsClearing(false); }
        },
      },
    ]);
  };

  const handleOpenEQ = async () => {
    try {
      const { AuraPlayer } = require("../../src/services/native-core");
      let launched = false;
      if (AuraPlayer && typeof AuraPlayer.openSystemEqualizer === "function") {
        launched = await AuraPlayer.openSystemEqualizer();
      }
      if (!launched) {
        Alert.alert(
          "Equalizer Unavailable",
          "No system equalizer or audio effects panel was found on this device."
        );
      }
    } catch {
      Alert.alert(
        "Equalizer Unavailable",
        "Could not launch the system equalizer on this device."
      );
    }
  };

  const handleBackupNow = async () => {
    setIsLocalBackingUp(true);
    try {
      const { LocalBackupService } = await import("@/src/services/local-backup.service");
      const res = await LocalBackupService.exportManualBackup();
      await scanLocalBackup();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert("Backup Saved", `${res.songCount} songs and ${res.playlistCount} playlists are saved in Documents/AuraMusic.`);
    } catch (e: any) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      Alert.alert("Couldn't Back Up", e?.message || "The backup could not be saved. Try again.");
    } finally {
      setIsLocalBackingUp(false);
    }
  };

  const runRestore = async (fromFile: boolean) => {
    setIsLocalRestoring(true);
    try {
      const { LocalBackupService } = await import("@/src/services/local-backup.service");
      const res: any = fromFile
        ? await LocalBackupService.pickAndRestoreBackup()
        : await LocalBackupService.restoreBackup();
      if (!fromFile && res.permissionRequired) {
        askForBackupAccess();
        return;
      }
      if (fromFile && !res.success) return;
      await scanLocalBackup();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert("Library Restored", res.message || "Your library is back.");
    } catch (e: any) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      Alert.alert("Couldn't Restore", e?.message || "The backup could not be restored. Try again.");
    } finally {
      setIsLocalRestoring(false);
    }
  };

  const askForBackupAccess = () => {
    Alert.alert(
      "Allow Access to Your Backup",
      "After a reinstall, Android asks before AuraMusic can read the backup in Documents. Allow access, or choose the file yourself.",
      [
        { text: "Not Now", style: "cancel" },
        { text: "Choose File", onPress: () => runRestore(true) },
        {
          text: "Allow Access",
          onPress: async () => {
            const { LocalBackupService } = await import("@/src/services/local-backup.service");
            await LocalBackupService.requestManageStoragePermission();
          },
        },
      ]
    );
  };

  const handleRestoreBackup = () => {
    Alert.alert(
      "Restore Backup?",
      "This brings back the songs, playlists, listening history and settings saved in Documents/AuraMusic.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Choose File", onPress: () => runRestore(true) },
        { text: "Restore", onPress: () => runRestore(false) },
      ]
    );
  };

  const handleScanBackup = async () => {
    const found = await scanLocalBackup();
    if (!found?.exists) {
      Alert.alert("No Backup Found", "There is no backup in Documents/AuraMusic on this phone.");
      return;
    }
    if (found.permissionRequired) {
      askForBackupAccess();
      return;
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    Alert.alert(
      "Backup Found",
      `${found.songCount || 0} songs, ${found.playlistCount || 0} playlists and ${found.historyCount || 0} plays (${formatSize(found.fileSize || 0)}).`
    );
  };

  const quality: Record<QualitySetting, AudioQuality> = {
    streamingWifi: streamingQualityWifi,
    streamingCellular: streamingQualityCellular,
    downloadWifi: downloadQualityWifi,
    downloadCellular: downloadQualityCellular,
  };
  const qualityName = (setting: QualitySetting) =>
    QUALITY_OPTIONS.find((option) => option.value === quality[setting])?.label ?? "Normal";
  const chooseQuality = (setting: QualitySetting, value: AudioQuality) => {
    if (setting === "streamingWifi") setStreamingQuality("wifi", value);
    else if (setting === "streamingCellular") setStreamingQuality("cellular", value);
    else if (setting === "downloadWifi") setDownloadQuality("wifi", value);
    else setDownloadQuality("cellular", value);
  };

  const maxBytes = (maxSongCacheGB === "unlimited" ? 20 : maxSongCacheGB) * 1024 ** 3;
  const dlBytes = storageStats?.downloads ?? 0;
  const cacheBytes = storageStats?.songCache ?? 0;
  const barTotal = Math.max(maxBytes, dlBytes + cacheBytes, 1);

  const lastBackup =
    localBackupStatus.lastSuccessfulBackupAt ||
    lastLocalBackupAt ||
    (localBackupMeta?.exportedAt ? Date.parse(localBackupMeta.exportedAt) : null) ||
    localBackupMeta?.timestamp ||
    null;
  const lastBackupText =
    lastBackup && !Number.isNaN(lastBackup)
      ? new Date(lastBackup).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
      : null;
  const backupNote = [
    lastBackupText
      ? `Last backed up ${lastBackupText}.`
      : "Your library is saved to Documents/AuraMusic on this phone, so it survives reinstalling the app.",
    localBackupMeta?.exists &&
      `${localBackupMeta.songCount || 0} songs and ${localBackupMeta.playlistCount || 0} playlists, ${formatSize(localBackupMeta.fileSize || 0)}.`,
    localBackupStatus.isExporting && "Saving changes now.",
    !localBackupStatus.isExporting && localBackupStatus.lastError && "The latest backup failed; the previous one was kept.",
  ].filter(Boolean).join(" ");

  return (
    <View style={st.root}>
      <StatusBar barStyle="light-content" translucent backgroundColor="transparent" />
      <PageBackground />
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={{ paddingHorizontal: gutter, paddingTop: insets.top + 18, paddingBottom: bottomPadding }}
        showsVerticalScrollIndicator={false}
        overScrollMode="never"
      >
        <Text style={st.headerTitle} accessibilityRole="header">Settings</Text>

        <Section title="Playback">
          <Row
            icon="volume-medium-outline"
            label="Normalize Volume"
            sub="Keep songs at a similar loudness"
            toggle={{ value: normalizeVolume, onChange: () => toggleSetting("normalizeVolume") }}
          />
          <Row
            icon="infinite"
            label="Autoplay"
            sub="Keep playing similar songs when the queue ends"
            toggle={{ value: autoplayEnabled, onChange: () => toggleSetting("autoplayEnabled") }}
          />
          <Row
            icon="shuffle"
            label="Smart Shuffle"
            sub="Mix songs by how often you play them"
            toggle={{ value: smartShuffleEnabled, onChange: () => toggleSetting("smartShuffleEnabled") }}
          />
          <Row icon="options-outline" label="Equalizer" onPress={handleOpenEQ} />
        </Section>

        <Section title="Audio Quality">
          {(Object.keys(QUALITY) as QualitySetting[]).map((setting) => (
            <Row
              key={setting}
              icon={QUALITY[setting].icon}
              label={QUALITY[setting].label}
              value={qualityName(setting)}
              onPress={() => setQualitySheet(setting)}
            />
          ))}
        </Section>

        <Section title="Downloads">
          <Row
            icon="wifi"
            label="Wi-Fi Only"
            sub="Don't use mobile data for downloads"
            toggle={{ value: downloadOnlyOnWifi, onChange: () => toggleSetting("downloadOnlyOnWifi") }}
          />
          <Row
            icon="heart-outline"
            label="Download Liked Songs"
            sub="Save songs when you like them"
            toggle={{ value: autoDownloadLikedSongs, onChange: () => toggleSetting("autoDownloadLikedSongs") }}
          />
        </Section>

        <Section title="Storage">
          <View style={st.storage}>
            <StorageBar downloads={dlBytes / barTotal} cache={cacheBytes / barTotal} />
            <View style={st.legend}>
              <View style={[st.dot, st.barDownloads]} />
              <Text style={st.legendText}>Downloads{storageStats ? `  ${formatSize(dlBytes)}` : ""}</Text>
              <View style={[st.dot, st.barCache, st.secondDot]} />
              <Text style={st.legendText}>Cache{storageStats ? `  ${formatSize(cacheBytes)}` : ""}</Text>
            </View>
          </View>
          <View style={st.storage}>
            <Text style={[st.rowLabel, st.limitLabel]}>Song cache limit</Text>
            <SegmentedTabs
              tabs={CACHE_LIMITS}
              selected={maxSongCacheGB === "unlimited" ? "No limit" : (`${maxSongCacheGB} GB` as (typeof CACHE_LIMITS)[number])}
              onSelect={(limit) =>
                setMaxSongCache(limit === "No limit" ? "unlimited" : (parseInt(limit, 10) as typeof maxSongCacheGB))
              }
            />
          </View>
          <Row icon="refresh-outline" label="Clear Cache" busy={isClearing} onPress={handleClearCache} />
          <Row icon="trash-outline" label="Remove All Downloads" destructive busy={isClearing} onPress={handleClearDownloads} />
        </Section>

        <Section title="Personal">
          <Row
            icon="musical-notes-outline"
            label="Music Taste"
            sub={[
              tasteProfile.songLanguages?.length && `${tasteProfile.songLanguages.length} ${tasteProfile.songLanguages.length === 1 ? "language" : "languages"}`,
              tasteProfile.favoriteArtists?.length && `${tasteProfile.favoriteArtists.length} ${tasteProfile.favoriteArtists.length === 1 ? "artist" : "artists"}`,
            ].filter(Boolean).join(", ") || undefined}
            onPress={() => router.push("/music_taste")}
          />
          <Row
            icon="phone-portrait-outline"
            label="Haptic Feedback"
            sub="Feel a light tap when you use controls"
            toggle={{ value: hapticsEnabled, onChange: () => toggleSetting("hapticsEnabled") }}
          />
          <Row
            icon="contrast-outline"
            label="Reduce Motion"
            sub="Fade instead of sliding and scaling"
            toggle={{ value: reduceMotion, onChange: () => toggleSetting("reduceMotion") }}
          />
        </Section>

        <Section title="Backup" note={backupNote}>
          <Row
            icon="sync-outline"
            label="Back Up Automatically"
            sub="Save changes to your library as they happen"
            toggle={{ value: localAutoBackupEnabled, onChange: () => toggleSetting("localAutoBackupEnabled") }}
          />
          <Row icon="save-outline" label="Back Up Now" busy={isLocalBackingUp} onPress={handleBackupNow} />
          <Row
            icon="arrow-undo-outline"
            label="Restore Backup"
            busy={isLocalRestoring}
            onPress={isLocalBackingUp ? undefined : handleRestoreBackup}
          />
          <Row icon="search-outline" label="Look for a Backup" busy={isScanningBackup} onPress={handleScanBackup} />
        </Section>

        <Section title="About">
          <Row
            icon="arrow-up-circle-outline"
            label="Software Update"
            sub={hasUpdate ? `Version ${releaseInfo?.version ?? ""} is ready`.replace("  ", " ") : "Up to date"}
            badge={hasUpdate}
            onPress={() => router.push("/software_update" as any)}
          />
          <Row icon="help-circle-outline" label="Help" onPress={() => router.push("/faq" as any)} />
          <Row icon="lock-closed-outline" label="Privacy Policy" onPress={() => router.push("/privacy_policy" as any)} />
          <Row icon="person-circle-outline" label="About the Creator" onPress={() => router.push("/about_creator" as any)} />
        </Section>

        <View style={st.footer}>
          <Image source={require("../../assets/images/icon.png")} style={st.appIcon} contentFit="cover" />
          <Text style={st.appName}>AuraMusic</Text>
          <Text style={st.version}>Version {APP_VERSION}</Text>
        </View>
      </ScrollView>

      <LiquidSheet
        visible={!!qualitySheet}
        onClose={() => setQualitySheet(null)}
        title={shownQuality ? QUALITY[shownQuality].title : ""}
      >
        <SheetGroup>
          {QUALITY_OPTIONS.map((option) => (
            <SheetAction
              key={option.value}
              label={option.label}
              detail={option.detail}
              selected={!!shownQuality && quality[shownQuality] === option.value}
              onPress={() => {
                if (shownQuality) chooseQuality(shownQuality, option.value);
                setQualitySheet(null);
              }}
            />
          ))}
        </SheetGroup>
      </LiquidSheet>
    </View>
  );
}

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.background },
  flex: { flex: 1, minWidth: 0 },
  headerTitle: { fontFamily: "Manrope_700Bold", fontSize: 34, letterSpacing: -0.8, color: palette.ink },
  section: { marginTop: 28 },
  sectionTitle: { fontFamily: "Manrope_700Bold", fontSize: 18, letterSpacing: -0.3, color: palette.ink, marginBottom: 10, marginLeft: 4 },
  note: { fontFamily: "Inter_400Regular", fontSize: 13, lineHeight: 19, color: palette.inkMuted, marginTop: 10, marginHorizontal: 6 },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: 54, backgroundColor: "rgba(255,255,255,0.14)" },
  row: { minHeight: 54, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 11 },
  rowIcon: { width: 26, alignItems: "flex-start" },
  rowLabel: { fontFamily: "Inter_500Medium", fontSize: 16, lineHeight: 21, color: palette.ink },
  rowSub: { fontFamily: "Inter_400Regular", fontSize: 13, lineHeight: 18, color: palette.inkMuted, marginTop: 1 },
  rowValue: { fontFamily: "Inter_400Regular", fontSize: 15, color: palette.inkMuted },
  destructive: { color: palette.coral },
  badge: { position: "absolute", top: -1, left: 15, width: 9, height: 9, borderRadius: 5, backgroundColor: palette.coral },
  storage: { paddingHorizontal: 16, paddingVertical: 16 },
  bar: { height: 10, borderRadius: 5, flexDirection: "row", overflow: "hidden", backgroundColor: "rgba(255,255,255,0.10)" },
  barDownloads: { backgroundColor: palette.primary },
  barCache: { backgroundColor: "rgba(255,255,255,0.62)" },
  legend: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", marginTop: 12 },
  dot: { width: 8, height: 8, borderRadius: 4, marginRight: 7 },
  secondDot: { marginLeft: 20 },
  legendText: { fontFamily: "Inter_400Regular", fontSize: 14, color: palette.inkMuted },
  limitLabel: { marginBottom: 12 },
  footer: { alignItems: "center", marginTop: 36, marginBottom: 12 },
  appIcon: { width: 60, height: 60, borderRadius: 15 },
  appName: { fontFamily: "Manrope_700Bold", fontSize: 17, color: palette.ink, marginTop: 12 },
  version: { fontFamily: "Inter_400Regular", fontSize: 13, color: palette.inkMuted, marginTop: 2 },
});
