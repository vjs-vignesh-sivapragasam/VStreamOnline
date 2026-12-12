import React, { useMemo, useState, useCallback, useEffect } from 'react';
import {
  FlatList,
  Image,
  StyleSheet,
  Pressable,
  TouchableOpacity,
  useWindowDimensions,
  View as RNView,
  Platform,
} from 'react-native';
import { Text, View } from './Themed';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { isHapticsSupported } from '@/utils/platform';
import { Ionicons } from '@expo/vector-icons';
import { TorrentItem, GroupedItem, Language, Category } from '@/hooks/useTamilMv';
import { tmdbService } from '@/services/TmdbService';
import { storageService } from '@/utils/StorageService';

// ─── Types ────────────────────────────────────────────────────────────────────

interface PosterItemData {
  guid: string;
  groupid: string;
  name: string;
  year: string | null;
  poster: string | null;
  type: 'movie' | 'series';
  magnetUrl: string;
  infoHash: string;
  publishDate: string;
  allItems: TorrentItem[];
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function groupToItem(group: GroupedItem, type: 'movie' | 'series'): PosterItemData | null {
  if (!group.items.length) return null;
  const best = group.items.find((i) => i.poster) ?? group.items[0];
  return {
    guid: best.guid,
    groupid: best.groupid,
    name: group.name ?? best.title,
    year: group.year,
    poster: best.poster,
    type,
    magnetUrl: best.magnetUrl,
    infoHash: best.infoHash,
    publishDate: best.publishDate,
    allItems: group.items,
  };
}

// ─── Poster Cache & Concurrency Queue ───────────────────────────────────────

const POSTER_LIST_CACHE_KEY = 'vstream_poster_list_cache_v1';
const globalPosterCache = new Map<string, string | null>();

// Initialize persistent cache from disk (ignore null entries so failed lookups can retry)
try {
  const saved = storageService.getItem(POSTER_LIST_CACHE_KEY as any);
  if (saved) {
    const parsed = JSON.parse(saved);
    if (typeof parsed === 'object' && parsed !== null) {
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'string' && v.length > 0) {
          globalPosterCache.set(k, v);
        }
      }
    }
  }
} catch {}

let persistQueueTimer: NodeJS.Timeout | null = null;
function schedulePersistGlobalPosterCache() {
  if (persistQueueTimer) return;
  persistQueueTimer = setTimeout(() => {
    persistQueueTimer = null;
    try {
      const obj: Record<string, string | null> = {};
      const entries = Array.from(globalPosterCache.entries()).slice(-600);
      for (const [k, v] of entries) {
        obj[k] = v;
      }
      storageService.setItem(POSTER_LIST_CACHE_KEY as any, JSON.stringify(obj));
    } catch {}
  }, 2500);
}

