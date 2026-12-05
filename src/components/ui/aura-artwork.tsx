import React, { memo, useMemo, useState, useEffect } from 'react';
import { StyleSheet, View, Text, StyleProp, ViewStyle, ImageStyle } from 'react-native';
import { Image, ImageProps } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { 
  isGeneratedArtwork, 
  parseGeneratedArtwork, 
  getDeterministicGradient, 
  getInitials 
} from '@/src/features/player/utils/artwork-resolver';
import { palette, radius } from '@/src/design/tokens';

export type AuraArtworkProps = Omit<ImageProps, 'source'> & {
  source?: string | { uri: string } | null;
  placeholderUri?: string | null;
  entityName?: string;
  entityType?: 'song' | 'artist' | 'album' | 'playlist';
  fallbackIcon?: keyof typeof Ionicons.prototype.props.name;
  hideFallbackGlyph?: boolean;
  borderRadius?: number;
};

const AuraArtworkComponent = ({
  source,
  placeholderUri,
  entityName,
  entityType = 'song',
  fallbackIcon,
  hideFallbackGlyph = false,
  borderRadius = radius.md,
  style,
  contentFit = 'cover',
  transition = 200,
  cachePolicy = 'memory-disk',
  ...props
}: AuraArtworkProps) => {
  const initialUri = typeof source === 'string' ? source : source?.uri;
  const [imageFailed, setImageFailed] = useState(false);

  // [ARTWORK TRACE] Reset failure state if source changes
  useEffect(() => {
    setImageFailed(false);
  }, [initialUri]);

  const uri = imageFailed ? null : initialUri;

  const generated = useMemo(() => {
    if (!uri || isGeneratedArtwork(uri)) {
      const parsed = uri ? parseGeneratedArtwork(uri) : null;
      const name = parsed?.name || entityName || 'A';
      const type = parsed?.type || entityType;
      const colors = getDeterministicGradient(name);
      const initials = getInitials(name);
      
      // [ARTWORK TRACE] Logging generated artwork usage
      if (__DEV__) {
        console.log(`[ARTWORK TRACE] type=${type} name="${name}" input="${initialUri}" output="aura://generated"`);
      }
      
      return { name, type, colors, initials };
    }
    
    // [ARTWORK TRACE] Logging real artwork usage
    if (__DEV__) {
      console.log(`[ARTWORK TRACE] type=${entityType} name="${entityName}" input="${initialUri}" output="${uri}"`);
    }
    
    return null;
  }, [uri, initialUri, entityName, entityType]);

  const containerStyle = useMemo(() => [
    styles.container,
    { borderRadius },
    style as any,
  ], [borderRadius, style]);

  // ── CASE 1: Valid Remote / Local Artwork ──────────────────────────────────
  if (uri && !isGeneratedArtwork(uri)) {
    const validPlaceholder =
      placeholderUri &&
      !isGeneratedArtwork(placeholderUri) &&
      !placeholderUri.includes('placeholder') &&
      placeholderUri !== uri
        ? { uri: placeholderUri }
        : undefined;
    return (
      <Image
        {...props}
        source={{ uri }}
        placeholder={validPlaceholder}
        placeholderContentFit={contentFit}
        style={containerStyle}
        contentFit={contentFit}
        transition={transition}
        cachePolicy={cachePolicy}
        onError={() => {
          if (__DEV__) {
            console.log(`[ARTWORK TRACE ERROR] Image load failed for: ${uri}`);
          }
          setImageFailed(true);
        }}
      />
    );
  }

  // ── CASE 2: Muted Tonal Fallback with Music Symbol ────────────────────────
  if (generated) {
    const flatStyle = StyleSheet.flatten(style) as any;
    const dim = typeof flatStyle?.width === 'number' ? flatStyle.width : 120;
    const isSmall = dim < 64;
    const defaultGlyph =
      fallbackIcon ||
      (generated.type === 'artist'
        ? 'person-outline'
        : generated.type === 'album'
        ? 'disc-outline'
        : generated.type === 'playlist'
        ? 'albums-outline'
        : 'musical-notes');
    const iconSize = isSmall ? Math.max(16, Math.round(dim * 0.42)) : Math.min(48, Math.round(dim * 0.28));

    return (
      <View style={containerStyle}>
        <LinearGradient
          colors={generated.colors}
          style={StyleSheet.absoluteFill}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
        />
        {!hideFallbackGlyph && (
          <View style={styles.initialsContainer}>
            <View
              style={[
                styles.emblemRing,
                {
                  width: Math.round(iconSize * 1.9),
                  height: Math.round(iconSize * 1.9),
                  borderRadius: Math.round(iconSize * 0.95),
                },
              ]}
            >
              <Ionicons name={defaultGlyph as any} size={iconSize} color="rgba(226, 221, 238, 0.56)" />
            </View>
          </View>
        )}

        {/* Subtle glass overlay for depth */}
        <View style={[StyleSheet.absoluteFill, styles.overlay]} pointerEvents="none" />
      </View>
    );
  }

  // ── CASE 3: Absolute Fallback (Muted Obsidian + Music Symbol) ─────────────
  if (__DEV__) {
    console.log(`[ARTWORK TRACE ERROR] Empty output returned for: ${entityName}`);
  }
  return (
    <View style={[containerStyle, styles.absoluteFallback]}>
      <Ionicons name="musical-notes" size={24} color="rgba(226, 221, 238, 0.42)" />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    height: '100%',
    backgroundColor: '#121219',
    overflow: 'hidden',
  },
  initialsContainer: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emblemRing: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.045)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.10)',
  },
  overlay: {
    backgroundColor: 'rgba(255,255,255,0.025)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  absoluteFallback: {
    backgroundColor: '#14141C',
    alignItems: 'center',
    justifyContent: 'center',
  }
});

export const AuraArtwork = memo(AuraArtworkComponent);
