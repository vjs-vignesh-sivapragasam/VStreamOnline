import { Text, ActivityIndicator, TextInput, View, StatusBar } from '@/components/Themed';
import React, { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import {
  ScrollView,
  Pressable,
  StyleSheet,
  TouchableOpacity,
  Image,
  FlatList,
  useWindowDimensions,
  RefreshControl,
  Modal,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { isHapticsSupported } from '@/utils/platform';
import BottomSpacing from '@/components/BottomSpacing';
import { SafeAreaView } from 'react-native-safe-area-context';
import BlurGradientBackground from '@/components/BlurGradientBackground';
import { useTheme } from '@/contexts/ThemeContext';
import {
  fetchTamilMVRecentlyAdded,
  getTamilMVBaseUrlAsync,
  searchTamilMV,
  getPaginationItems,
  GroupedItem,
  TorrentItem,
} from '@/hooks/useTamilMv';
import { tmdbService } from '@/services/TmdbService';
import { addonService, AddonCatalogOption } from '@/services/AddonService';
import { storageService } from '@/utils/StorageService';
import { useLocalSearchParams, router } from 'expo-router';
import { SvgXml } from 'react-native-svg';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  FadeIn,
  FadeInDown,
  FadeInUp,
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  withRepeat,
  withSequence,
} from 'react-native-reanimated';
import { DefaultPosterImgXml } from '@/utils/Svg';

const PRIME_LOGO = require('@/assets/images/prime-logo.png');

interface OttPlatformConfig {
  key:
    | 'netflix'
    | 'prime'
    | 'disney'
    | 'appletv'
    | 'max'
    | 'hulu'
    | 'jiocinema'
    | 'zee5'
    | 'sonyliv'
    | 'sunnxt'
    | 'aha'
    | 'hoichoi'
    | 'crunchyroll'
    | 'paramount'
    | 'peacock'
    | 'lionsgate'
    | 'mubi';
  name: string;
  providerId: string;
  accentColor: string;
  bgColor: string;
  borderColor: string;
  defaultRegion?: 'IN' | 'US';
  logoImage?: any;
  svgXml?: string;
}

const NETFLIX_SVG = `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
  <path d="M16 56V8H25.2L25.2 54.4C22 54.8 18.8 55.3 16 56Z" fill="#B1060F"/>
  <path d="M38.8 8H48V56C45.2 55.3 42 54.8 38.8 54.4V8Z" fill="#B1060F"/>
  <path d="M16 8L38.8 54.4C41.9 54.8 45 55.3 48 56L25.2 8H16Z" fill="#E50914"/>
</svg>`;
const DISNEY_SVG = `<svg viewBox="0 0 120 56" fill="none" xmlns="http://www.w3.org/2000/svg">
  <path d="M22 14C36 6 58 6 70 15" stroke="#53B8FF" stroke-width="3" stroke-linecap="round"/>
  <text x="14" y="42" fill="#FFFFFF" font-family="sans-serif" font-size="22" font-weight="800" letter-spacing="0.5">Disney</text>
  <path d="M96 24V40M88 32H104" stroke="#53B8FF" stroke-width="4" stroke-linecap="round"/>
</svg>`;

const APPLETV_SVG = `<svg viewBox="0 0 120 48" fill="none" xmlns="http://www.w3.org/2000/svg">
  <path d="M35.5 16.5C36.6 15.2 37.3 13.4 37.1 11.6C35.5 11.7 33.6 12.7 32.5 14C31.5 15.2 30.6 17 30.9 18.8C32.6 18.9 34.4 17.8 35.5 16.5ZM37.2 19.3C34.7 19.2 32.6 20.7 31.4 20.7C30.2 20.7 28.4 19.4 26.4 19.4C23.8 19.4 21.4 20.9 20.1 23.2C17.4 27.9 19.4 34.9 22 38.7C23.3 40.6 24.8 42.7 26.8 42.6C28.7 42.5 29.5 41.4 31.8 41.4C34.1 41.4 34.8 42.6 36.8 42.6C38.9 42.6 40.2 40.7 41.5 38.8C43 36.6 43.6 34.5 43.6 34.4C43.5 34.3 39.5 32.8 39.5 28.2C39.5 24.3 42.7 22.4 42.8 22.3C41 19.6 38.2 19.3 37.2 19.3Z" fill="#FFFFFF"/>
  <text x="50" y="36" fill="#FFFFFF" font-family="sans-serif" font-size="22" font-weight="700">tv+</text>
</svg>`;

const MAX_SVG = `<svg viewBox="0 0 120 48" fill="none" xmlns="http://www.w3.org/2000/svg">
  <text x="20" y="34" fill="#FFFFFF" font-family="sans-serif" font-size="30" font-weight="900" letter-spacing="1">max</text>
</svg>`;

const HULU_SVG = `<svg viewBox="0 0 120 48" fill="none" xmlns="http://www.w3.org/2000/svg">
  <text x="20" y="34" fill="#1CE783" font-family="sans-serif" font-size="30" font-weight="900" letter-spacing="0.5">hulu</text>
</svg>`;

const JIOCINEMA_SVG = `<svg viewBox="0 0 120 48" fill="none" xmlns="http://www.w3.org/2000/svg">
  <circle cx="24" cy="24" r="13" fill="#D9008D"/>
  <path d="M20 18L30 24L20 30V18Z" fill="#FFFFFF"/>
  <text x="44" y="31" fill="#FFFFFF" font-family="sans-serif" font-size="22" font-weight="900" letter-spacing="0.3">Jio</text>
</svg>`;

const ZEE5_SVG = `<svg viewBox="0 0 120 48" fill="none" xmlns="http://www.w3.org/2000/svg">
  <text x="14" y="34" fill="#FFFFFF" font-family="sans-serif" font-size="28" font-weight="900" letter-spacing="1">ZEE</text>
  <text x="72" y="34" fill="#A855F7" font-family="sans-serif" font-size="30" font-weight="900">5</text>
</svg>`;

const SONYLIV_SVG = `<svg viewBox="0 0 120 48" fill="none" xmlns="http://www.w3.org/2000/svg">
  <text x="12" y="32" fill="#FFFFFF" font-family="sans-serif" font-size="22" font-weight="800">Sony</text>
  <text x="66" y="32" fill="#F59E0B" font-family="sans-serif" font-size="24" font-weight="900">LIV</text>
</svg>`;

const SUNNXT_SVG = `<svg viewBox="0 0 120 48" fill="none" xmlns="http://www.w3.org/2000/svg">
  <circle cx="22" cy="24" r="10" fill="#FF6B00"/>
  <text x="38" y="31" fill="#FFFFFF" font-family="sans-serif" font-size="20" font-weight="900" letter-spacing="0.4">SUN</text>
</svg>`;

const AHA_SVG = `<svg viewBox="0 0 120 48" fill="none" xmlns="http://www.w3.org/2000/svg">
  <text x="20" y="35" fill="#FF6D00" font-family="sans-serif" font-size="32" font-weight="900" letter-spacing="0.5">aha</text>
</svg>`;

const HOICHOI_SVG = `<svg viewBox="0 0 120 48" fill="none" xmlns="http://www.w3.org/2000/svg">
  <text x="10" y="33" fill="#FF2E63" font-family="sans-serif" font-size="24" font-weight="900" letter-spacing="0.4">hoichoi</text>
</svg>`;

const CRUNCHYROLL_SVG = `<svg viewBox="0 0 120 48" fill="none" xmlns="http://www.w3.org/2000/svg">
  <circle cx="30" cy="24" r="14" fill="#F47521"/>
  <circle cx="33" cy="22" r="6" fill="#1A0E05"/>
  <text x="52" y="31" fill="#F47521" font-family="sans-serif" font-size="20" font-weight="900">CR</text>
</svg>`;

const PARAMOUNT_SVG = `<svg viewBox="0 0 120 48" fill="none" xmlns="http://www.w3.org/2000/svg">
  <path d="M36 12L24 36H48L36 12Z" fill="#0064FF"/>
  <path d="M22 14C28 9 44 9 50 14" stroke="#FFFFFF" stroke-width="2.5" stroke-linecap="round"/>
  <text x="56" y="33" fill="#FFFFFF" font-family="sans-serif" font-size="22" font-weight="900">+</text>
</svg>`;

const PEACOCK_SVG = `<svg viewBox="0 0 120 48" fill="none" xmlns="http://www.w3.org/2000/svg">
  <text x="10" y="32" fill="#FFFFFF" font-family="sans-serif" font-size="21" font-weight="800">peacock</text>
  <circle cx="102" cy="18" r="3" fill="#F59E0B"/>
  <circle cx="102" cy="26" r="3" fill="#10B981"/>
  <circle cx="102" cy="34" r="3" fill="#3B82F6"/>
</svg>`;

const LIONSGATE_SVG = `<svg viewBox="0 0 120 48" fill="none" xmlns="http://www.w3.org/2000/svg">
  <text x="10" y="25" fill="#FFFFFF" font-family="sans-serif" font-size="14" font-weight="900" letter-spacing="1">LIONSGATE</text>
  <text x="10" y="40" fill="#F59E0B" font-family="sans-serif" font-size="12" font-weight="800" letter-spacing="2">PLAY</text>
</svg>`;

const MUBI_SVG = `<svg viewBox="0 0 120 48" fill="none" xmlns="http://www.w3.org/2000/svg">
  <circle cx="22" cy="18" r="4" fill="#FFFFFF"/>
  <circle cx="34" cy="18" r="4" fill="#FFFFFF"/>
  <circle cx="22" cy="30" r="4" fill="#FFFFFF"/>
  <circle cx="34" cy="30" r="4" fill="#FFFFFF"/>
  <text x="46" y="31" fill="#FFFFFF" font-family="sans-serif" font-size="21" font-weight="900" letter-spacing="1.2">MUBI</text>
</svg>`;

const OTT_PLATFORMS: OttPlatformConfig[] = [
  {
    key: 'netflix',
    name: 'Netflix',
    providerId: '8',
    accentColor: '#E50914',
    bgColor: '#000000',
    borderColor: 'rgba(229, 9, 20, 0.4)',
    svgXml: NETFLIX_SVG,
  },
  {
    key: 'prime',
    name: 'Prime Video',
    providerId: '9|119',
    accentColor: '#00A8E1',
    bgColor: '#002642',
    borderColor: 'rgba(0, 168, 225, 0.45)',
    logoImage: PRIME_LOGO,
  },
  {
    key: 'disney',
    name: 'Disney+',
    providerId: '337|122',
    accentColor: '#53B8FF',
    bgColor: '#081847',
    borderColor: 'rgba(83, 184, 255, 0.35)',
    svgXml: DISNEY_SVG,
  },
  {
    key: 'appletv',
    name: 'Apple TV+',
    providerId: '350',
    accentColor: '#FFFFFF',
    bgColor: '#16161A',
    borderColor: 'rgba(255, 255, 255, 0.2)',
    svgXml: APPLETV_SVG,
  },
  {
    key: 'max',
    name: 'Max',
    providerId: '1899|384',
    accentColor: '#4D6BFF',
    bgColor: '#090D36',
    borderColor: 'rgba(77, 107, 255, 0.4)',
    svgXml: MAX_SVG,
  },
  {
    key: 'hulu',
    name: 'Hulu',
    providerId: '15',
    accentColor: '#1CE783',
    bgColor: '#081D14',
    borderColor: 'rgba(28, 231, 131, 0.35)',
    defaultRegion: 'US',
    svgXml: HULU_SVG,
  },
  {
    key: 'jiocinema',
    name: 'JioCinema',
    providerId: '220',
    accentColor: '#D9008D',
    bgColor: '#24061B',
    borderColor: 'rgba(217, 0, 141, 0.42)',
    defaultRegion: 'IN',
    svgXml: JIOCINEMA_SVG,
  },
  {
    key: 'zee5',
    name: 'ZEE5',
    providerId: '232',
    accentColor: '#A855F7',
    bgColor: '#1A0B2E',
    borderColor: 'rgba(168, 85, 247, 0.42)',
    defaultRegion: 'IN',
    svgXml: ZEE5_SVG,
  },
  {
    key: 'sonyliv',
    name: 'SonyLIV',
    providerId: '237',
    accentColor: '#F59E0B',
    bgColor: '#1F1406',
    borderColor: 'rgba(245, 158, 11, 0.42)',
    defaultRegion: 'IN',
    svgXml: SONYLIV_SVG,
  },
  {
    key: 'sunnxt',
    name: 'Sun NXT',
    providerId: '309',
    accentColor: '#FF6B00',
    bgColor: '#261004',
    borderColor: 'rgba(255, 107, 0, 0.42)',
    defaultRegion: 'IN',
    svgXml: SUNNXT_SVG,
  },
  {
    key: 'aha',
    name: 'Aha',
    providerId: '532',
    accentColor: '#FF6D00',
    bgColor: '#241004',
    borderColor: 'rgba(255, 109, 0, 0.42)',
    defaultRegion: 'IN',
    svgXml: AHA_SVG,
  },
  {
    key: 'hoichoi',
    name: 'Hoichoi',
    providerId: '315',
    accentColor: '#FF2E63',
    bgColor: '#260611',
    borderColor: 'rgba(255, 46, 99, 0.42)',
    defaultRegion: 'IN',
    svgXml: HOICHOI_SVG,
  },
  {
    key: 'crunchyroll',
    name: 'Crunchyroll',
    providerId: '283',
    accentColor: '#F47521',
    bgColor: '#261205',
    borderColor: 'rgba(244, 117, 33, 0.42)',
    svgXml: CRUNCHYROLL_SVG,
  },
  {
    key: 'paramount',
    name: 'Paramount+',
    providerId: '531',
    accentColor: '#0064FF',
    bgColor: '#051436',
    borderColor: 'rgba(0, 100, 255, 0.42)',
    defaultRegion: 'US',
    svgXml: PARAMOUNT_SVG,
  },
  {
    key: 'peacock',
    name: 'Peacock',
    providerId: '386',
    accentColor: '#F59E0B',
    bgColor: '#18181D',
    borderColor: 'rgba(245, 158, 11, 0.35)',
    defaultRegion: 'US',
    svgXml: PEACOCK_SVG,
  },
  {
    key: 'lionsgate',
    name: 'Lionsgate Play',
    providerId: '561',
    accentColor: '#F59E0B',
    bgColor: '#1C1406',
    borderColor: 'rgba(245, 158, 11, 0.38)',
    defaultRegion: 'IN',
    svgXml: LIONSGATE_SVG,
  },
  {
    key: 'mubi',
    name: 'MUBI',
    providerId: '11',
    accentColor: '#3B82F6',
    bgColor: '#0A1633',
    borderColor: 'rgba(59, 130, 246, 0.4)',
    svgXml: MUBI_SVG,
  },
];

interface OttCategoryDef {
  key: string;
  title: string;
  mediaType: 'movie' | 'tv';
  regionOverride?: 'IN' | 'US';
  extraParams?: Record<string, string>;
}

const OTT_CATEGORY_SECTIONS: OttCategoryDef[] = [
  { key: 'trending-tv', title: 'Popular TV Shows', mediaType: 'tv' },
  { key: 'trending-movies', title: 'Popular Movies', mediaType: 'movie' },
  { key: 'us-tv', title: 'US TV Shows', mediaType: 'tv', regionOverride: 'US', extraParams: { with_original_language: 'en' } },
  { key: 'hollywood', title: 'Hollywood Movies', mediaType: 'movie', regionOverride: 'US', extraParams: { with_original_language: 'en' } },
  { key: 'indian', title: 'Indian Movies', mediaType: 'movie', regionOverride: 'IN', extraParams: { with_original_language: 'hi|ta|te|ml|kn' } },
  { key: 'action', title: 'Action & Adventure', mediaType: 'movie', extraParams: { with_genres: '28,12' } },
  { key: 'crime-tv', title: 'Crime & Mystery Series', mediaType: 'tv', extraParams: { with_genres: '80,9648' } },
  { key: 'comedy', title: 'Comedy', mediaType: 'movie', extraParams: { with_genres: '35' } },
  { key: 'anime', title: 'Animation & Anime', mediaType: 'tv', extraParams: { with_genres: '16' } },
];

// ─── Utility: Clean Movie Title ───────────────────────────────────────────────

export type MovieCategoryKey =
  | 'all'
  | 'kollywood'
  | 'hollywood'
  | 'series'
  | 'tollywood'
  | 'bollywood'
  | 'mollywood';

export const CATEGORY_CONFIG: {
  key: MovieCategoryKey;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
  { key: 'all', label: 'All', icon: 'apps-outline' },
  { key: 'kollywood', label: 'Kollywood', icon: 'film-outline' },
  { key: 'hollywood', label: 'Hollywood', icon: 'videocam-outline' },
  { key: 'series', label: 'Web Series', icon: 'tv-outline' },
  { key: 'tollywood', label: 'Tollywood', icon: 'film-outline' },
  { key: 'bollywood', label: 'Bollywood', icon: 'film-outline' },
  { key: 'mollywood', label: 'Mollywood', icon: 'film-outline' },
];

// Caches for maximum performance & zero re-computation
const categoryCache = new WeakMap<GroupedItem, MovieCategoryKey>();
const titleCache = new Map<string, string>();
const globalPosterCache = new Map<string, string | null>();

// Concurrency-limited poster loader (max 3 concurrent)
class PosterQueue {
  private queue: (() => Promise<void>)[] = [];
  private activeCount = 0;
  private maxConcurrent = 3;

  enqueue(fn: () => Promise<void>) {
    this.queue.push(fn);
    this.processNext();
  }

  private processNext() {
    if (this.activeCount >= this.maxConcurrent || this.queue.length === 0) return;
    const task = this.queue.shift();
    if (!task) return;
    this.activeCount++;
    task().finally(() => {
      this.activeCount--;
      this.processNext();
    });
  }
}

const posterQueue = new PosterQueue();

export function getGroupCategory(group: GroupedItem): MovieCategoryKey {
  const cached = categoryCache.get(group);
  if (cached) return cached;

  let result: MovieCategoryKey = 'kollywood';

  const isSeries =
    (group as any).type === 'series' ||
    group.items.some((i) => {
      const t = (i.title || '').toLowerCase();
      const url = (i.guid || i.groupid || '').toLowerCase();
      return (
        /series|season|episode|s\d{2}|e\d{2}|ep\s*\(/i.test(t) ||
        url.includes('/19-web-series') ||
        url.includes('series')
      );
    });

  if (isSeries) {
    result = 'series';
  } else {
    const best = group.items.find((i) => i.poster) ?? group.items[0];
    const lang = (best?.language || '').toLowerCase();
    const allTitles = group.items.map((i) => (i.title || '').toLowerCase()).join(' ');
    const allUrls = group.items.map((i) => (i.guid || i.groupid || '').toLowerCase()).join(' ');

    // 1. Hollywood (English, forum 17 multi-audio Hollywood, or Hollywood in title/url)
    if (
      lang === 'english' ||
      allTitles.includes('hollywood') ||
      allUrls.includes('17-hollywood') ||
      allUrls.includes('/forums/forum/46-') ||
      allUrls.includes('/forums/forum/49-') ||
      allUrls.includes('/forums/forum/50-')
    ) {
      result = 'hollywood';
    } else if (lang === 'telugu' || allTitles.includes('telugu') || allUrls.includes('telugu')) {
      result = 'tollywood';
    } else if (lang === 'hindi' || allTitles.includes('hindi') || allUrls.includes('hindi')) {
      result = 'bollywood';
    } else if (lang === 'malayalam' || allTitles.includes('malayalam') || allUrls.includes('malayalam')) {
      result = 'mollywood';
    } else {
      result = 'kollywood';
    }
  }

  categoryCache.set(group, result);
  return result;
}

const cleanMovieTitle = (title: string): string => {
  if (!title) return '';
  const cached = titleCache.get(title);
  if (cached !== undefined) return cached;

  const cleaned = title
    .replace(/^(?:https?:\/\/)?(?:www\.)?[\w\.-]+\.(?:com|org|net|cz|win|pm|re|to|yt|wf|ws|me|solar|mx|cards|pizza|fi|live)\s*[-_:]\s*/gi, '')
    .replace(/^(?:https?:\/\/)?(?:www\.)?(?:1tamilmv|tamilmv)[\w\.-]*\s*[-_:]\s*/gi, '')
    .replace(/^\[?\b(?:1tamilmv|tamilmv)\b\]?\s*[-_:]?\s*/gi, '')
    .replace(/\b(?:1tamilmv|tamilmv)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  titleCache.set(title, cleaned);
  return cleaned;
};

// ─── Search Movie Card Component ─────────────────────────────────────────────

const TRENDING_CHIPS = ['Action', 'Thriller', 'Sci-Fi', 'Comedy', 'Tamil', 'Anime', '2025'];

const AnimatedOttCard = React.memo(({
  platform,
  index,
  onPress,
}: {
  platform: OttPlatformConfig;
  index: number;
  onPress: (platform: OttPlatformConfig) => void;
}) => {
  const scale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <Animated.View
      entering={FadeInDown.delay(80 + index * 60).springify().damping(16)}
      style={[styles.ottGridCardWrap, animatedStyle]}
    >
      <Pressable
        style={[
          styles.ottGridCard,
          { borderColor: platform.borderColor },
        ]}
        onPressIn={() => {
          scale.value = withSpring(0.95, { damping: 14, stiffness: 280 });
        }}
        onPressOut={() => {
          scale.value = withSpring(1, { damping: 14, stiffness: 280 });
        }}
        onPress={() => onPress(platform)}
        accessibilityLabel={platform.name}
      >
        <LinearGradient
          colors={[platform.accentColor + '2A', platform.bgColor, '#0A0A0E']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        <View style={styles.ottGridLogoWrap}>
          {platform.logoImage ? (
            <Image
              source={platform.logoImage}
              style={styles.ottGridLogoImg}
              resizeMode="contain"
            />
          ) : platform.svgXml ? (
            <SvgXml xml={platform.svgXml} width={64} height={34} />
          ) : null}
        </View>
        <View style={styles.ottGridFooter}>
          <View>
            <Text style={styles.ottGridName}>{platform.name}</Text>
            <Text style={styles.ottGridHint}>Browse catalog</Text>
          </View>
          <View style={[styles.ottGridArrowBadge, { backgroundColor: platform.accentColor + '22' }]}>
            <Ionicons name="chevron-forward" size={14} color="#FFFFFF" />
          </View>
        </View>
      </Pressable>
    </Animated.View>
  );
});

const SearchMovieCard = React.memo(({
  group,
  cardWidth,
  posterHeight,
  onPress,
}: {
  group: GroupedItem;
  cardWidth: number;
  posterHeight: number;
  onPress: (group: GroupedItem) => void;
}) => {
  const [imgError, setImgError] = useState(false);
  const cardScale = useSharedValue(1);
  const cardAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: cardScale.value }],
  }));
  const best: TorrentItem = group.items.find((i) => i.poster) ?? group.items[0];
  const type = (group as any).type || 'movie';
  const releasesCount = group.items.length;

  const titleKey = useMemo(() => {
    return `${(group.name || best?.title || '').toLowerCase().trim()}_${group.year || ''}_${type}`;
  }, [group.name, group.year, best?.title, type]);

  const [posterUri, setPosterUri] = useState<string | null>(() => {
    if (best?.poster) return best.poster;
    return globalPosterCache.get(titleKey) || null;
  });

  const cleanedTitle = useMemo(() => {
    return cleanMovieTitle(group.name ?? best?.title ?? '');
  }, [group.name, best?.title]);

  useEffect(() => {
    if (best?.poster) {
      setPosterUri(best.poster);
      globalPosterCache.set(titleKey, best.poster);
      return;
    }

    if (globalPosterCache.has(titleKey)) {
      const cached = globalPosterCache.get(titleKey);
      if (cached) setPosterUri(cached);
      return;
    }

    let isMounted = true;
    posterQueue.enqueue(async () => {
      if (!isMounted) return;
      try {
        const poster = await tmdbService.getMoviePoster(
          group.name || best?.title || '',
          group.year || undefined,
          type
        );
        if (poster) {
          globalPosterCache.set(titleKey, poster);
          if (isMounted) {
            setPosterUri(poster);
          }
        } else {
          globalPosterCache.set(titleKey, null);
        }
      } catch {}
    });

    return () => {
      isMounted = false;
    };
  }, [best?.poster, group.name, group.year, type, titleKey]);

  const handlePress = useCallback(() => {
    onPress(group);
  }, [onPress, group]);

  return (
    <Animated.View entering={FadeIn.duration(240)} style={cardAnimStyle}>
      <Pressable
        style={[styles.cardContainer, { width: cardWidth }]}
        onPressIn={() => {
          cardScale.value = withSpring(0.95, { damping: 15, stiffness: 300 });
        }}
        onPressOut={() => {
          cardScale.value = withSpring(1, { damping: 15, stiffness: 300 });
        }}
        onPress={handlePress}
      >
      <View style={[styles.posterWrap, { width: cardWidth, height: posterHeight }]}>
        {posterUri && !imgError ? (
          <Image
            source={{ uri: posterUri }}
            onError={() => setImgError(true)}
            style={styles.posterImage}
            resizeMode="cover"
            fadeDuration={150}
          />
        ) : (
          <View style={[styles.posterImage, styles.posterFallback]}>
            <SvgXml xml={DefaultPosterImgXml} width={cardWidth * 0.5} height={posterHeight * 0.4} />
          </View>
        )}
      </View>
      </Pressable>
    </Animated.View>
  );
});

