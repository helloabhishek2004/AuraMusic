import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import { AppState, Linking, StatusBar, StyleSheet, Text, View } from "react-native";
import { FlashList } from "@shopify/flash-list";
import { useSharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLikesStore } from "@/src/features/likes/store/likes.store";
import { usePlayerStore } from "@/src/features/player/store/player.store";
import { useMediaCacheStore } from "@/src/features/cache/store/media-cache.store";
import { LocalMusicService } from "@/src/services/local-music.service";
import { MusicTrack } from "@/src/types/music";
import { PlayerTrack } from "@/src/features/player/types/player";
import { getArtworkUrl } from "@/src/features/player/utils/track-identity";
import { resolveArtwork } from "@/src/features/player/utils/artwork-resolver";
import { EmptyState } from "@/src/components/ui/empty-state";
import { LiquidSheet, SheetButton, SheetText } from "@/src/components/ui/glass";
import { IconButton } from "@/src/components/ui/icon-button";
import { MediaRow } from "@/src/components/ui/media-row";
import { PAGE_BAR_HEIGHT, PageBar } from "@/src/components/ui/page-bar";
import { PageBackground } from "@/src/components/ui/page-background";
import { SegmentedTabs } from "@/src/components/ui/segmented-tabs";
import { Skeleton } from "@/src/components/ui/skeleton";
import { palette } from "@/src/design/tokens";
import { usePlaybackInsets } from "@/src/hooks/use-playback-insets";
import { useScreenLayout } from "@/src/hooks/use-screen-layout";

const PAD = 20;
const TABS = ["Songs", "Folders"] as const;
type Tab = typeof TABS[number];
type Folder = [string, MusicTrack[]];

const OnboardingModal = React.memo(({
    visible,
    onGrantAccess,
    onDismiss,
}: {
    visible: boolean;
    onGrantAccess: () => void;
    onDismiss: () => void;
}) => (
    <LiquidSheet
        visible={visible}
        onClose={onDismiss}
        title="Access Your Local Music"
        leading={<Ionicons name="musical-notes" size={26} color={palette.primary} />}
    >
        <SheetText>
            Allow AuraMusic to read the audio files on your phone so you can browse folders and play them offline.
            Everything stays on your device.
        </SheetText>
        <SheetButton kind="primary" label="Continue" onPress={onGrantAccess} />
        <SheetButton label="Not Now" onPress={onDismiss} />
    </LiquidSheet>
));

const PermissionDeniedModal = React.memo(({
    visible,
    onRetry,
    onOpenSettings,
    onDismiss,
}: {
    visible: boolean;
    onRetry: () => void;
    onOpenSettings: () => void;
    onDismiss: () => void;
}) => (
    <LiquidSheet
        visible={visible}
        onClose={onDismiss}
        title="Audio Permission Needed"
        leading={<Ionicons name="lock-closed" size={26} color={palette.coral} />}
    >
        <SheetText>
            AuraMusic can't read your audio files yet. Turn on Music and audio in App Settings, or try again.
        </SheetText>
        <SheetButton kind="primary" label="Open App Settings" onPress={onOpenSettings} />
        <SheetButton label="Try Again" onPress={onRetry} />
    </LiquidSheet>
));

const formatName = (mime?: string) => mime?.split("/")[1]?.toUpperCase().replace("MPEG", "MP3");

const LocalTrackRow = React.memo(({ track, onPlay }: { track: MusicTrack; onPlay: (track: MusicTrack) => void }) => {
    const cached = useMediaCacheStore((s) => s.metadata[track.id]?.track) as any;
    const isActive = usePlayerStore((s) => s.currentTrack?.id === track.id);
    const isLiked = useLikesStore((s) => !!s.likedTrackIds[track.id]);
    const toggleLike = useLikesStore((s) => s.toggleLike);

    const title = cached?.title || track.title;
    const artist = cached?.artist && cached.artist !== "Local Artist" && cached.artist !== "Local"
        ? cached.artist
        : track.artist || "Unknown Artist";
    const hasCachedArt = cached?.art || cached?.artwork || cached?.artworkUrl || cached?.thumbnail || cached?.image;

    return (
        <MediaRow
            title={title}
            subtitle={[artist, formatName(track.mimeType)].filter(Boolean).join(" · ")}
            artwork={resolveArtwork(cached || track, "card")}
            detail={track.time || undefined}
            current={isActive}
            accessibilityLabel={`Play ${title} by ${artist}`}
            onPress={() => onPlay(track)}
        >
            <IconButton
                icon={isLiked ? "heart" : "heart-outline"}
                color={isLiked ? palette.primary : palette.inkMuted}
                label={isLiked ? `Unlike ${title}` : `Like ${title}`}
                selected={isLiked}
                onPress={() => toggleLike({
                    id: track.id,
                    title,
                    artist,
                    art: getArtworkUrl(hasCachedArt ? cached : track, "card") || "",
                    url: track.url || "",
                    duration: 0,
                    isLocal: true,
                    source: "local",
                })}
            />
        </MediaRow>
    );
});
LocalTrackRow.displayName = "LocalTrackRow";