class PosterFetchQueue {
  private queue: (() => Promise<void>)[] = [];
  private activeCount = 0;
  private maxConcurrent = 4;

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

const posterQueue = new PosterFetchQueue();

// ─── PosterItem ───────────────────────────────────────────────────────────────

const PosterItem = React.memo(({
  item,
  posterWidth,
  posterHeight,
  spacing,
  showTitle = false,
  showYear = false,
}: {
  item: PosterItemData;
  posterWidth: number;
  posterHeight: number;
  spacing: number;
  showTitle?: boolean;
  showYear?: boolean;
}) => {
  const [imgError, setImgError] = useState(false);
  const [triedTmdbFallback, setTriedTmdbFallback] = useState(false);
  const [isPressed, setIsPressed] = useState(false);

  const titleKey = useMemo(() => {
    return `${(item.name || '').toLowerCase().trim()}_${item.year || ''}_${item.type}`;
  }, [item.name, item.year, item.type]);

  const [posterUri, setPosterUri] = useState<string | null>(() => {
    const cached = globalPosterCache.get(titleKey);
    if (cached) return cached;
    return item.poster || null;
  });

  // Reset image error state when item or resolved poster changes
  useEffect(() => {
    setImgError(false);
  }, [posterUri, item.poster, titleKey]);

  useEffect(() => {
    setTriedTmdbFallback(false);

    const cached = globalPosterCache.get(titleKey);
    if (cached) {
      setPosterUri(cached);
      return;
    }

    if (item.poster) {
      setPosterUri(item.poster);
      return;
    }

    if (!item.name) return;

    let isMounted = true;
    posterQueue.enqueue(async () => {
      if (!isMounted) return;
      try {
        const poster = await tmdbService.getMoviePoster(
          item.name,
          item.year || undefined,
          item.type
        );
        if (poster) {
          globalPosterCache.set(titleKey, poster);
          schedulePersistGlobalPosterCache();
          if (isMounted) {
            setImgError(false);
            setPosterUri(poster);
          }
        }
      } catch {
        // Do not cache null on error so future renders can retry
      }
    });

    return () => {
      isMounted = false;
    };
  }, [item.poster, item.name, item.year, item.type, titleKey]);

  const handleImageError = useCallback(() => {
    if (!triedTmdbFallback && item.name) {
      setTriedTmdbFallback(true);
      posterQueue.enqueue(async () => {
        try {
          const fallbackPoster = await tmdbService.getMoviePoster(
            item.name,
            item.year || undefined,
            item.type
          );
          if (fallbackPoster && fallbackPoster !== posterUri) {
            globalPosterCache.set(titleKey, fallbackPoster);
            schedulePersistGlobalPosterCache();
            setImgError(false);
            setPosterUri(fallbackPoster);
            return;
          }
        } catch {
          // Ignore and show fallback icon below
        }
        setImgError(true);
      });
      return;
    }
    setImgError(true);
  }, [triedTmdbFallback, item.name, item.year, item.type, posterUri, titleKey]);

  const handlePress = async () => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    router.push({
      pathname: '/torrent/details',
      params: {
        guid: item.guid,
        groupid: item.groupid,
        title: item.name,
        magnetUrl: item.magnetUrl,
        infoHash: item.infoHash,
        poster: posterUri || item.poster || '',
        year: item.year || (item.publishDate ? new Date(item.publishDate).getFullYear().toString() : ''),
        type: item.type,
        publishDate: item.publishDate,
        allItems: JSON.stringify(item.allItems),
      },
    });
  };

  const activePoster = posterUri || item.poster;

  return (
    <Pressable
      onPress={handlePress}
      onPressIn={() => setIsPressed(true)}
      onPressOut={() => setIsPressed(false)}
      style={[
        styles.posterContainer,
        { width: posterWidth, marginRight: spacing },
        isPressed && styles.posterPressed,
      ]}
    >
      <View style={{ position: 'relative' }}>
        {activePoster && !imgError ? (
          <Image
            source={
              Platform.OS === 'ios'
                ? { uri: activePoster, cache: 'force-cache' as any }
                : { uri: activePoster }
            }
            onError={handleImageError}
            style={[styles.posterImage, { width: posterWidth, height: posterHeight }]}
            resizeMode="cover"
          />
        ) : (
          <View
            style={[
              styles.posterImage,
              { width: posterWidth, height: posterHeight, justifyContent: 'center', alignItems: 'center' },
            ]}
          >
            <Ionicons name="film-outline" size={32} color="#3A3A44" />
          </View>
        )}


      </View>
      {showTitle && (
        <Text numberOfLines={2} style={[styles.posterTitle, { width: posterWidth }]}>
          {item.name}
        </Text>
      )}
      {showYear && item.year ? <Text style={styles.posterYear}>{item.year}</Text> : null}
    </Pressable>
  );
});

// ─── Skeleton ─────────────────────────────────────────────────────────────────

const SkeletonPoster = ({
  posterWidth,
  posterHeight,
  spacing,
  showTitle = false,
  showYear = false,
}: {
  posterWidth: number;
  posterHeight: number;
  spacing: number;
  showTitle?: boolean;
  showYear?: boolean;
}) => (
  <RNView style={[styles.posterContainer, { width: posterWidth, marginRight: spacing }]}>
    <RNView style={[styles.posterImage, styles.skeletonPoster, { width: posterWidth, height: posterHeight }]} />
    {showTitle && (
      <RNView style={[styles.skeletonText, { width: posterWidth * 0.85, marginTop: 10 }]} />
    )}
    {showYear && (
      <RNView style={[styles.skeletonText, { width: posterWidth * 0.5, marginTop: 6, height: 12 }]} />
    )}
  </RNView>
);

// ─── PosterList ───────────────────────────────────────────────────────────────

interface PosterListProps {
  groups: GroupedItem[];
  title: string;
  type: 'movie' | 'series';
  language: Language;
  category: Category;
  loading?: boolean;
  hideSeeAll?: boolean;
  showTitle?: boolean;
  showYear?: boolean;
  onSeeAll?: (category: Category, title: string, language: Language) => void;
}