// ─── Pagination Controls ───────────────────────────────────────────────────────

const PaginationControls = ({
  currentPage,
  totalPages,
  onPageChange,
  onOpenJumpModal,
}: {
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  onOpenJumpModal: () => void;
}) => {
  const { theme } = useTheme();
  const pages = useMemo(
    () => getPaginationItems(currentPage, totalPages),
    [currentPage, totalPages]
  );

  const handlePrev = async () => {
    if (currentPage > 1) {
      if (await isHapticsSupported()) {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      }
      onPageChange(currentPage - 1);
    }
  };

  const handleNext = async () => {
    if (currentPage < totalPages) {
      if (await isHapticsSupported()) {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      }
      onPageChange(currentPage + 1);
    }
  };

  const handlePageSelect = async (page: number) => {
    if (page !== currentPage) {
      if (await isHapticsSupported()) {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      }
      onPageChange(page);
    }
  };

  return (
    <View style={styles.paginationContainer}>
      {/* Top summary row: Page X of Y with quick jump button */}
      <View style={styles.paginationSummaryRow}>
        <Text style={styles.paginationSummaryText}>
          Page <Text style={[styles.paginationSummaryHighlight, { color: theme.primary }]}>{currentPage}</Text> of{' '}
          <Text style={[styles.paginationSummaryHighlight, { color: theme.primary }]}>{totalPages}</Text>
        </Text>
        {totalPages > 1 && (
          <TouchableOpacity
            style={styles.jumpButton}
            onPress={onOpenJumpModal}
            activeOpacity={0.7}
          >
            <Ionicons name="search-outline" size={13} color={theme.primary} style={{ marginRight: 4 }} />
            <Text style={styles.jumpButtonText}>Jump to Page</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Pagination button bar: Prev | scrollable page pills | Next */}
      <View style={styles.paginationControlsRow}>
        <TouchableOpacity
          style={[styles.navBtn, currentPage <= 1 && styles.navBtnDisabled]}
          onPress={handlePrev}
          disabled={currentPage <= 1}
          activeOpacity={0.75}
        >
          <Ionicons
            name="chevron-back"
            size={15}
            color={currentPage <= 1 ? '#555' : '#ffffff'}
          />
          <Text style={[styles.navBtnText, currentPage <= 1 && styles.navBtnTextDisabled]}>
            Prev
          </Text>
        </TouchableOpacity>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.paginationBar}
          style={styles.paginationScroll}
        >
          {pages.map((item: number | '...', index: number) => {
            if (item === '...') {
              return (
                <TouchableOpacity
                  key={`ellipsis-${index}`}
                  style={styles.ellipsisBtn}
                  onPress={onOpenJumpModal}
                  activeOpacity={0.7}
                >
                  <Text style={styles.ellipsisText}>…</Text>
                </TouchableOpacity>
              );
            }

            const isActive = item === currentPage;
            return (
              <TouchableOpacity
                key={`page-${item}`}
                style={[
                  styles.pageBtn,
                  isActive && {
                    backgroundColor: theme.primary,
                    borderColor: theme.primary,
                    shadowColor: theme.primary,
                    shadowOpacity: 0.35,
                    shadowRadius: 8,
                    shadowOffset: { width: 0, height: 2 },
                  },
                ]}
                onPress={() => handlePageSelect(item)}
                activeOpacity={0.75}
              >
                <Text style={[styles.pageBtnText, isActive && styles.pageBtnTextActive]}>
                  {item}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        <TouchableOpacity
          style={[
            styles.navBtn,
            currentPage < totalPages
              ? { backgroundColor: theme.primary, borderColor: theme.primary }
              : styles.navBtnDisabled,
          ]}
          onPress={handleNext}
          disabled={currentPage >= totalPages}
          activeOpacity={0.75}
        >
          <Text
            style={[
              styles.navBtnText,
              currentPage < totalPages ? { color: '#000000', fontWeight: '700' } : styles.navBtnTextDisabled,
            ]}
          >
            Next
          </Text>
          <Ionicons
            name="chevron-forward"
            size={15}
            color={currentPage >= totalPages ? '#555' : '#000000'}
          />
        </TouchableOpacity>
      </View>
    </View>
  );
};

// ─── Jump To Page Modal ────────────────────────────────────────────────────────

const JumpModal = ({
  visible,
  onClose,
  totalPages,
  onJump,
}: {
  visible: boolean;
  onClose: () => void;
  totalPages: number;
  onJump: (page: number) => void;
}) => {
  const { theme } = useTheme();
  const [pageInput, setPageInput] = useState('');

  const handleConfirm = () => {
    const p = parseInt(pageInput.trim(), 10);
    if (!isNaN(p) && p >= 1 && p <= totalPages) {
      onJump(p);
      setPageInput('');
      onClose();
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.modalOverlay} onPress={onClose}>
        <Pressable style={styles.modalContent} onPress={(e) => e.stopPropagation()}>
          <Text style={styles.modalTitle}>Jump to Page</Text>
          <Text style={styles.modalSubtitle}>
            Enter page number (1 – {totalPages})
          </Text>

          <TextInput
            style={styles.modalInput}
            value={pageInput}
            onChangeText={setPageInput}
            placeholder={`1 - ${totalPages}`}
            placeholderTextColor="#666"
            keyboardType="number-pad"
            autoFocus
            onSubmitEditing={handleConfirm}
          />

          <View style={styles.modalActions}>
            <TouchableOpacity style={styles.modalCancelBtn} onPress={onClose}>
              <Text style={styles.modalCancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.modalGoBtn, { backgroundColor: theme.primary }]}
              onPress={handleConfirm}
            >
              <Text style={styles.modalGoText}>Go</Text>
            </TouchableOpacity>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
};

// ─── Search Screen ────────────────────────────────────────────────────────────

const SearchScreen = () => {
  const { theme } = useTheme();
  const params = useLocalSearchParams<{ query?: string }>();
  const [query, setQuery]                         = useState(params.query || '');
  const ITEMS_PER_PAGE                            = 24;
  const [searchPage, setSearchPage]               = useState(1);
  const [recentPage, setRecentPage]               = useState(1);
  const [jumpModalVisible, setJumpModalVisible]   = useState(false);
  const [jumpTarget, setJumpTarget]               = useState<'search' | 'recent'>('search');
  const searchScrollRef                           = useRef<any>(null);
  const recentScrollRef                           = useRef<any>(null);
  const [showRecentlyAdded, setShowRecentlyAdded] = useState(false);
  const [recentlyAddedMovies, setRecentlyAddedMovies] = useState<GroupedItem[]>(() => {
    try {
      const raw = storageService.getItem('tamilmv:recently_added');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
        if (parsed?.data && Array.isArray(parsed.data)) return parsed.data;
      }
    } catch {}
    return [];
  });
  const [isLoadingRecent, setIsLoadingRecent]     = useState(false);
  const [isTamilMvWorking, setIsTamilMvWorking]   = useState(false);
  const [isRefreshingSearch, setIsRefreshingSearch] = useState(false);
  const [selectedCategory, setSelectedCategory]   = useState<MovieCategoryKey>('all');

  const [liveSearchResults, setLiveSearchResults] = useState<GroupedItem[]>([]);
  const [isSearchingLive, setIsSearchingLive]     = useState(false);
  const [isSearchFocused, setIsSearchFocused]     = useState(false);
  const [showSearchBar, setShowSearchBar]         = useState(false);
  const searchBarScale = useSharedValue(1);
  const pulseScale = useSharedValue(1);

  useEffect(() => {
    if (isSearchingLive) {
      pulseScale.value = withRepeat(
        withSequence(
          withTiming(1.12, { duration: 700 }),
          withTiming(0.96, { duration: 700 })
        ),
        -1,
        true
      );
    } else {
      pulseScale.value = withTiming(1, { duration: 200 });
    }
  }, [isSearchingLive, pulseScale]);

  const searchBarAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: searchBarScale.value }],
  }));

  const pulseAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulseScale.value }],
  }));

  // ── Addon State ──
  const [showAddons, setShowAddons]                 = useState(false);
  const [addonMovies, setAddonMovies]               = useState<GroupedItem[]>([]);
  const [isLoadingAddons, setIsLoadingAddons]       = useState(false);
  const [availableCatalogs, setAvailableCatalogs]   = useState<AddonCatalogOption[]>([]);
  const [selectedCatalogIdx, setSelectedCatalogIdx] = useState(0);
  const [addonPage, setAddonPage]                   = useState(1);

  // ── OTT Discover State ──
  const [activeOtt, setActiveOtt]                   = useState<OttPlatformConfig | null>(null);
  const [ottType, setOttType]                       = useState<'movie' | 'tv'>('tv');
  const [ottRegion, setOttRegion]                   = useState<'IN' | 'US'>('IN');
  const [ottItems, setOttItems]                     = useState<GroupedItem[]>([]);
  const [isLoadingOtt, setIsLoadingOtt]             = useState(false);
  const [ottPage, setOttPage]                       = useState(1);
  const [ottTotalPages, setOttTotalPages]           = useState(1);
  const [ottViewMode, setOttViewMode]               = useState<'categories' | 'grid'>('categories');
  const [ottSearchOpen, setOttSearchOpen]             = useState(false);
  const [ottSearchQuery, setOttSearchQuery]           = useState('');
  const [ottCategorySections, setOttCategorySections] = useState<{ def: OttCategoryDef; items: GroupedItem[] }[]>([]);
  const [selectedOttCategory, setSelectedOttCategory] = useState<OttCategoryDef | null>(null);
  const [isSearchOpen, setIsSearchOpen]             = useState(false);


  const searchTimerRef = useRef<NodeJS.Timeout | null>(null);

  const { width } = useWindowDimensions();
  const numColumns = width < 580 ? 3 : width < 1024 ? 5 : 7;
  const cardSpacing = 12;
  const totalHorizontalPadding = 32;
  const cardWidth = (width - totalHorizontalPadding - (numColumns - 1) * cardSpacing) / numColumns;
  const posterHeight = cardWidth * 1.5;

  const handleRecentlyAddedPress = useCallback(async () => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    setShowRecentlyAdded(true);
    setShowAddons(false);
    setActiveOtt(null);
    setSelectedCategory('all');
    if (recentlyAddedMovies.length === 0) {
      setIsLoadingRecent(true);
      try {
        const items = await fetchTamilMVRecentlyAdded(false);
        setRecentlyAddedMovies(items || []);
      } catch (e) {
        console.warn('[Search] Failed to fetch recently added:', e);
      } finally {
        setIsLoadingRecent(false);
      }
    }
  }, [recentlyAddedMovies.length]);

  const handleClearRecentlyAdded = useCallback(async () => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    setShowRecentlyAdded(false);
    setActiveOtt(null);
    setSelectedCategory('all');
  }, []);

  const loadAddonCatalog = useCallback(async (catalogIdx = 0, page = 1) => {
    setIsLoadingAddons(true);
    try {
      let catalogs = addonService.getAvailableCatalogs();
      if (catalogs.length === 0) {
        await addonService.installAddon('https://v3-cinemeta.strem.io/manifest.json', true);
        await addonService.installAddon('https://torrentio.strem.fun/manifest.json', true);
        catalogs = addonService.getAvailableCatalogs();
      }
      setAvailableCatalogs(catalogs);
      if (catalogs.length > 0) {
        const safeIdx = Math.min(catalogIdx, catalogs.length - 1);
        const targetCat = catalogs[safeIdx];
        const enabled = addonService.getEnabledAddons();
        const addon = enabled.find((a) => a.transportUrl === targetCat.transportUrl);
        if (addon) {
          const skip = (page - 1) * 50;
          const metas = await addonService.fetchCatalogMetas(
            addon,
            targetCat.type,
            targetCat.catalogId,
            skip
          );
          const grouped = metas.map((m) => addonService.metaToGroupedItem(m, targetCat.addonName));
          setAddonMovies(grouped);
        }
      } else {
        setAddonMovies([]);
      }
    } catch (e) {
      console.warn('[Search] Failed to load addon catalog:', e);
    } finally {
      setIsLoadingAddons(false);
    }
  }, []);

  const handleAddonsPress = useCallback(async () => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    setShowAddons(true);
    setShowRecentlyAdded(false);
    setActiveOtt(null);
    setSelectedCategory('all');
    setAddonPage(1);
    loadAddonCatalog(selectedCatalogIdx, 1);
  }, [loadAddonCatalog, selectedCatalogIdx]);

  const handleClearAddons = useCallback(async () => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    setShowAddons(false);
    setActiveOtt(null);
  }, []);

  const handleCatalogSelect = useCallback(
    (idx: number) => {
      setSelectedCatalogIdx(idx);
      setAddonPage(1);
      loadAddonCatalog(idx, 1);
    },
    [loadAddonCatalog]
  );

  const handleAddonPageChange = useCallback(
    (newPage: number) => {
      setAddonPage(newPage);
      loadAddonCatalog(selectedCatalogIdx, newPage);
    },
    [loadAddonCatalog, selectedCatalogIdx]
  );

  const mapTmdbToGroupedItems = useCallback(
    (items: { id: number; title: string; posterUrl: string | null; year: string }[], platformKey: string, type: 'movie' | 'tv'): GroupedItem[] =>
      items.map((item) => {
        const itemType = type === 'tv' ? 'series' : 'movie';
        const syntheticId = `tmdb-${platformKey}-${type}-${item.id}`;
        const torrentItem: TorrentItem = {
          guid: syntheticId,
          groupid: syntheticId,
          title: item.title,
          magnetUrl: '',
          infoHash: '',
          poster: item.posterUrl,
          language: 'English',
          name: item.title,
          year: item.year,
          publishDate: item.year ? `${item.year}-01-01` : '',
        };
        return {
          guid: syntheticId,
          groupid: syntheticId,
          name: item.title,
          year: item.year,
          type: itemType,
          items: [torrentItem],
        } as GroupedItem;
      }),
    []
  );

  const loadOttCategories = useCallback(
    async (platform: OttPlatformConfig, region: 'IN' | 'US' = ottRegion) => {
      setIsLoadingOtt(true);
      try {
        const results = await Promise.all(
          OTT_CATEGORY_SECTIONS.map(async (def) => {
            const targetRegion = def.regionOverride || region;
            const { items } = await tmdbService.discoverProviderCatalog(
              platform.providerId,
              def.mediaType,
              1,
              targetRegion,
              def.extraParams
            );
            return {
              def,
              items: mapTmdbToGroupedItems(items, platform.key, def.mediaType),
            };
          })
        );
        setOttCategorySections(results.filter((sec) => sec.items.length > 0));
      } catch (e) {
        console.warn('[Search] Failed to load OTT categories:', e);
        setOttCategorySections([]);
      } finally {
        setIsLoadingOtt(false);
      }
    },
    [ottRegion, mapTmdbToGroupedItems]
  );

  const loadOttCatalog = useCallback(
    async (
      platform: OttPlatformConfig,
      type: 'movie' | 'tv' = ottType,
      page = 1,
      region: 'IN' | 'US' = ottRegion,
      categoryDef: OttCategoryDef | null = selectedOttCategory
    ) => {
      setIsLoadingOtt(true);
      try {
        const targetRegion = categoryDef?.regionOverride || region;
        const { items, totalPages } = await tmdbService.discoverProviderCatalog(
          platform.providerId,
          type,
          page,
          targetRegion,
          categoryDef?.extraParams
        );
        setOttItems(mapTmdbToGroupedItems(items, platform.key, type));
        setOttTotalPages(Math.max(1, totalPages));
      } catch (e) {
        console.warn('[Search] Failed to load OTT catalog:', e);
        setOttItems([]);
      } finally {
        setIsLoadingOtt(false);
      }
    },
    [ottType, ottRegion, selectedOttCategory, mapTmdbToGroupedItems]
  );

  const handleOttPress = useCallback(
    async (platform: OttPlatformConfig) => {
      if (await isHapticsSupported()) {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      }
      const targetRegion = platform.defaultRegion ?? ottRegion;
      setOttRegion(targetRegion);
      setActiveOtt(platform);
      setShowAddons(false);
      setShowRecentlyAdded(false);
      setSelectedCategory('all');
      setOttViewMode('categories');
      setSelectedOttCategory(null);
      setOttPage(1);
      setOttItems([]);
      setOttCategorySections([]);
      loadOttCategories(platform, targetRegion);
    },
    [loadOttCategories, ottRegion]
  );

  const handleClearOtt = useCallback(async () => {
    setOttSearchOpen(false);
    setOttSearchQuery('');
    if (await isHapticsSupported()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    setActiveOtt(null);
    setSelectedOttCategory(null);
  }, []);

  const handleOttCategorySeeAll = useCallback(
    async (def: OttCategoryDef) => {
      if (!activeOtt) return;
      if (await isHapticsSupported()) {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      }
      setSelectedOttCategory(def);
      setOttType(def.mediaType);
      setOttViewMode('grid');
      setOttPage(1);
      loadOttCatalog(activeOtt, def.mediaType, 1, ottRegion, def);
    },
    [activeOtt, ottRegion, loadOttCatalog]
  );

  const handleOttAllCategoriesMode = useCallback(async () => {
    if (!activeOtt) return;
    if (await isHapticsSupported()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    setOttViewMode('categories');
    setSelectedOttCategory(null);
    if (ottCategorySections.length === 0) {
      loadOttCategories(activeOtt, ottRegion);
    }
  }, [activeOtt, ottCategorySections.length, ottRegion, loadOttCategories]);

  const handleOttTypeChange = useCallback(
    async (newType: 'movie' | 'tv') => {
      if (!activeOtt) return;
      if (await isHapticsSupported()) {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      }
      setSelectedOttCategory(null);
      setOttViewMode('grid');
      setOttType(newType);
      setOttPage(1);
      loadOttCatalog(activeOtt, newType, 1, ottRegion, null);
    },
    [activeOtt, ottRegion, loadOttCatalog]
  );

  const handleOttRegionChange = useCallback(
    async (newRegion: 'IN' | 'US') => {
      if (!activeOtt || newRegion === ottRegion) return;
      if (await isHapticsSupported()) {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      }
      setOttRegion(newRegion);
      setOttPage(1);
      if (ottViewMode === 'categories') {
        loadOttCategories(activeOtt, newRegion);
      } else {
        loadOttCatalog(activeOtt, ottType, 1, newRegion, selectedOttCategory);
      }
    },
    [activeOtt, ottRegion, ottViewMode, ottType, selectedOttCategory, loadOttCategories, loadOttCatalog]
  );

  const handleOttPageChange = useCallback(
    (newPage: number) => {
      if (!activeOtt) return;
      setOttPage(newPage);
      loadOttCatalog(activeOtt, ottType, newPage, ottRegion, selectedOttCategory);
    },
    [activeOtt, loadOttCatalog, ottType, ottRegion, selectedOttCategory]
  );

  const handleToggleSearch = useCallback(async () => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    if (isSearchOpen) {
      setIsSearchOpen(false);
      setQuery('');
    } else {
      setIsSearchOpen(true);

    }
  }, [isSearchOpen]);

  const handleRefreshRecent = useCallback(async () => {
    setIsLoadingRecent(true);
    try {
      const items = await fetchTamilMVRecentlyAdded(true);
      setRecentlyAddedMovies(items || []);
    } catch (e) {
      console.warn('[Search] Failed to refresh recently added:', e);
    } finally {
      setIsLoadingRecent(false);
    }
  }, []);

  const handleCategorySelect = useCallback(async (key: MovieCategoryKey) => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    setSelectedCategory(key);
    setSearchPage(1);
    setRecentPage(1);
  }, []);

  // Check if TamilMV site is reachable; only show Web View & Recently Added if working
  const checkTamilMvAvailability = useCallback(async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    try {
      const baseUrl = await getTamilMVBaseUrlAsync();
      const res = await fetch(baseUrl, {
        method: 'GET',
        signal: controller.signal,
        headers: { Accept: 'text/html' },
      });
      setIsTamilMvWorking(Boolean(res.ok));
    } catch {
      setIsTamilMvWorking(false);
    } finally {
      clearTimeout(timer);
    }
  }, []);

  useEffect(() => {
    checkTamilMvAvailability();
  }, [checkTamilMvAvailability]);

  const handlePullToRefresh = useCallback(async () => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    setIsRefreshingSearch(true);
    try {
      await checkTamilMvAvailability();
    } finally {
      setIsRefreshingSearch(false);
    }
  }, [checkTamilMvAvailability]);

  // Ensure Stremio addons (Cinemeta / Torrentio) are initialized on mount for search
  useEffect(() => {
    const installed = addonService.getInstalledAddons();
    const hasCinemeta = installed.some((a) => a.transportUrl.includes('cinemeta'));
    const hasTorrentio = installed.some((a) => a.transportUrl.includes('torrentio'));
    Promise.all([
      !hasCinemeta ? addonService.installAddon('https://v3-cinemeta.strem.io/manifest.json', true).catch(() => {}) : Promise.resolve(),
      !hasTorrentio ? addonService.installAddon('https://torrentio.strem.fun/manifest.json', true).catch(() => {}) : Promise.resolve(),
    ]).catch(() => {});
  }, []);

  // If a query parameter was passed on mount, handle it
  useEffect(() => {
    if (params.query && params.query !== query) {
      setQuery(params.query);
    }
  }, [params.query]);

  // Live search across Stremio addons & TamilMV (non-blocking so addon results appear immediately)
  useEffect(() => {
    const q = query.trim();
    if (!q || q.length < 2) {
      setLiveSearchResults([]);
      setIsSearchingLive(false);
      return;
    }

    if (searchTimerRef.current) {
      clearTimeout(searchTimerRef.current);
    }

    let cancelled = false;
    searchTimerRef.current = setTimeout(async () => {
      if (cancelled) return;
      setIsSearchingLive(true);

      let latestAddon: GroupedItem[] = [];
      let latestTamil: GroupedItem[] = [];

      const addonPromise = addonService
        .searchAllCatalogs(q)
        .then((items) => {
          if (cancelled) return;
          latestAddon = items || [];
          setLiveSearchResults([...latestTamil, ...latestAddon]);
        })
        .catch(() => {});

      const tamilPromise = searchTamilMV(q, 'all')
        .then((items) => {
          if (cancelled) return;
          latestTamil = items || [];
          setLiveSearchResults([...latestTamil, ...latestAddon]);
        })
        .catch(() => {});

      await Promise.allSettled([addonPromise, tamilPromise]);
      if (!cancelled) {
        setIsSearchingLive(false);
      }
    }, 450);

    return () => {
      cancelled = true;
      if (searchTimerRef.current) {
        clearTimeout(searchTimerRef.current);
      }
    };
  }, [query]);

  const handleClearQuery = useCallback(async () => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    setQuery('');
    setLiveSearchResults([]);
    setSelectedCategory('all');
  }, []);

  const handleOpenWebView = useCallback(async () => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    router.push('/browser' as any);
  }, []);

  const handleCardPress = useCallback(async (group: GroupedItem) => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    const best = group.items.find((i) => i.poster) ?? group.items[0];
    const type = (group as any).type || 'movie';

    router.push({
      pathname: '/torrent/details',
      params: {
        guid: best.guid,
        groupid: best.groupid,
        title: cleanMovieTitle(group.name ?? best.title),
        magnetUrl: best.magnetUrl,
        infoHash: best.infoHash,
        poster: best.poster ?? '',
        year: group.year || (best.publishDate ? new Date(best.publishDate).getFullYear().toString() : ''),
        type,
        publishDate: best.publishDate,
        allItems: JSON.stringify(group.items),
        topicUrl: best.groupid,
        imdbId: (group as any).imdbId || (best.guid?.startsWith('tt') ? best.guid : undefined),
      },
    });
  }, []);

  // Filter movies by query: combine local recently added and live search results (deduplicated)
  const filteredMovies = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];

    const normQ = q.replace(/[._-]+/g, ' ').trim();
    const qWords = normQ.split(/\s+/).filter(Boolean);

    const matchesQuery = (g: GroupedItem) => {
      // Exclude audio / song releases that may have slipped into cache or live results
      const allTitles = (g.name || '') + ' ' + g.items.map((i) => i.title || '').join(' ');
      if (
        /\b(video\s*songs?|mp3\s*songs?|soundtracks?|alac|flac\s*musical|audio\s*track)\b/i.test(allTitles) ||
        /\b(original motion picture soundtrack|anirudh ravichander musical|ar rahman musical)\b/i.test(allTitles)
      ) {
        return false;
      }

      const normName = (g.name || '').toLowerCase().replace(/[._-]+/g, ' ');
      const rawName = (g.name || '').toLowerCase();

      // Check full phrase match
      if (normName.includes(normQ) || rawName.includes(q)) return true;

      // Check all words match in name
      if (qWords.length > 1 && qWords.every((w) => normName.includes(w))) return true;

      // Check year match if user typed a year
      if (g.year && qWords.includes(g.year.toString())) return true;

      // Check items title match
      return g.items.some((i) => {
        const normTitle = (i.title || '').toLowerCase().replace(/[._-]+/g, ' ');
        if (normTitle.includes(normQ) || (i.title || '').toLowerCase().includes(q)) return true;
        if (qWords.length > 1 && qWords.every((w) => normTitle.includes(w))) return true;
        return false;
      });
    };

    const movieMap = new Map<string, GroupedItem>();

    // 1. Populate from recentlyAddedMovies first (instant match for movies in recently added!)
    for (const g of recentlyAddedMovies) {
      if (matchesQuery(g)) {
        const key = `${(g.name || '').toLowerCase().trim()}|||${g.year || ''}`;
        movieMap.set(key, g);
      }
    }

    // 2. Merge matching movies from liveSearchResults
    for (const g of liveSearchResults) {
      if (matchesQuery(g)) {
        const key = `${(g.name || '').toLowerCase().trim()}|||${g.year || ''}`;
        const existing = movieMap.get(key);
        if (!existing) {
          movieMap.set(key, g);
        } else {
          const existingGuids = new Set(existing.items.map((it) => it.guid || it.groupid));
          const newItems = g.items.filter((it) => !existingGuids.has(it.guid || it.groupid));
          if (newItems.length > 0) {
            existing.items = [...existing.items, ...newItems];
          }
          if (!existing.items[0]?.poster && g.items.find((it) => it.poster)) {
            const p = g.items.find((it) => it.poster)?.poster;
            if (p && existing.items[0]) existing.items[0].poster = p;
          }
        }
      }
    }

    return Array.from(movieMap.values());
  }, [query, recentlyAddedMovies, liveSearchResults]);

  // Category statistics & grouped sections for Recently Added (single-pass O(N))
  const { recentCategoryCounts, recentGroupedByCategory } = useMemo(() => {
    const counts: Record<MovieCategoryKey, number> = {
      all: recentlyAddedMovies.length,
      kollywood: 0,
      hollywood: 0,
      series: 0,
      tollywood: 0,
      bollywood: 0,
      mollywood: 0,
    };
    const map = new Map<MovieCategoryKey, GroupedItem[]>();

    for (const g of recentlyAddedMovies) {
      const cat = getGroupCategory(g);
      counts[cat] = (counts[cat] || 0) + 1;
      let list = map.get(cat);
      if (!list) {
        list = [];
        map.set(cat, list);
      }
      list.push(g);
    }

    const sections: { key: MovieCategoryKey; label: string; items: GroupedItem[] }[] = [];
    for (const cfg of CATEGORY_CONFIG) {
      if (cfg.key === 'all') continue;
      const items = map.get(cfg.key);
      if (items && items.length > 0) {
        sections.push({
          key: cfg.key,
          label: cfg.label,
          items,
        });
      }
    }

    return { recentCategoryCounts: counts, recentGroupedByCategory: sections };
  }, [recentlyAddedMovies]);

  const displayedRecentMovies = useMemo(() => {
    if (selectedCategory === 'all') return recentlyAddedMovies;
    return recentlyAddedMovies.filter((g) => getGroupCategory(g) === selectedCategory);
  }, [recentlyAddedMovies, selectedCategory]);

  const recentCategoryFilterOptions = useMemo(() => {
    return CATEGORY_CONFIG.filter((cfg) => {
      if (cfg.key === 'all') return true;
      return (recentCategoryCounts[cfg.key] || 0) > 0;
    }).map((cfg) => ({
      ...cfg,
      count: recentCategoryCounts[cfg.key] || 0,
    }));
  }, [recentCategoryCounts]);

  // Category statistics & grouped sections for Search Results (single-pass O(N))
  const { searchCategoryCounts, searchGroupedByCategory } = useMemo(() => {
    const counts: Record<MovieCategoryKey, number> = {
      all: filteredMovies.length,
      kollywood: 0,
      hollywood: 0,
      series: 0,
      tollywood: 0,
      bollywood: 0,
      mollywood: 0,
    };
    const map = new Map<MovieCategoryKey, GroupedItem[]>();

    for (const g of filteredMovies) {
      const cat = getGroupCategory(g);
      counts[cat] = (counts[cat] || 0) + 1;
      let list = map.get(cat);
      if (!list) {
        list = [];
        map.set(cat, list);
      }
      list.push(g);
    }

    const sections: { key: MovieCategoryKey; label: string; items: GroupedItem[] }[] = [];
    for (const cfg of CATEGORY_CONFIG) {
      if (cfg.key === 'all') continue;
      const items = map.get(cfg.key);
      if (items && items.length > 0) {
        sections.push({
          key: cfg.key,
          label: cfg.label,
          items,
        });
      }
    }

    return { searchCategoryCounts: counts, searchGroupedByCategory: sections };
  }, [filteredMovies]);

  const displayedSearchMovies = useMemo(() => {
    if (selectedCategory === 'all') return filteredMovies;
    return filteredMovies.filter((g) => getGroupCategory(g) === selectedCategory);
  }, [filteredMovies, selectedCategory]);

  const searchTotalPages = Math.ceil(displayedSearchMovies.length / ITEMS_PER_PAGE);
  const paginatedSearchMovies = useMemo(() => {
    if (searchTotalPages <= 1) return displayedSearchMovies;
    const start = (searchPage - 1) * ITEMS_PER_PAGE;
    return displayedSearchMovies.slice(start, start + ITEMS_PER_PAGE);
  }, [displayedSearchMovies, searchPage, searchTotalPages]);

  const recentTotalPages = Math.ceil(displayedRecentMovies.length / ITEMS_PER_PAGE);
  const paginatedRecentMovies = useMemo(() => {
    if (recentTotalPages <= 1) return displayedRecentMovies;
    const start = (recentPage - 1) * ITEMS_PER_PAGE;
    return displayedRecentMovies.slice(start, start + ITEMS_PER_PAGE);
  }, [displayedRecentMovies, recentPage, recentTotalPages]);

  const searchCategoryFilterOptions = useMemo(() => {
    return CATEGORY_CONFIG.filter((cfg) => {
      if (cfg.key === 'all') return true;
      return (searchCategoryCounts[cfg.key] || 0) > 0;
    }).map((cfg) => ({
      ...cfg,
      count: searchCategoryCounts[cfg.key] || 0,
    }));
  }, [searchCategoryCounts]);

  const renderCategoryFilterChips = (
    options: { key: MovieCategoryKey; label: string; icon: keyof typeof Ionicons.glyphMap; count: number }[]
  ) => {
    if (options.length <= 1) return null;
    return (
      <View style={styles.filtersContainer}>
        <FlatList
          data={options}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
          keyExtractor={(item) => item.key}
          renderItem={({ item }) => {
            const isSelected = selectedCategory === item.key;
            return (
              <TouchableOpacity
                style={[
                  styles.filterButton,
                  { borderColor: theme.cardBorder || 'rgba(255, 255, 255, 0.08)' },
                  isSelected && { backgroundColor: theme.primary, borderColor: theme.primary },
                ]}
                onPress={() => handleCategorySelect(item.key)}
                activeOpacity={0.7}
              >
                <Ionicons
                  name={item.icon as any}
                  size={18}
                  color={isSelected ? '#ffffff' : '#9E9EA8'}
                  style={styles.filterIcon}
                />
                <Text
                  style={[
                    styles.filterButtonText,
                    isSelected && { color: '#ffffff', fontWeight: '700' },
                  ]}
                >
                  {item.label}
                </Text>
              </TouchableOpacity>
            );
          }}
        />
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar />
      <BlurGradientBackground />

      {/* Header (hidden when browsing an OTT platform so movies fill the screen) */}
      {(!activeOtt || query.trim().length > 0) && (
        <Animated.View entering={FadeInDown.duration(360)} style={styles.headerContainer}>
          <View style={styles.headerRow}>
            <View style={styles.headerTitleCol}>
              <Text style={styles.headerTitle} numberOfLines={1}>Search</Text>
            </View>
            <View style={styles.headerActionsRow}>
              {isTamilMvWorking && (
                <>
                  <TouchableOpacity
                    style={[
                      styles.headerAddonPill,
                      {
                        backgroundColor: 'rgba(255, 255, 255, 0.07)',
                        borderColor: theme.cardBorder || 'rgba(255, 255, 255, 0.14)',
                      },
                    ]}
                    onPress={handleOpenWebView}
                    activeOpacity={0.75}
                    accessibilityLabel="Web View"
                  >
                    <Ionicons name="globe-outline" size={14} color={theme.primaryLight || theme.primary} />
                    <Text style={styles.headerAddonPillText}>Web View</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.headerAddonPill,
                      {
                        backgroundColor: showRecentlyAdded ? theme.primary : 'rgba(255, 255, 255, 0.07)',
                        borderColor: showRecentlyAdded ? theme.primary : (theme.cardBorder || 'rgba(255, 255, 255, 0.14)'),
                      },
                    ]}
                    onPress={handleRecentlyAddedPress}
                    activeOpacity={0.75}
                    disabled={isLoadingRecent}
                    accessibilityLabel="Recently Added"
                  >
                    {isLoadingRecent ? (
                      <ActivityIndicator size="small" color="#ffffff" />
                    ) : (
                      <Ionicons
                        name="time-outline"
                        size={14}
                        color={showRecentlyAdded ? '#000000' : (theme.primaryLight || theme.primary)}
                      />
                    )}
                    <Text style={[styles.headerAddonPillText, showRecentlyAdded && { color: '#000000' }]}>
                      Recent
                    </Text>
                  </TouchableOpacity>
                </>
              )}

              <TouchableOpacity
                style={[
                  styles.headerSearchIconBtn,
                  {
                    backgroundColor: (showSearchBar || query.trim().length > 0)
                      ? theme.primary
                      : 'rgba(255, 255, 255, 0.07)',
                    borderColor: (showSearchBar || query.trim().length > 0)
                      ? theme.primary
                      : (theme.cardBorder || 'rgba(255, 255, 255, 0.14)'),
                  },
                ]}
                onPress={async () => {
                  if (await isHapticsSupported()) {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  }
                  if (showSearchBar && query.trim().length === 0) {
                    setShowSearchBar(false);
                  } else {
                    setShowSearchBar(true);
                  }
                }}
                activeOpacity={0.75}
                accessibilityLabel={showSearchBar ? 'Hide search box' : 'Show search box'}
              >
                <Ionicons
                  name={showSearchBar && query.trim().length === 0 ? 'close' : 'search-outline'}
                  size={17}
                  color={(showSearchBar || query.trim().length > 0) ? '#000000' : (theme.primaryLight || theme.primary)}
                />
              </TouchableOpacity>
            </View>
          </View>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            Instant movies, series & streaming catalogs
          </Text>
        </Animated.View>
      )}

      {/* Search Bar (shown when top search icon is tapped or a query is active) */}
      {((!activeOtt && showSearchBar) || query.trim().length > 0) && (
        <Animated.View entering={FadeInDown.delay(40).duration(260)} style={[styles.searchSection, searchBarAnimStyle]}>
          <View
            style={[
              styles.searchInputContainer,
              {
                borderColor:
                  isSearchFocused || query.trim().length > 0
                    ? theme.primary
                    : (theme.cardBorder || 'rgba(255, 255, 255, 0.12)'),
                shadowColor: isSearchFocused ? theme.primary : '#000',
                shadowOpacity: isSearchFocused ? 0.28 : 0.15,
              },
            ]}
          >
            <View style={styles.searchIconContainer}>
              <Ionicons
                name="search-outline"
                size={19}
                color={isSearchFocused || query.trim().length > 0 ? theme.primaryLight || theme.primary : '#8E8E93'}
              />
            </View>
            <TextInput
              autoFocus={showSearchBar && query.trim().length === 0}
              style={styles.searchInput}
              placeholder="Search movies, series, addons?"
              placeholderTextColor="#6E6E73"
              value={query}
              onChangeText={setQuery}
              onFocus={() => {
                setIsSearchFocused(true);
                searchBarScale.value = withSpring(1.015, { damping: 16, stiffness: 260 });
              }}
              onBlur={() => {
                setIsSearchFocused(false);
                searchBarScale.value = withSpring(1, { damping: 16, stiffness: 260 });
              }}
              returnKeyType="search"
              submitBehavior="blurAndSubmit"
              autoCorrect={false}
              autoCapitalize="none"
            />
            {isSearchingLive && (
              <ActivityIndicator size="small" color={theme.primary} style={{ marginRight: 8 }} />
            )}
            {query.length > 0 && (
              <Pressable onPress={handleClearQuery} style={styles.clearButton} hitSlop={8}>
                <Ionicons name="close-circle" size={20} color="#8E8E93" />
              </Pressable>
            )}
          </View>
        </Animated.View>
      )}

      {/* Main Content Area */}
      {query.trim().length > 0 ? (
        /* 1. Active Search Results View */
        <ScrollView
          showsVerticalScrollIndicator={false}
          style={styles.contentContainer}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          {isSearchingLive && filteredMovies.length === 0 ? (
            <View style={styles.searchingLoadingContainer}>
              <Animated.View style={[styles.loadingPulseCircle, pulseAnimStyle, { backgroundColor: theme.iconBg, borderColor: theme.indicator || theme.cardBorder }]}>
                <ActivityIndicator size="large" color={theme.primary} />
              </Animated.View>
              <Text style={styles.catalogLoadingTitle}>Searching for "{query}"</Text>
              <Text style={styles.catalogLoadingText}>Finding best movie matches across all categories…</Text>
            </View>
          ) : filteredMovies.length > 0 ? (
            <View style={styles.resultsGridSection}>
              <View style={styles.resultsHeaderRow}>
                <Text style={styles.resultsCountText}>
                  {selectedCategory === 'all'
                    ? `${filteredMovies.length} ${filteredMovies.length === 1 ? 'Movie' : 'Movies'} found`
                    : `${searchCategoryFilterOptions.find((o) => o.key === selectedCategory)?.label || 'Filtered'} (${displayedSearchMovies.length} ${displayedSearchMovies.length === 1 ? 'Match' : 'Matches'})`}
                </Text>
                <TouchableOpacity
                  style={styles.clearIconButton}
                  onPress={handleClearQuery}
                  activeOpacity={0.7}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons name="close" size={14} color="#ffffff" />
                    <Text style={styles.clearIconText}>Close</Text>
                </TouchableOpacity>
              </View>

              {/* Category Filter Chips Bar matching index.tsx */}
              {renderCategoryFilterChips(searchCategoryFilterOptions)}

              {selectedCategory === 'all' ? (
                /* Grouped by Category Sections (like index.tsx) */
                searchGroupedByCategory.map((sec) => (
                  <View key={`search-sec-${sec.key}`} style={styles.categorySection}>
                    <View style={styles.categorySectionHeader}>
                      <Text style={styles.categorySectionTitle}>
                        {sec.label}
                      </Text>
                      <TouchableOpacity
                        style={styles.seeAllButton}
                        onPress={() => handleCategorySelect(sec.key)}
                        activeOpacity={0.7}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Text style={styles.seeAllText}>See all ({sec.items.length})</Text>
                        <Ionicons name="chevron-forward" size={15} color="#8E8E93" style={styles.chevronIcon} />
                      </TouchableOpacity>
                    </View>

                    <View style={styles.gridWrap}>
                      {sec.items.map((group) => (
                        <SearchMovieCard
                          key={`movie-${sec.key}-${group.name}-${group.year || ''}`}
                          group={group}
                          cardWidth={cardWidth}
                          posterHeight={posterHeight}
                          onPress={handleCardPress}
                        />
                      ))}
                    </View>
                  </View>
                ))
              ) : (
                /* Single Filtered Category Grid */
                displayedSearchMovies.length > 0 ? (
                  <View>
                    <View style={styles.gridWrap}>
                      {paginatedSearchMovies.map((group) => (
                        <SearchMovieCard
                          key={`movie-${group.name}-${group.year || ''}`}
                          group={group}
                          cardWidth={cardWidth}
                          posterHeight={posterHeight}
                          onPress={handleCardPress}
                        />
                      ))}
                    </View>
                    {searchTotalPages > 1 && (
                      <PaginationControls
                        currentPage={searchPage}
                        totalPages={searchTotalPages}
                        onPageChange={(p) => {
                          setSearchPage(p);
                          searchScrollRef.current?.scrollTo({ y: 0, animated: true });
                        }}
                        onOpenJumpModal={() => {
                          setJumpTarget('search');
                          setJumpModalVisible(true);
                        }}
                      />
                    )}
                  </View>
                ) : (
                  <View style={styles.emptyCategoryWrap}>
                    <Ionicons name="film-outline" size={36} color="#6E6E73" />
                    <Text style={styles.emptyCategoryText}>
                      No {searchCategoryFilterOptions.find((o) => o.key === selectedCategory)?.label || selectedCategory} matches found.
                    </Text>
                    <TouchableOpacity
                      style={[styles.retryButton, { marginTop: 12 }]}
                      onPress={() => setSelectedCategory('all')}
                    >
                      <Text style={styles.retryButtonText}>Show All Matches</Text>
                    </TouchableOpacity>
                  </View>
                )
              )}
            </View>
          ) : null}

          {/* No Search Matches Found */}
          {!isSearchingLive && filteredMovies.length === 0 && (
            <View style={styles.emptyStateContainer}>
              <View style={[styles.emptyStateIconContainer, { backgroundColor: theme.iconBg }]}>
                <Ionicons name="search-outline" color={theme.primary} size={48} />
              </View>
              <Text style={styles.emptyStateTitle}>No movies found</Text>
              <Text style={styles.emptyStateSubtitle}>
                No movies match "{query}". Try another title, clear the search, or use Web view.
              </Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <TouchableOpacity style={styles.retryButton} onPress={handleClearQuery}>
                  <Text style={styles.retryButtonText}>Clear Search</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.retryButton, { backgroundColor: theme.primary, borderColor: theme.primary }]}
                  onPress={handleOpenWebView}
                >
                  <Text style={styles.retryButtonText}>Open Web view</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          <BottomSpacing space={60} />
        </ScrollView>
      ) : showRecentlyAdded ? (
        /* 2. Recently Added Raw View (All recently added movies loaded raw) */
        <ScrollView
          showsVerticalScrollIndicator={false}
          style={styles.contentContainer}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={isLoadingRecent}
              onRefresh={handleRefreshRecent}
              tintColor={theme.primary}
              colors={[theme.primary]}
            />
          }
        >
          {isLoadingRecent && recentlyAddedMovies.length === 0 ? (
            <View style={styles.catalogLoadingContainer}>
              <View style={[styles.loadingPulseCircle, { backgroundColor: theme.iconBg, borderColor: theme.indicator || theme.cardBorder }]}>
                <ActivityIndicator color={theme.primary} size="large" />
              </View>
              <Text style={styles.catalogLoadingTitle}>Loading Recently Added</Text>
              <Text style={styles.catalogLoadingText}>
                Fetching latest releases across Kollywood, Hollywood & Web Series…
              </Text>

              {/* Skeleton Cards Preview Grid */}
              <View style={styles.loadingSkeletonGrid}>
                {Array.from({ length: numColumns * 2 }).map((_, k) => (
                  <View
                    key={`skeleton-${k}`}
                    style={[
                      styles.skeletonCard,
                      { width: cardWidth, height: posterHeight },
                    ]}
                  >
                    <View style={styles.skeletonInner} />
                  </View>
                ))}
              </View>
            </View>
          ) : recentlyAddedMovies.length > 0 ? (
            <View style={styles.resultsGridSection}>
              <View style={styles.resultsHeaderRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Ionicons name="time-outline" size={16} color={theme.primary} style={{ marginRight: 6 }} />
                  <Text style={styles.resultsCountText}>
                    {selectedCategory === 'all'
                      ? `Recently Added (${recentlyAddedMovies.length} ${recentlyAddedMovies.length === 1 ? 'Movie' : 'Movies'})`
                      : `${recentCategoryFilterOptions.find((o) => o.key === selectedCategory)?.label || 'Filtered'} (${displayedRecentMovies.length} ${displayedRecentMovies.length === 1 ? 'Title' : 'Titles'})`}
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.clearIconButton}
                  onPress={handleClearRecentlyAdded}
                  activeOpacity={0.7}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons name="close" size={14} color="#ffffff" />
                    <Text style={styles.clearIconText}>Close</Text>
                </TouchableOpacity>
              </View>

              {/* Category Filter Chips Bar matching index.tsx */}
              {renderCategoryFilterChips(recentCategoryFilterOptions)}

              {selectedCategory === 'all' ? (
                /* Grouped by Category Sections (like index.tsx) */
                recentGroupedByCategory.map((sec) => (
                  <View key={`recent-sec-${sec.key}`} style={styles.categorySection}>
                    <View style={styles.categorySectionHeader}>
                      <Text style={styles.categorySectionTitle}>
                        {sec.label}
                      </Text>
                      <TouchableOpacity
                        style={styles.seeAllButton}
                        onPress={() => handleCategorySelect(sec.key)}
                        activeOpacity={0.7}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Text style={styles.seeAllText}>See all ({sec.items.length})</Text>
                        <Ionicons name="chevron-forward" size={15} color="#8E8E93" style={styles.chevronIcon} />
                      </TouchableOpacity>
                    </View>

                    <View style={styles.gridWrap}>
                      {sec.items.map((group, index) => (
                        <SearchMovieCard
                          key={`recent-${sec.key}-${group.name}-${group.year || ''}-${index}`}
                          group={group}
                          cardWidth={cardWidth}
                          posterHeight={posterHeight}
                          onPress={handleCardPress}
                        />
                      ))}
                    </View>
                  </View>
                ))
              ) : (
                /* Single Filtered Category Grid */
                displayedRecentMovies.length > 0 ? (
                  <View>
                    <View style={styles.gridWrap}>
                      {paginatedRecentMovies.map((group, index) => (
                        <SearchMovieCard
                          key={`recent-${group.name}-${group.year || ''}-${index}`}
                          group={group}
                          cardWidth={cardWidth}
                          posterHeight={posterHeight}
                          onPress={handleCardPress}
                        />
                      ))}
                    </View>
                    {recentTotalPages > 1 && (
                      <PaginationControls
                        currentPage={recentPage}
                        totalPages={recentTotalPages}
                        onPageChange={(p) => {
                          setRecentPage(p);
                          recentScrollRef.current?.scrollTo({ y: 0, animated: true });
                        }}
                        onOpenJumpModal={() => {
                          setJumpTarget('recent');
                          setJumpModalVisible(true);
                        }}
                      />
                    )}
                  </View>
                ) : (
                  <View style={styles.emptyCategoryWrap}>
                    <Ionicons name="film-outline" size={36} color="#6E6E73" />
                    <Text style={styles.emptyCategoryText}>
                      No {recentCategoryFilterOptions.find((o) => o.key === selectedCategory)?.label || selectedCategory} releases found in this batch.
                    </Text>
                    <TouchableOpacity
                      style={[styles.retryButton, { marginTop: 12 }]}
                      onPress={() => setSelectedCategory('all')}
                    >
                      <Text style={styles.retryButtonText}>Show All Releases</Text>
                    </TouchableOpacity>
                  </View>
                )
              )}
            </View>
          ) : (
            <View style={styles.emptyStateContainer}>
              <View style={styles.emptyStateIconContainer}>
                <Ionicons name="time-outline" color={theme.primary} size={48} />
              </View>
              <Text style={styles.emptyStateTitle}>No movies found</Text>
              <Text style={styles.emptyStateSubtitle}>
                Failed to load recently added movies. Please check your connection or retry.
              </Text>
              <TouchableOpacity style={styles.retryButton} onPress={handleRecentlyAddedPress}>
                <Text style={styles.retryButtonText}>Retry</Text>
              </TouchableOpacity>
            </View>
          )}

          <BottomSpacing space={60} />
        </ScrollView>
      ) : showAddons ? (
        /* 3. Addon Respective Movies View */
        <ScrollView
          showsVerticalScrollIndicator={false}
          style={styles.contentContainer}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={isLoadingAddons}
              onRefresh={() => loadAddonCatalog(selectedCatalogIdx, addonPage)}
              tintColor={theme.primary}
              colors={[theme.primary]}
            />
          }
        >
          <View style={styles.resultsGridSection}>
            <View style={styles.resultsHeaderRow}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Ionicons name="extension-puzzle-outline" size={17} color={theme.primary} style={{ marginRight: 6 }} />
                <Text style={styles.resultsCountText}>
                  {availableCatalogs[selectedCatalogIdx]?.catalogName || 'Addon Movies'} ({addonMovies.length} Titles)
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <TouchableOpacity
                  style={styles.addonSettingsIconBtn}
                  onPress={() => router.push('/settings/addons' as any)}
                  hitSlop={8}
                >
                  <Ionicons name="settings-outline" size={18} color="#8E8E93" />
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.clearIconButton}
                  onPress={handleClearAddons}
                  activeOpacity={0.7}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons name="close" size={14} color="#ffffff" />
                    <Text style={styles.clearIconText}>Close</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Catalog Selector Chips */}
            {availableCatalogs.length > 1 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.catalogPillsRow}
              >
                {availableCatalogs.map((cat, idx) => {
                  const isSelected = selectedCatalogIdx === idx;
                  return (
                    <TouchableOpacity
                      key={`${cat.transportUrl}-${cat.catalogId}-${idx}`}
                      style={[
                        styles.catalogPill,
                        isSelected && [styles.catalogPillActive, { backgroundColor: theme.primary }],
                      ]}
                      onPress={() => handleCatalogSelect(idx)}
                      activeOpacity={0.7}
                    >
                      <Text
                        style={[
                          styles.catalogPillText,
                          isSelected && styles.catalogPillTextActive,
                        ]}
                      >
                        {cat.addonName}: {cat.catalogName} ({cat.type})
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}

            {/* Loading / Grid / Empty View */}
            {isLoadingAddons && addonMovies.length === 0 ? (
              <View style={styles.catalogLoadingContainer}>
                <View style={[styles.loadingPulseCircle, { backgroundColor: theme.iconBg, borderColor: theme.indicator || theme.cardBorder }]}>
                  <ActivityIndicator color={theme.primary} size="large" />
                </View>
                <Text style={styles.catalogLoadingTitle}>Loading Addon Movies</Text>
                <Text style={styles.catalogLoadingText}>
                  Fetching titles from {availableCatalogs[selectedCatalogIdx]?.addonName || 'installed addons'}…
                </Text>
              </View>
            ) : addonMovies.length > 0 ? (
              <View>
                <View style={styles.gridWrap}>
                  {addonMovies.map((group, index) => (
                    <SearchMovieCard
                      key={`addon-${group.name}-${group.year || ''}-${index}`}
                      group={group}
                      cardWidth={cardWidth}
                      posterHeight={posterHeight}
                      onPress={handleCardPress}
                    />
                  ))}
                </View>

                {/* Pagination Controls */}
                <View style={styles.addonPaginationBar}>
                  <TouchableOpacity
                    style={[
                      styles.addonPageButton,
                      { borderColor: theme.cardBorder, backgroundColor: theme.iconBg },
                      addonPage === 1 && { opacity: 0.4 },
                    ]}
                    onPress={() => handleAddonPageChange(Math.max(1, addonPage - 1))}
                    disabled={addonPage === 1 || isLoadingAddons}
                    activeOpacity={0.7}
                  >
                    <Ionicons name="chevron-back" size={16} color="#ffffff" style={{ marginRight: 4 }} />
                    <Text style={[styles.addonPageButtonText, { color: '#ffffff' }]}>Previous</Text>
                  </TouchableOpacity>

                  <Text style={styles.addonPageIndicator}>Page {addonPage}</Text>

                  <TouchableOpacity
                    style={[
                      styles.addonPageButton,
                      { borderColor: theme.cardBorder, backgroundColor: theme.iconBg },
                      addonMovies.length < 20 && { opacity: 0.4 },
                    ]}
                    onPress={() => handleAddonPageChange(addonPage + 1)}
                    disabled={addonMovies.length < 20 || isLoadingAddons}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.addonPageButtonText, { color: '#ffffff' }]}>Next</Text>
                    <Ionicons name="chevron-forward" size={16} color="#ffffff" style={{ marginLeft: 4 }} />
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <View style={styles.emptyStateContainer}>
                <View style={styles.emptyStateIconContainer}>
                  <Ionicons name="extension-puzzle-outline" color={theme.primary} size={48} />
                </View>
                <Text style={styles.emptyStateTitle}>No Addon Movies Found</Text>
                <Text style={styles.emptyStateSubtitle}>
                  Ensure your addons have active catalogs, or open Addon Settings to configure addons.
                </Text>
                <TouchableOpacity
                  style={[styles.retryButton, { backgroundColor: theme.primary, borderColor: theme.primary }]}
                  onPress={() => router.push('/settings/addons' as any)}
                >
                  <Text style={styles.retryButtonText}>Manage Addons</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>

          <BottomSpacing space={60} />
        </ScrollView>
      ) : activeOtt ? (
        /* 3b. Dedicated OTT Platform Category Swimlanes & Grid View */
        <ScrollView
          showsVerticalScrollIndicator={false}
          style={styles.contentContainer}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={isLoadingOtt}
              onRefresh={() =>
                ottViewMode === 'categories'
                  ? loadOttCategories(activeOtt, ottRegion)
                  : loadOttCatalog(activeOtt, ottType, ottPage, ottRegion, selectedOttCategory)
              }
              tintColor={activeOtt.accentColor}
              colors={[activeOtt.accentColor]}
            />
          }
        >
          <View style={styles.resultsGridSection}>
            <View style={styles.resultsHeaderRow}>
              <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 8 }}>
                <TouchableOpacity
                  style={styles.ottBackBtn}
                  onPress={() => {
                    if (ottViewMode === 'grid' && selectedOttCategory) {
                      handleOttAllCategoriesMode();
                    } else {
                      handleClearOtt();
                    }
                  }}
                  activeOpacity={0.7}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityLabel="Back"
                >
                  <Ionicons name="chevron-back" size={22} color="#ffffff" />
                </TouchableOpacity>
                <View style={[styles.ottHeaderLogoWrap, { backgroundColor: activeOtt.bgColor, borderColor: activeOtt.borderColor }]}>
                  {activeOtt.logoImage ? (
                    <Image source={activeOtt.logoImage} style={styles.ottHeaderLogoImg} resizeMode="contain" />
                  ) : activeOtt.svgXml ? (
                    <SvgXml xml={activeOtt.svgXml} width={28} height={18} />
                  ) : null}
                </View>
                <Text style={styles.resultsCountText} numberOfLines={1}>
                  {ottViewMode === 'categories'
                    ? activeOtt.name
                    : selectedOttCategory
                    ? `${activeOtt.name} ? ${selectedOttCategory.title}`
                    : `${activeOtt.name} ${ottType === 'tv' ? 'Series' : 'Movies'}`}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <TouchableOpacity
                  style={[
                    styles.ottHeaderSearchBtn,
                    ottSearchOpen && { backgroundColor: activeOtt.accentColor, borderColor: activeOtt.accentColor },
                  ]}
                  onPress={() => {
                    if (ottSearchOpen) {
                      setOttSearchQuery('');
                      setOttSearchOpen(false);
                    } else {
                      setOttSearchOpen(true);
                    }
                  }}
                  activeOpacity={0.7}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityLabel={ottSearchOpen ? 'Close OTT search' : 'Search in platform'}
                >
                  <Ionicons
                    name={ottSearchOpen ? 'close' : 'search-outline'}
                    size={16}
                    color={ottSearchOpen && (activeOtt.key === 'hulu' || activeOtt.key === 'appletv') ? '#000000' : '#ffffff'}
                  />
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.clearIconButton}
                  onPress={handleClearOtt}
                  activeOpacity={0.7}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons name="close" size={14} color="#ffffff" />
                  <Text style={styles.clearIconText}>Close</Text>
                </TouchableOpacity>
              </View>
            </View>

            {ottSearchOpen && (
              <View style={styles.ottInlineSearchWrap}>
                <View style={[styles.ottInlineSearchBox, { borderColor: ottSearchQuery ? activeOtt.accentColor : 'rgba(255, 255, 255, 0.14)' }]}>
                  <Ionicons name="search-outline" size={16} color="#8E8E93" style={{ marginRight: 8 }} />
                  <TextInput
                    autoFocus
                    style={styles.ottInlineSearchInput}
                    placeholder={`Search in ${activeOtt.name}...`}
                    placeholderTextColor="#6E6E73"
                    value={ottSearchQuery}
                    onChangeText={setOttSearchQuery}
                    returnKeyType="search"
                    autoCorrect={false}
                    autoCapitalize="none"
                  />
                  {ottSearchQuery.length > 0 && (
                    <TouchableOpacity onPress={() => setOttSearchQuery('')} hitSlop={8}>
                      <Ionicons name="close-circle" size={17} color="#8E8E93" />
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            )}

            {/* Mode & Region Filter Pills */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.catalogPillsRow}
            >
              <TouchableOpacity
                style={[
                  styles.catalogPill,
                  ottViewMode === 'categories' && [
                    styles.catalogPillActive,
                    { backgroundColor: activeOtt.accentColor, borderColor: activeOtt.accentColor },
                  ],
                ]}
                onPress={handleOttAllCategoriesMode}
                activeOpacity={0.7}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <Ionicons
                    name="albums-outline"
                    size={14}
                    color={
                      ottViewMode === 'categories'
                        ? activeOtt.key === 'hulu' || activeOtt.key === 'appletv'
                          ? '#000000'
                          : '#ffffff'
                        : '#8E8E93'
                    }
                  />
                  <Text
                    style={[
                      styles.catalogPillText,
                      ottViewMode === 'categories' && [
                        styles.catalogPillTextActive,
                        (activeOtt.key === 'hulu' || activeOtt.key === 'appletv') && { color: '#000000' },
                      ],
                    ]}
                  >
                    Categories
                  </Text>
                </View>
              </TouchableOpacity>

              {(
                [
                  { key: 'tv', label: 'Series', icon: 'tv-outline' },
                  { key: 'movie', label: 'Movies', icon: 'film-outline' },
                ] as const
              ).map((tab) => {
                const isSelected = ottViewMode === 'grid' && !selectedOttCategory && ottType === tab.key;
                return (
                  <TouchableOpacity
                    key={tab.key}
                    style={[
                      styles.catalogPill,
                      isSelected && [
                        styles.catalogPillActive,
                        { backgroundColor: activeOtt.accentColor, borderColor: activeOtt.accentColor },
                      ],
                    ]}
                    onPress={() => handleOttTypeChange(tab.key)}
                    activeOpacity={0.7}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                      <Ionicons
                        name={tab.icon}
                        size={14}
                        color={isSelected ? (activeOtt.key === 'hulu' || activeOtt.key === 'appletv' ? '#000000' : '#ffffff') : '#8E8E93'}
                      />
                      <Text
                        style={[
                          styles.catalogPillText,
                          isSelected && [
                            styles.catalogPillTextActive,
                            (activeOtt.key === 'hulu' || activeOtt.key === 'appletv') && { color: '#000000' },
                          ],
                        ]}
                      >
                        {tab.label}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}

              {(['IN', 'US'] as const).map((reg) => {
                const isSelected = ottRegion === reg;
                return (
                  <TouchableOpacity
                    key={reg}
                    style={[
                      styles.catalogPill,
                      isSelected && [styles.catalogPillActive, { backgroundColor: theme.primary }],
                    ]}
                    onPress={() => handleOttRegionChange(reg)}
                    activeOpacity={0.7}
                  >
                    <Text
                      style={[
                        styles.catalogPillText,
                        isSelected && styles.catalogPillTextActive,
                      ]}
                    >
                      {reg === 'IN' ? 'India' : 'US'}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {/* Content: Categories Swimlanes OR Paginated Grid */}
            {ottViewMode === 'categories' ? (
              isLoadingOtt && ottCategorySections.length === 0 ? (
                <View style={styles.catalogLoadingContainer}>
                  <View style={[styles.loadingPulseCircle, { backgroundColor: theme.iconBg, borderColor: activeOtt.borderColor }]}>
                    <ActivityIndicator color={activeOtt.accentColor} size="large" />
                  </View>
                  <Text style={styles.catalogLoadingTitle}>Loading {activeOtt.name}</Text>
                  <Text style={styles.catalogLoadingText}>
                    Curating categories for {activeOtt.name}…
                  </Text>
                </View>
              ) : ottCategorySections.length > 0 ? (
                <View style={styles.swimlanesContainer}>
                  {ottCategorySections.map((section) => (
                    <View key={section.def.key} style={styles.swimlaneSection}>
                      <TouchableOpacity
                        style={styles.swimlaneHeaderRow}
                        onPress={() => handleOttCategorySeeAll(section.def)}
                        activeOpacity={0.7}
                      >
                        <Text style={styles.swimlaneTitle}>{section.def.title}</Text>
                        <Ionicons name="chevron-forward" size={18} color="#8E8E93" />
                      </TouchableOpacity>

                      <FlatList
                        data={section.items}
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        keyExtractor={(item, idx) => `${section.def.key}-${item.name}-${idx}`}
                        contentContainerStyle={styles.swimlaneListContent}
                        renderItem={({ item }) => {
                          const best = item.items[0];
                          const posterUrl = best?.poster;
                          return (
                            <TouchableOpacity
                              style={styles.swimlaneCard}
                              onPress={() => handleCardPress(item)}
                              activeOpacity={0.8}
                            >
                              <View style={styles.swimlanePosterWrap}>
                                {posterUrl ? (
                                  <Image
                                    source={{ uri: posterUrl }}
                                    style={styles.swimlanePosterImg}
                                    resizeMode="cover"
                                  />
                                ) : (
                                  <View style={styles.swimlanePosterFallback}>
                                    <SvgXml xml={DefaultPosterImgXml} width={36} height={36} />
                                  </View>
                                )}
                              </View>
                              <Text style={styles.swimlaneCardTitle} numberOfLines={2}>
                                {item.name}
                              </Text>
                            </TouchableOpacity>
                          );
                        }}
                      />
                    </View>
                  ))}
                </View>
              ) : (
                <View style={styles.emptyStateContainer}>
                  <View style={styles.emptyStateIconContainer}>
                    <Ionicons name="film-outline" color={activeOtt.accentColor} size={48} />
                  </View>
                  <Text style={styles.emptyStateTitle}>No {activeOtt.name} Titles Found</Text>
                  <Text style={styles.emptyStateSubtitle}>
                    Could not load {activeOtt.name} categories right now. Pull to refresh or retry.
                  </Text>
                  <TouchableOpacity
                    style={[styles.retryButton, { backgroundColor: activeOtt.accentColor, borderColor: activeOtt.accentColor }]}
                    onPress={() => loadOttCategories(activeOtt, ottRegion)}
                  >
                    <Text style={styles.retryButtonText}>Retry</Text>
                  </TouchableOpacity>
                </View>
              )
            ) : isLoadingOtt && ottItems.length === 0 ? (
              <View style={styles.catalogLoadingContainer}>
                <View style={[styles.loadingPulseCircle, { backgroundColor: theme.iconBg, borderColor: activeOtt.borderColor }]}>
                  <ActivityIndicator color={activeOtt.accentColor} size="large" />
                </View>
                <Text style={styles.catalogLoadingTitle}>
                  Loading {activeOtt.name} {ottType === 'tv' ? 'Series' : 'Movies'}
                </Text>
                <Text style={styles.catalogLoadingText}>
                  Fetching popular titles on {activeOtt.name} ({ottRegion})…
                </Text>
              </View>
            ) : ottItems.length > 0 ? (
              <View>
                <View style={styles.gridWrap}>
                  {ottItems
                    .filter((g) => {
                      const q = ottSearchQuery.trim().toLowerCase();
                      return !q || (g.name || '').toLowerCase().includes(q);
                    })
                    .map((group, index) => (
                    <SearchMovieCard
                      key={`ott-${activeOtt.key}-${ottType}-${group.items[0]?.groupid || group.name}-${index}`}
                      group={group}
                      cardWidth={cardWidth}
                      posterHeight={posterHeight}
                      onPress={handleCardPress}
                    />
                  ))}
                </View>

                {/* Pagination Controls */}
                <View style={styles.addonPaginationBar}>
                  <TouchableOpacity
                    style={[
                      styles.addonPageButton,
                      { borderColor: theme.cardBorder, backgroundColor: theme.iconBg },
                      ottPage === 1 && { opacity: 0.4 },
                    ]}
                    onPress={() => handleOttPageChange(Math.max(1, ottPage - 1))}
                    disabled={ottPage === 1 || isLoadingOtt}
                    activeOpacity={0.7}
                  >
                    <Ionicons name="chevron-back" size={16} color="#ffffff" style={{ marginRight: 4 }} />
                    <Text style={[styles.addonPageButtonText, { color: '#ffffff' }]}>Previous</Text>
                  </TouchableOpacity>

                  <Text style={styles.addonPageIndicator}>
                    Page {ottPage} of {ottTotalPages}
                  </Text>

                  <TouchableOpacity
                    style={[
                      styles.addonPageButton,
                      ottPage < ottTotalPages
                        ? { backgroundColor: theme.primary, borderColor: theme.primary }
                        : { borderColor: 'rgba(255,255,255,0.1)', backgroundColor: 'rgba(255,255,255,0.04)', opacity: 0.4 },
                    ]}
                    onPress={() => handleOttPageChange(ottPage + 1)}
                    disabled={ottPage >= ottTotalPages || isLoadingOtt}
                    activeOpacity={0.75}
                  >
                    <Text
                      style={[
                        styles.addonPageButtonText,
                        { color: ottPage < ottTotalPages ? '#000000' : '#8E8E93', fontWeight: '700' },
                      ]}
                    >
                      Next
                    </Text>
                    <Ionicons
                      name="chevron-forward"
                      size={15}
                      color={ottPage < ottTotalPages ? '#000000' : '#8E8E93'}
                      style={{ marginLeft: 4 }}
                    />
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <View style={styles.emptyStateContainer}>
                <View style={styles.emptyStateIconContainer}>
                  <Ionicons name="film-outline" color={activeOtt.accentColor} size={48} />
                </View>
                <Text style={styles.emptyStateTitle}>No {activeOtt.name} Titles Found</Text>
                <Text style={styles.emptyStateSubtitle}>
                  Could not load {activeOtt.name} catalog for {ottRegion}. Try switching region or pull to refresh.
                </Text>
                <TouchableOpacity
                  style={[styles.retryButton, { backgroundColor: activeOtt.accentColor, borderColor: activeOtt.accentColor }]}
                  onPress={() => loadOttCatalog(activeOtt, ottType, ottPage, ottRegion, selectedOttCategory)}
                >
                  <Text style={styles.retryButtonText}>Retry</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>

          <BottomSpacing space={60} />
        </ScrollView>
      ) : (
        /* 4. Idle / Initial State: Quick Chips + Animated Streaming Platforms Grid with Pull-to-Refresh */
        <ScrollView
          style={styles.contentContainer}
          contentContainerStyle={[styles.exploreScrollContent, { flexGrow: 1 }]}
          showsVerticalScrollIndicator={false}
          alwaysBounceVertical={true}
          overScrollMode="always"
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={isRefreshingSearch}
              onRefresh={handlePullToRefresh}
              tintColor={theme.primary}
              colors={[theme.primary]}
            />
          }
        >
          {/* Quick Trending Search Chips (Wrapped, No Scroll) */}
          <Animated.View entering={FadeInUp.delay(40).duration(340)} style={styles.quickChipsSection}>
            <View style={styles.quickChipsRow}>
              {TRENDING_CHIPS.map((chip) => (
                <TouchableOpacity
                  key={chip}
                  style={styles.quickChip}
                  onPress={async () => {
                    if (await isHapticsSupported()) {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    }
                    setQuery(chip);
                  }}
                  activeOpacity={0.75}
                >
                  <Ionicons name="trending-up-outline" size={13} color={theme.primaryLight || theme.primary} />
                  <Text style={styles.quickChipText}>{chip}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </Animated.View>

          <View style={styles.exploreSection}>
            <View style={styles.exploreSectionHeader}>
              <Text style={styles.exploreSectionTitle}>Streaming Platforms</Text>
              <Text style={styles.exploreSectionSubtitle}>Tap to explore</Text>
            </View>

            <View style={styles.ottGrid}>
              {OTT_PLATFORMS.map((platform, index) => (
                <AnimatedOttCard
                  key={platform.key}
                  platform={platform}
                  index={index}
                  onPress={handleOttPress}
                />
              ))}
            </View>
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  );
};

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  headerContainer: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTitle: {
    fontSize: 32,
    fontWeight: '700',
    color: '#ffffff',
    letterSpacing: -0.3,
  },
  headerSubtitle: {
    fontSize: 13,
    color: '#8E8E93',
    marginTop: 2,
    fontWeight: '500',
  },
  exploreScrollContent: {
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 16,
  },
  exploreSection: {
    marginBottom: 24,
  },
  exploreSectionHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  exploreSectionTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#ffffff',
    letterSpacing: -0.3,
  },
  exploreSectionSubtitle: {
    fontSize: 12,
    color: '#8E8E93',
    fontWeight: '600',
  },
  quickActionGrid: {
    flexDirection: 'row',
    gap: 10,
  },
  quickActionCard: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    minHeight: 112,
    justifyContent: 'space-between',
  },
  quickActionIconBox: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  quickActionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#ffffff',
    letterSpacing: -0.2,
  },
  quickActionDesc: {
    fontSize: 11,
    color: '#8E8E93',
    marginTop: 2,
  },
  netflixFeatureCard: {
    backgroundColor: 'rgba(229, 9, 20, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(229, 9, 20, 0.35)',
    borderRadius: 18,
    padding: 16,
  },
  netflixCardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  netflixLogoBox: {
    width: 52,
    height: 52,
    borderRadius: 14,
    backgroundColor: '#000000',
    borderWidth: 1,
    borderColor: 'rgba(229, 9, 20, 0.3)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    marginRight: 14,
  },
  netflixLogoImg: {
    width: 36,
    height: 36,
  },
  netflixHeaderLogo: {
    width: 24,
    height: 24,
    borderRadius: 5,
    marginRight: 8,
  },
  netflixCardTextCol: {
    flex: 1,
  },
  netflixCardTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#ffffff',
    letterSpacing: -0.2,
  },
  netflixCardSubtitle: {
    fontSize: 12,
    color: '#B8B8C2',
    marginTop: 3,
  },
  netflixQuickPillsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
  },
  netflixQuickPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(229, 9, 20, 0.22)',
    borderWidth: 1,
    borderColor: 'rgba(229, 9, 20, 0.5)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
  },
  netflixQuickPillText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  headerTitleCol: {
    flex: 1,
    paddingRight: 10,
  },
  headerActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  headerAddonPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 36,
    gap: 5,
    paddingHorizontal: 11,
    borderRadius: 18,
    borderWidth: 1,
  },
  headerAddonPillText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  ottGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 10,
  },
  ottGridCardWrap: {
    width: '48.2%',
  },
  ottGridCard: {
    width: '100%',
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    minHeight: 84,
    justifyContent: 'space-between',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 5,
  },
  ottGridHint: {
    fontSize: 10.5,
    color: 'rgba(255, 255, 255, 0.5)',
    marginTop: 1,
    fontWeight: '500',
  },
  ottGridArrowBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickChipsSection: {
    marginBottom: 16,
  },
  quickChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  quickChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  quickChipText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#E5E5EA',
  },
  ottGridLogoWrap: {
    height: 38,
    justifyContent: 'center',
    alignItems: 'flex-start',
  },
  ottGridLogoImg: {
    width: 54,
    height: 34,
  },
  ottGridFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  ottGridName: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.1,
  },
  headerSearchBtn: {
    width: 42,
    height: 42,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ottBackBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  ottHeaderSearchBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ottInlineSearchWrap: {
    marginBottom: 10,
  },
  ottInlineSearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderRadius: 12,
    borderWidth: 1,
    height: 40,
    paddingHorizontal: 12,
  },
  ottInlineSearchInput: {
    flex: 1,
    color: '#ffffff',
    fontSize: 14,
    paddingVertical: 0,
  },
  ottHeaderLogoWrap: {
    width: 34,
    height: 26,
    borderRadius: 7,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
    overflow: 'hidden',
  },
  ottHeaderLogoImg: {
    width: 24,
    height: 18,
  },
  ottLogoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingRight: 4,
  },
  ottLogoTile: {
    width: 78,
    height: 54,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  ottTileLogoImg: {
    width: 44,
    height: 34,
  },
  browseGroupCard: {
    backgroundColor: '#13131A',
    borderRadius: 22,
    borderWidth: 1,
    overflow: 'hidden',
  },
  browseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  browseRowDivider: {
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.06)',
  },
  browseIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  browseTextWrap: {
    flex: 1,
    marginRight: 8,
  },
  browseRowTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#ffffff',
    letterSpacing: -0.2,
  },
  browseRowSubtitle: {
    fontSize: 12,
    color: '#8E8E93',
    marginTop: 2,
  },
  swimlanesContainer: {
    marginTop: 4,
  },
  swimlaneSection: {
    marginBottom: 22,
  },
  swimlaneHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 10,
  },
  swimlaneTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#ffffff',
    letterSpacing: -0.3,
  },
  swimlaneListContent: {
    gap: 10,
    paddingRight: 8,
  },
  swimlaneCard: {
    width: 114,
  },
  swimlanePosterWrap: {
    width: 114,
    height: 170,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#18181a',
    position: 'relative',
  },
  swimlanePosterImg: {
    width: '100%',
    height: '100%',
  },
  swimlanePosterFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swimlaneOttBadge: {
    position: 'absolute',
    top: 6,
    left: 6,
    width: 20,
    height: 20,
    borderRadius: 5,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  swimlaneOttBadgeImg: {
    width: 14,
    height: 14,
  },
  swimlaneOttBadgeText: {
    fontSize: 11,
    fontWeight: '900',
  },
  swimlaneCardTitle: {
    color: '#e5e5ea',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 6,
    textAlign: 'center',
    lineHeight: 15,
  },
  searchSection: {
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  searchInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderRadius: 16,
    height: 48,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  searchIconContainer: {
    marginRight: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 16,
    color: '#ffffff',
    fontWeight: '400',
    letterSpacing: -0.2,
  },
  clearButton: {
    marginLeft: 8,
    padding: 2,
  },

  catalogLoadingContainer: {
    alignItems: 'center',
    paddingVertical: 36,
    paddingHorizontal: 4,
    width: '100%',
  },
  loadingPulseCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: 'rgba(83, 90, 255, 0.12)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
    borderWidth: 1,
    borderColor: 'rgba(83, 90, 255, 0.25)',
  },
  catalogLoadingTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#ffffff',
    marginBottom: 6,
    letterSpacing: -0.2,
  },
  catalogLoadingText: {
    color: '#8E8E93',
    fontSize: 13,
    textAlign: 'center',
    marginBottom: 28,
    maxWidth: 320,
    lineHeight: 18,
  },
  loadingSkeletonGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    width: '100%',
  },
  skeletonCard: {
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#18181a',
    borderWidth: 1,
    borderColor: '#28282c',
    marginBottom: 14,
  },
  skeletonInner: {
    flex: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
  },

  // Action / Status Badges
  resultsActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  clearIconButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#13131A',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 16,
    gap: 4,
  },
  clearIconText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#ffffff',
  },

  contentContainer: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 16,
  },
  emptyStateContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#13131A',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.07)',
    borderRadius: 22,
    paddingHorizontal: 24,
    paddingVertical: 40,
    marginTop: 12,
  },
  emptyStateIconContainer: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: 'rgba(83, 90, 255, 0.12)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  emptyStateTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: '#ffffff',
    marginBottom: 8,
  },
  emptyStateSubtitle: {
    fontSize: 14,
    color: '#8E8E93',
    textAlign: 'center',
    lineHeight: 20,
    maxWidth: 320,
    marginBottom: 16,
  },
  emptyStateActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    marginTop: 8,
    flexWrap: 'wrap',
  },
  loadRecentBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#535aff',
    paddingVertical: 11,
    paddingHorizontal: 20,
    borderRadius: 22,
  },
  loadRecentBtnText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 14,
  },
  webViewBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    paddingVertical: 11,
    paddingHorizontal: 20,
    borderRadius: 22,
  },
  addonBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    paddingVertical: 11,
    paddingHorizontal: 20,
    borderRadius: 22,
  },
  addonBtnText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 14,
  },
  netflixBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    paddingVertical: 11,
    paddingHorizontal: 20,
    borderRadius: 22,
  },
  netflixBtnIcon: {
    width: 18,
    height: 18,
    borderRadius: 4,
    backgroundColor: '#E50914',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 7,
  },
  netflixBtnLetter: {
    color: '#ffffff',
    fontWeight: '900',
    fontSize: 12,
    lineHeight: 14,
  },
  netflixBtnText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 14,
  },
  netflixBadgeIcon: {
    width: 20,
    height: 20,
    borderRadius: 4,
    backgroundColor: '#E50914',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  netflixBadgeLetter: {
    color: '#ffffff',
    fontWeight: '900',
    fontSize: 13,
    lineHeight: 15,
  },
  catalogPillsRow: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 8,
  },
  catalogPill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
  },
  catalogPillActive: {
    borderColor: 'transparent',
  },
  catalogPillText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#8E8E93',
  },
  catalogPillTextActive: {
    color: '#ffffff',
    fontWeight: '700',
  },
  addonSettingsIconBtn: {
    padding: 6,
    marginRight: 6,
  },
  headerSearchIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  addonPaginationBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
    marginTop: 20,
    marginBottom: 10,
    paddingHorizontal: 4,
  },
  addonPageButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    paddingHorizontal: 18,
    borderRadius: 22,
    borderWidth: 1,
  },
  addonPageButtonText: {
    fontSize: 13,
    fontWeight: '600',
  },
  addonPageIndicator: {
    fontSize: 13,
    fontWeight: '600',
    color: '#8E8E93',
  },
  webViewBtnText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 14,
  },

  // Grid Results
  resultsGridSection: {
    paddingTop: 8,
  },
  resultsHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  resultsCountText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#ffffff',
  },
  gridWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  cardContainer: {
    marginBottom: 14,
  },
  posterWrap: {
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#141414',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  posterImage: {
    width: '100%',
    height: '100%',
  },
  posterFallback: {
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#151518',
  },
  // ─── Pagination Styles ───────────────────────────────────────────────────────
  paginationContainer: {
    marginTop: 20,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.08)',
  },
  paginationSummaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
    paddingHorizontal: 4,
  },
  paginationSummaryText: {
    color: '#8E8E93',
    fontSize: 13,
    fontWeight: '500',
  },
  paginationSummaryHighlight: {
    fontWeight: '700',
  },
  jumpButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1c1c1e',
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#2c2c2e',
  },
  jumpButtonText: {
    color: '#d1d1d6',
    fontSize: 12,
    fontWeight: '500',
  },
  paginationControlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  paginationScroll: {
    flex: 1,
  },
  paginationBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 4,
    flexGrow: 1,
  },
  pageBtn: {
    minWidth: 36,
    height: 36,
    paddingHorizontal: 10,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  pageBtnText: {
    color: '#d1d1d6',
    fontSize: 13,
    fontWeight: '600',
  },
  pageBtnTextActive: {
    color: '#000000',
    fontWeight: '800',
  },
  ellipsisBtn: {
    minWidth: 28,
    height: 36,
    justifyContent: 'center',
    alignItems: 'center',
  },
  ellipsisText: {
    color: '#8E8E93',
    fontSize: 16,
    fontWeight: '700',
  },
  navBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    gap: 4,
  },
  navBtnDisabled: {
    opacity: 0.35,
    backgroundColor: '#121214',
    borderColor: 'transparent',
  },
  navBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '600',
  },
  navBtnTextDisabled: {
    color: '#666666',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalContent: {
    width: '100%',
    maxWidth: 320,
    backgroundColor: '#1c1c1e',
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: '#2c2c2e',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#ffffff',
    marginBottom: 6,
  },
  modalSubtitle: {
    fontSize: 13,
    color: '#8E8E93',
    marginBottom: 16,
  },
  modalInput: {
    backgroundColor: '#121214',
    borderWidth: 1,
    borderColor: '#3a3a3c',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    color: '#ffffff',
    fontSize: 16,
    marginBottom: 20,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
  },
  modalCancelBtn: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 8,
    backgroundColor: '#2c2c2e',
  },
  modalCancelText: {
    color: '#ffffff',
    fontWeight: '600',
    fontSize: 14,
  },
  modalGoBtn: {
    paddingVertical: 8,
    paddingHorizontal: 20,
    borderRadius: 8,
  },
  modalGoText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 14,
  },
  searchingLoadingContainer: {
    alignItems: 'center',
    paddingVertical: 48,
    paddingHorizontal: 16,
    width: '100%',
  },
  cardTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: '#ffffff',
    marginTop: 6,
    lineHeight: 17,
  },
  cardFooter: {
    marginTop: 2,
  },
  cardSub: {
    fontSize: 11,
    color: '#8E8E93',
  },
  retryButton: {
    backgroundColor: '#1a1a1a',
    paddingVertical: 10,
    paddingHorizontal: 24,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#2a2a2a',
    marginTop: 8,
  },
  retryButtonText: {
    color: '#ffffff',
    fontWeight: '600',
    fontSize: 14,
  },

  // Filters Container matching index.tsx
  filtersContainer: {
    paddingVertical: 12,
    marginHorizontal: -16,
  },
  filterRow: {
    paddingHorizontal: 16,
    gap: 12,
  },
  filterButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#13131A',
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    marginRight: 8,
  },
  filterButtonActive: {
    backgroundColor: '#ffffff',
  },
  filterIcon: {
    marginRight: 6,
  },
  filterButtonText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#9E9EA8',
  },
  filterButtonTextActive: {
    color: '#ffffff',
  },

  // Category Sections (like index.tsx / PosterList)
  categorySection: {
    marginBottom: 24,
  },
  categorySectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 6,
    marginBottom: 14,
    paddingHorizontal: 2,
  },
  categorySectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#ffffff',
    letterSpacing: -0.2,
  },
  seeAllButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
    paddingHorizontal: 4,
  },
  seeAllText: {
    fontSize: 14,
    fontWeight: '500',
    color: '#cccccc',
    letterSpacing: -0.1,
  },
  chevronIcon: {
    marginLeft: 2,
  },
  emptyCategoryWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
    paddingHorizontal: 20,
    width: '100%',
  },
  emptyCategoryText: {
    color: '#8E8E93',
    fontSize: 14,
    marginTop: 8,
    textAlign: 'center',
  },
});

export default SearchScreen;