export default function LocalLibraryScreen() {
    const insets = useSafeAreaInsets();
    const { bottomPadding } = usePlaybackInsets();
    const { gutter } = useScreenLayout();
    const scrollY = useSharedValue(0);
    const setQueue = usePlayerStore(s => s.setQueue);
    const setActiveContext = usePlayerStore(s => s.setActiveContext);

    const [activeTab, setActiveTab] = useState<Tab>("Songs");
    const [isLoading, setIsLoading] = useState(true);
    const [tracks, setTracks] = useState<MusicTrack[]>([]);
    const [folders, setFolders] = useState<Record<string, MusicTrack[]>>({});
    const [grantedFolders, setGrantedFolders] = useState<string[]>([]);
    const [showOnboarding, setShowOnboarding] = useState(false);
    const [showPermissionDenied, setShowPermissionDenied] = useState(false);

    const loadLocalMedia = useCallback(async () => {
        setIsLoading(true);
        try {
            const hasPerm = await LocalMusicService.hasPermission();
            if (hasPerm) {
                setGrantedFolders(["Device Storage"]);
                const localTracks = await LocalMusicService.getLocalTracks();
                
                const cacheStore = useMediaCacheStore.getState();
                const decoratedTracks = localTracks.map(track => {
                    const cached = cacheStore.getCachedTrack(track.id);
                    if (cached && cached.track) {
                        return {
                            ...track,
                            title: cached.track.title || track.title,
                            artist: cached.track.artist || track.artist,
                            art: cached.track.art || track.art,
                            album: cached.track.album || track.album,
                        };
                    }
                    return track;
                });

                setTracks(decoratedTracks);
                setFolders(LocalMusicService.groupByFolder(decoratedTracks));
            } else {
                setGrantedFolders([]);
                setTracks([]);
                setFolders({});
            }
        } catch {
            // The page shows its empty state
        } finally {
            setIsLoading(false);
        }
    }, []);

    // First access check & AppState return-from-settings sync
    useEffect(() => {
        const checkFirstAccess = async () => {
            try {
                const hasAccess = await LocalMusicService.hasAccessedBefore();
                const hasPerm = await LocalMusicService.hasPermission();

                // If first time AND no permission granted yet, show onboarding cleanly
                if (!hasAccess && !hasPerm) {
                    setIsLoading(false);
                    setShowOnboarding(true);
                } else {
                    loadLocalMedia();
                }
            } catch {
                setIsLoading(false);
            }
        };

        checkFirstAccess();

        const sub = AppState.addEventListener("change", async (nextState) => {
            if (nextState === "active") {
                const hasPerm = await LocalMusicService.hasPermission();
                if (hasPerm) {
                    setShowOnboarding(false);
                    setShowPermissionDenied(false);
                    await LocalMusicService.markFirstAccess();
                    loadLocalMedia();
                }
            }
        });
        return () => sub.remove();
    }, []);

    const handleOpenSettings = useCallback(() => {
        void Linking.openSettings();
    }, []);

    const handleGrantAccess = async () => {
        setShowOnboarding(false);

        try {
            // First request media permissions
            const hasPerm = await LocalMusicService.requestPermissions();

            if (hasPerm) {
                await LocalMusicService.markFirstAccess();
                loadLocalMedia();
            } else {
                setShowPermissionDenied(true);
            }
        } catch (e) {
            console.error("[LocalLibrary] Grant access failed:", e);
            setShowPermissionDenied(true);
        }
    };

    const handleRetryPermission = async () => {
        setShowPermissionDenied(false);
        const hasPerm = await LocalMusicService.requestPermissions();

        if (hasPerm) {
            handleGrantAccess();
        } else {
            setShowPermissionDenied(true);
        }
    };

    const handleOnboardingDismiss = async () => {
        setShowOnboarding(false);
        await LocalMusicService.markFirstAccess();
        loadLocalMedia();
    };

    const handlePlayTrack = useCallback(
        (track: MusicTrack, list: MusicTrack[] = tracks) => {
            const cacheStore = useMediaCacheStore.getState();
            const playerTracks: PlayerTrack[] = list.map((t) => {
                const cached = cacheStore.getCachedTrack(t.id);
                return {
                    id: t.id,
                    title: cached?.track?.title || t.title,
                    artist: (cached?.track?.artist && cached.track.artist !== "Local Artist" && cached.track.artist !== "Local") ? cached.track.artist : (t.artist || "Local"),
                    art: cached?.track?.art || t.art || "",
                    url: t.url || t.localUri || "",
                    isLocal: true,
                    duration: 0,
                    mimeType: t.mimeType,
                };
            });
            const startIndex = playerTracks.findIndex((t) => t.id === track.id);

            setActiveContext({ type: "local", id: "local" });
            setQueue(playerTracks, startIndex !== -1 ? startIndex : 0, {
                sourceId: "local",
                sourceType: "manual",
                generatedAt: Date.now()
            });
        },
        [setQueue, tracks]
    );

    const sortedFolders = useMemo(
        () => Object.entries(folders).sort((a, b) => b[1].length - a[1].length),
        [folders]
    );

    const playSong = useCallback((track: MusicTrack) => handlePlayTrack(track, tracks), [handlePlayTrack, tracks]);
    const hasTracks = tracks.length > 0;
    const showSongs = activeTab === "Songs";

    return (
        <View style={s.root}>
            <StatusBar barStyle="light-content" translucent backgroundColor="transparent" />
            <PageBackground />

            <FlashList<MusicTrack | Folder>
                key={activeTab}
                data={showSongs ? tracks : sortedFolders}
                showsVerticalScrollIndicator={false}
                onScroll={(event) => { scrollY.value = event.nativeEvent.contentOffset.y; }}
                scrollEventThrottle={16}
                contentContainerStyle={{ paddingHorizontal: gutter, paddingTop: insets.top + PAGE_BAR_HEIGHT + 6, paddingBottom: bottomPadding }}
                keyExtractor={(item, index) => Array.isArray(item) ? item[0] : `${item.id || "local"}-${index}`}
                renderItem={({ item }) => Array.isArray(item) ? (
                    <MediaRow
                        kind="playlist"
                        size={58}
                        title={item[0]}
                        subtitle={`${item[1].length} ${item[1].length === 1 ? "song" : "songs"}`}
                        artwork={resolveArtwork(item[1][0], "card")}
                        accessibilityHint="Plays this folder"
                        onPress={() => handlePlayTrack(item[1][0], item[1])}
                    >
                        <Ionicons name="play" size={18} color={palette.inkMuted} style={s.folderPlay} />
                    </MediaRow>
                ) : <LocalTrackRow track={item} onPlay={playSong} />}
                ListHeaderComponent={
                    <View style={s.header}>
                        <Text style={s.title} accessibilityRole="header">On This Device</Text>
                        {hasTracks && (
                            <>
                                <Text style={s.count}>
                                    {tracks.length} {tracks.length === 1 ? "song" : "songs"} in {sortedFolders.length} {sortedFolders.length === 1 ? "folder" : "folders"}
                                </Text>
                                <SegmentedTabs tabs={TABS} selected={activeTab} onSelect={setActiveTab} style={s.tabs} />
                            </>
                        )}
                    </View>
                }
                ListEmptyComponent={isLoading ? (
                    <View accessible accessibilityLabel="Finding your music">
                        {[0.6, 0.46, 0.7, 0.52, 0.64, 0.4].map((share) => (
                            <View key={share} style={s.loadingRow}>
                                <Skeleton width={50} height={50} radius={10} />
                                <View style={s.loadingText}>
                                    <Skeleton width={`${share * 100}%`} height={14} />
                                    <Skeleton width={`${share * 60}%`} height={12} />
                                </View>
                            </View>
                        ))}
                    </View>
                ) : grantedFolders.length === 0 ? (
                    <EmptyState
                        icon="folder-open-outline"
                        title="Play Your Own Files"
                        text="Allow audio access to see the songs already on your phone. They stay on your phone."
                        action={{ label: "Allow Access", onPress: handleGrantAccess }}
                    />
                ) : (
                    <EmptyState
                        icon="musical-notes-outline"
                        title="No Songs Found"
                        text="Put MP3, FLAC, M4A, WAV or OPUS files in Music or Downloads, then look again."
                        action={{ label: "Look Again", onPress: loadLocalMedia }}
                    />
                )}
                ListFooterComponent={hasTracks ? (
                    <View style={s.footer}>
                        <SheetButton label="Change Audio Access" onPress={handleOpenSettings} />
                    </View>
                ) : null}
            />

            <PageBar
                title="On This Device"
                scrollY={scrollY}
                titleAt={36}
                right={<IconButton round icon="refresh" label="Look for new songs" busy={isLoading} onPress={loadLocalMedia} />}
            />

            <OnboardingModal
                visible={showOnboarding}
                onGrantAccess={handleGrantAccess}
                onDismiss={handleOnboardingDismiss}
            />
            <PermissionDeniedModal
                visible={showPermissionDenied}
                onRetry={handleRetryPermission}
                onOpenSettings={handleOpenSettings}
                onDismiss={() => setShowPermissionDenied(false)}
            />
        </View>
    );
}

const s = StyleSheet.create({
    root: { flex: 1, backgroundColor: palette.background },
    header: { marginBottom: 10 },
    title: { fontFamily: "Manrope_700Bold", fontSize: 34, letterSpacing: -0.8, color: palette.ink },
    count: { fontFamily: "Inter_400Regular", fontSize: 15, color: palette.inkMuted, marginTop: 4 },
    tabs: { marginTop: 16, alignSelf: "flex-start" },
    folderPlay: { marginHorizontal: 12 },
    loadingRow: { flexDirection: "row", alignItems: "center", gap: 13, height: 66 },
    loadingText: { flex: 1, gap: 8 },
    footer: { marginTop: 24 },
});