const PosterList = ({
  groups,
  title,
  type,
  language,
  category,
  loading = false,
  hideSeeAll = false,
  showTitle = false,
  showYear = false,
  onSeeAll,
}: PosterListProps) => {
  const { width, height } = useWindowDimensions();
  const shortSide = Math.min(width, height);
  const isPortrait = height >= width;

  const getPostersPerScreen = () => {
    if (shortSide < 580) return isPortrait ? 3 : 5;
    if (shortSide < 1024) return isPortrait ? 6 : 8;
    if (shortSide < 1440) return isPortrait ? 7 : 9;
    return isPortrait ? 7 : 10;
  };

  const postersPerScreen = getPostersPerScreen();
  const spacing = 12;
  const containerMargin = 15;

  const posterWidth = useMemo(() => {
    const totalSpacing = spacing * (postersPerScreen - 1);
    const totalMargins = containerMargin * 2;
    return (width - totalSpacing - totalMargins) / postersPerScreen;
  }, [width, postersPerScreen]);

  const posterHeight = posterWidth * 1.5;

  const data = useMemo<PosterItemData[]>(() => {
    return groups
      .map((g) => groupToItem(g, type))
      .filter((i): i is PosterItemData => i !== null)
      .slice(0, 20);
  }, [groups, type]);

  const handleSeeAllPress = useCallback(async () => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    if (onSeeAll) {
      onSeeAll(category, title || 'Browse', language);
      return;
    }
    if (category === 'series') {
      router.push({
        pathname: '/torrent/series',
        params: { title: title || 'Web Series & TV Shows', language, category },
      });
      return;
    }
    router.push({
      pathname: '/torrent/list',
      params: { title, language, category },
    });
  }, [title, language, category, onSeeAll]);

  const renderPosterItem = useCallback(
    ({ item }: { item: PosterItemData }) => (
      <PosterItem
        item={item}
        posterWidth={posterWidth}
        posterHeight={posterHeight}
        spacing={spacing}
        showTitle={showTitle}
        showYear={showYear}
      />
    ),
    [posterWidth, posterHeight, spacing, showTitle, showYear]
  );

  const getItemLayout = useCallback(
    (_: any, index: number) => ({
      length: posterWidth + spacing,
      offset: (posterWidth + spacing) * index,
      index,
    }),
    [posterWidth, spacing]
  );

  if (loading) {
    return (
      <RNView style={styles.container}>
        <RNView style={styles.header}>
          <Text style={styles.title}>{title}</Text>
        </RNView>
        <FlatList
          data={[1, 2, 3, 4, 5]}
          horizontal
          renderItem={() => (
            <SkeletonPoster
              posterWidth={posterWidth}
              posterHeight={posterHeight}
              spacing={spacing}
              showTitle={showTitle}
              showYear={showYear}
            />
          )}
          keyExtractor={(_, index) => `skeleton-${index}`}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingRight: 4 }}
        />
      </RNView>
    );
  }

  if (!data.length) return null;

  return (
    <RNView style={styles.container}>
      <RNView style={styles.header}>
        <Text style={styles.title}>{title}</Text>
        {!hideSeeAll && (
          <Pressable onPress={handleSeeAllPress} style={styles.seeAllButton}>
            <Text style={styles.seeAllText}>See All</Text>
            <Ionicons name="chevron-forward" size={16} color="#8E8E93" style={styles.chevronIcon} />
          </Pressable>
        )}
      </RNView>

      <FlatList
        data={data}
        horizontal
        renderItem={renderPosterItem}
        getItemLayout={getItemLayout}
        keyExtractor={(item, index) => `${item.guid}-${index}`}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingRight: 4 }}
        initialNumToRender={postersPerScreen}
        maxToRenderPerBatch={postersPerScreen}
        windowSize={3}
        removeClippedSubviews={Platform.OS === 'android'}
      />
    </RNView>
  );
};

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: {
    paddingTop: 10,
    marginBottom: 20,
    marginHorizontal: 15
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 5,
    alignItems: 'center',
    marginBottom: 16,
  },
  title: {
    fontSize: 18,
    fontWeight: '500',
    letterSpacing: 0.2,
    color: '#ffffff',
  },
  seeAllButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
    paddingHorizontal: 4,
  },
  seeAllText: {
    fontSize: 15,
    fontWeight: '500',
    color: '#cccccc',
    letterSpacing: -0.1,
  },
  chevronIcon: {
    marginLeft: 2,
  },
  posterContainer: {
    marginBottom: 6,
  },
  posterPressed: {
    opacity: 0.7,
  },
  posterImage: {
    borderRadius: 6,
    backgroundColor: '#101010',
    overflow: 'hidden',
  },
  posterTitle: {
    marginTop: 10,
    fontSize: 14,
    fontWeight: '500',
    color: '#ffffff',
    letterSpacing: -0.2,
    lineHeight: 20,
  },
  posterYear: {
    marginTop: 4,
    fontSize: 12,
    color: '#8E8E93',
    fontWeight: '500',
    letterSpacing: -0.1,
  },
  skeletonPoster: {
    backgroundColor: '#101010',
  },
  skeletonText: {
    height: 14,
    backgroundColor: '#101010',
    borderRadius: 6,
  },
  bookmarkBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    borderRadius: 14,
    padding: 5,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    zIndex: 10,
  },
  bookmarkBadgeActive: {
    backgroundColor: 'rgba(83, 90, 255, 0.85)',
    borderColor: '#535aff',
  },
});

export default React.memo(PosterList);