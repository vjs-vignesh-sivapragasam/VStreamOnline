import { router, useLocalSearchParams } from 'expo-router';
import React, { useState, useCallback, useEffect, useMemo } from 'react';
import {
  StyleSheet,
  View,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Platform,
  Modal,
  Pressable,
  Image,
} from 'react-native';
import { StatusBar, Text } from '@/components/Themed';
import PosterList from '@/components/PosterList';
import BottomSpacing from '@/components/BottomSpacing';
import PosterCarousel from '@/components/PosterCarousel';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { isHapticsSupported } from '@/utils/platform';
import BlurGradientBackground from '@/components/BlurGradientBackground';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/contexts/ThemeContext';
import { subscriptionService } from '@/services/SubscriptionService';
import {
  useTamilMVCatalog,
  useTamilMVRecentlyAdded,
  Language,
  CatalogSection,
  Category,
  CATEGORY_LABELS,
  GroupedItem,
  autoDetectTamilMVDomain,
  TorrentItem,
} from '@/hooks/useTamilMv';
import PaginatedCategoryView from '@/components/PaginatedCategoryView';
import ManualDomainBrowserModal from '@/components/ManualDomainBrowserModal';
import { addonService } from '@/services/AddonService';
import { tmdbService } from '@/services/TmdbService';

interface FilterItem {
  key: Language;
  label: string;
  icon: string;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const LANGUAGE_FILTERS: FilterItem[] = [
  { key: 'tamil', label: 'Tamil', icon: 'language-outline' },
  { key: 'english', label: 'English', icon: 'globe-outline' },
  { key: 'malayalam', label: 'Malayalam', icon: 'language-outline' },
  { key: 'hindi', label: 'Hindi', icon: 'language-outline' },
  { key: 'telugu', label: 'Telugu', icon: 'language-outline' },
  { key: 'kannada', label: 'Kannada', icon: 'language-outline' },
];

// ─── Screen ───────────────────────────────────────────────────────────────────

export default function HomeScreen() {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const [language, setLanguage] = useState<Language>('tamil');
  const [userProfile, setUserProfile] = useState<{ username?: string; email?: string }>(() => {
    const st = subscriptionService.getState();
    return { username: st.username, email: st.email };
  });

  useEffect(() => {
    subscriptionService.ensureInitialized().then(() => {
      const st = subscriptionService.getState();
      setUserProfile({ username: st.username, email: st.email });
    });
    return subscriptionService.subscribe(() => {
      const st = subscriptionService.getState();
      setUserProfile({ username: st.username, email: st.email });
    });
  }, []);
  const [activeCategory, setActiveCategory] = useState<{
    category: Category;
    title: string;
    language: Language;
    initialGroups?: GroupedItem[];
    customLoadPage?: (page: number) => Promise<{ items: GroupedItem[]; totalPages: number }>;
  } | null>(null);

  const params = useLocalSearchParams<{
    category?: Category;
    title?: string;
    language?: Language;
  }>();

  useEffect(() => {
    if (params.category) {
      setActiveCategory({
        category: params.category,
        title: params.title || CATEGORY_LABELS[params.category] || 'Browse',
        language: params.language || language,
      });
    }
  }, [params.category, params.title, params.language]);

  const { sections, loading, errors, refresh } = useTamilMVCatalog(language);
  const {
    groups: recentGroups,
    loading: recentLoading,
    refresh: refreshRecent,
  } = useTamilMVRecentlyAdded(language);
  const [refreshing, setRefreshing] = useState(false);
  const [domainModalVisible, setDomainModalVisible] = useState(false);
  const [domainModalDismissed, setDomainModalDismissed] = useState(false);
  const [isAutoDetecting, setIsAutoDetecting] = useState(false);
  const [detectProgressText, setDetectProgressText] = useState('');
  const [detectErrorText, setDetectErrorText] = useState<string | null>(null);
  const [manualBrowserVisible, setManualBrowserVisible] = useState(false);
  const [addonSections, setAddonSections] = useState<
    {
      id: string;
      title: string;
      type: 'movie' | 'series';
      groups: GroupedItem[];
      loadPage?: (page: number) => Promise<{ items: GroupedItem[]; totalPages: number }>;
    }[]
  >([]);
  const [addonLoading, setAddonLoading] = useState(false);

  useEffect(() => {
    if (!loading && !recentLoading && !addonLoading && errors.length > 0 && sections.length === 0 && recentGroups.length === 0 && addonSections.length === 0 && !domainModalDismissed) {
      setDetectErrorText(null);
      setDomainModalVisible(true);
    }
  }, [loading, recentLoading, addonLoading, errors.length, sections.length, recentGroups.length, addonSections.length, domainModalDismissed]);

  const handleAutoDetectDomain = useCallback(async () => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    }
    setIsAutoDetecting(true);
    setDetectErrorText(null);
    setDetectProgressText('Searching live mirrors...');
    try {
      const working = await autoDetectTamilMVDomain((status) => {
        setDetectProgressText(status);
      });
      if (working) {
        setDomainModalVisible(false);
        setDomainModalDismissed(false);
        refresh();
        refreshRecent();
      } else {
        setDetectErrorText('No working domain found automatically. You can enter a URL manually in Connection settings.');
      }
    } catch (e: any) {
      setDetectErrorText(e?.message || 'Auto-detect failed. Please check your network.');
    } finally {
      setIsAutoDetecting(false);
      setDetectProgressText('');
    }
  }, [refresh, refreshRecent]);

  const loadAddonSections = useCallback(async (targetLang: Language) => {
    setAddonLoading(true);
    try {
      const installed = addonService.getInstalledAddons();
      const hasCinemeta = installed.some(
        (a) => a.manifest?.id === 'com.linvo.cinemeta' || a.transportUrl.includes('cinemeta')
      );
      const hasTorrentio = installed.some(
        (a) => a.manifest?.id === 'com.stremio.torrentio.addon' || a.transportUrl.includes('torrentio')
      );
      const hasMediaFusion = installed.some(
        (a) => a.manifest?.id === 'org.elfhosted.mediafusion' || a.transportUrl.includes('mediafusion')
      );

      await Promise.all([
        !hasCinemeta ? addonService.installAddon('https://v3-cinemeta.strem.io/manifest.json', true).catch(() => {}) : Promise.resolve(),
        !hasTorrentio ? addonService.installAddon('https://torrentio.strem.fun/manifest.json', true).catch(() => {}) : Promise.resolve(),
        !hasMediaFusion ? addonService.installAddon('https://mediafusion.elfhosted.com/manifest.json', true).catch(() => {}) : Promise.resolve(),
      ]);

      const LANG_ISO: Record<Language, string> = {
        tamil: 'ta',
        english: 'en',
        hindi: 'hi',
        telugu: 'te',
        malayalam: 'ml',
        kannada: 'kn',
      };
      const langLabel = targetLang.charAt(0).toUpperCase() + targetLang.slice(1);
      const iso = LANG_ISO[targetLang] || 'ta';

      // Fetch language-specific Movies & Series via TMDB (played via Torrentio/MediaFusion addons)
      const [tmdbMoviesRes, tmdbSeriesRes] = await Promise.all([
        tmdbService.discoverByLanguage(iso, 'movie', 1).catch(() => ({ items: [], totalPages: 1 })),
        tmdbService.discoverByLanguage(iso, 'tv', 1).catch(() => ({ items: [], totalPages: 1 })),
      ]);

      const mapTmdb = (items: any[], mediaType: 'movie' | 'series'): GroupedItem[] =>
        items.slice(0, 15).map((item) => {
          const syntheticId = `tmdb-${mediaType}-${item.id}`;
          const torrentItem: TorrentItem = {
            guid: syntheticId,
            groupid: syntheticId,
            title: item.title,
            magnetUrl: '',
            infoHash: '',
            poster: item.posterUrl,
            language: langLabel,
            name: item.title,
            year: item.year,
            publishDate: item.year ? `${item.year}-01-01` : '',
          };
          return {
            guid: syntheticId,
            groupid: syntheticId,
            name: item.title,
            year: item.year,
            type: mediaType,
            items: [torrentItem],
          } as GroupedItem;
        });

      const nextSections: {
        id: string;
        title: string;
        type: 'movie' | 'series';
        groups: GroupedItem[];
        loadPage?: (page: number) => Promise<{ items: GroupedItem[]; totalPages: number }>;
      }[] = [];
      if (tmdbMoviesRes.items.length > 0) {
        nextSections.push({
          id: `tmdb-movies-${iso}`,
          title: `Popular ${langLabel} Movies`,
          type: 'movie',
          groups: mapTmdb(tmdbMoviesRes.items, 'movie'),
          loadPage: async (page: number) => {
            const res = await tmdbService.discoverByLanguage(iso, 'movie', page);
            return { items: mapTmdb(res.items, 'movie'), totalPages: res.totalPages };
          },
        });
      }
      if (tmdbSeriesRes.items.length > 0) {
        nextSections.push({
          id: `tmdb-series-${iso}`,
          title: `Popular ${langLabel} Series`,
          type: 'series',
          groups: mapTmdb(tmdbSeriesRes.items, 'series'),
          loadPage: async (page: number) => {
            const res = await tmdbService.discoverByLanguage(iso, 'tv', page);
            return { items: mapTmdb(res.items, 'series'), totalPages: res.totalPages };
          },
        });
      }

      // Also load enabled Stremio addon catalogs (Cinemeta / configured MediaFusion / etc.)
      const enabled = addonService.getEnabledAddons();
      const catalogs = addonService.getAvailableCatalogs();
      const langRegex = new RegExp(targetLang, 'i');
      const langMatches = catalogs.filter(
        (cat) => langRegex.test(cat.catalogName) || langRegex.test(cat.catalogId)
      );
      const topCatalogs = catalogs.filter(
        (cat) => !langMatches.includes(cat) && (cat.catalogId === 'top' || /popular|trending/i.test(cat.catalogName))
      );
      const chosen = [...langMatches, ...topCatalogs].slice(0, 2);

      const addonLoaded = await Promise.all(
        chosen.map(async (cat) => {
          const addon = enabled.find((a) => a.transportUrl === cat.transportUrl);
          if (!addon) return null;
          const metas = await addonService
            .fetchCatalogMetas(addon, cat.type, cat.catalogId, 0)
            .catch(() => []);
          if (!metas || metas.length === 0) return null;
          const groups = metas.slice(0, 15).map((m) => addonService.metaToGroupedItem(m, cat.addonName));
          const typeLabel = cat.type === 'series' ? 'Series' : 'Movies';
          const nameHasType = /movie|series|show|tv/i.test(cat.catalogName);
          const displayTitle = nameHasType
            ? `${cat.addonName}: ${cat.catalogName}`
            : `${cat.addonName}: ${cat.catalogName} ${typeLabel}`;
          return {
            id: `${cat.addonId}-${cat.type}-${cat.catalogId}`,
            title: displayTitle,
            type: (cat.type === 'series' ? 'series' : 'movie') as 'movie' | 'series',
            groups,
            loadPage: async (page: number) => {
              const pageMetas = await addonService.fetchCatalogMetas(addon, cat.type, cat.catalogId, (page - 1) * 20);
              const pageGroups = (pageMetas || []).map((m) => addonService.metaToGroupedItem(m, cat.addonName));
              return { items: pageGroups, totalPages: pageMetas && pageMetas.length >= 20 ? page + 1 : page };
            },
          };
        })
      );

      for (const sec of addonLoaded) {
        if (sec) nextSections.push(sec);
      }

      setAddonSections(nextSections);
    } catch (e) {
      console.warn('[HomeScreen] Failed to load addon catalogs:', e);
    } finally {
      setAddonLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAddonSections(language);
  }, [language, loadAddonSections]);

  useEffect(() => {
    return addonService.subscribe(() => {
      loadAddonSections(language);
    });
  }, [language, loadAddonSections]);

  const handleRefresh = useCallback(async () => {
    setDomainModalDismissed(false);
    setRefreshing(true);
    refresh();
    refreshRecent();
    loadAddonSections(language);
    setTimeout(() => setRefreshing(false), 1500);
  }, [refresh, refreshRecent, loadAddonSections, language]);

  const handleLanguageChange = useCallback(async (newLanguage: Language) => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    setLanguage(newLanguage);
  }, []);

  const handleCarouselItemPress = useCallback((item: any) => {
    router.push({
      pathname: '/torrent/details',
      params: {
        guid: item.guid,
        groupid: item.groupid,
        title: item.title,
        magnetUrl: item.magnetUrl,
        infoHash: item.infoHash,
        poster: item.posterUrl,
        type: item.type,
        publishDate: item.publishDate,
        year:
          item.year ||
          (item.publishDate ? new Date(item.publishDate).getFullYear().toString() : undefined),
        allItems: JSON.stringify(item.allItems),
      },
    });
  }, []);

  const handleSeeAll = useCallback((cat: Category, catTitle: string, catLang: Language) => {
    setActiveCategory({ category: cat, title: catTitle, language: catLang });
  }, []);

  const handleBackToCatalog = useCallback(() => {
    setActiveCategory(null);
    router.setParams({ category: '', title: '', language: '' });
  }, []);

  const recentSlice = useMemo(() => recentGroups.slice(0, 10), [recentGroups]);

  const renderSectionItem = useCallback(
    ({ item }: { item: CatalogSection }) => (
      <PosterList
        groups={item.groups}
        title={item.label}
        type={item.type}
        language={language}
        category={item.category}
        onSeeAll={handleSeeAll}
      />
    ),
    [language, handleSeeAll]
  );

  const listHeader = useMemo(
    () => (
      <View>
        <View
          pointerEvents="none"
          style={[styles.topUserHeader, { paddingTop: Math.max(insets.top, 12) + 4 }]}
        >
          <LinearGradient
            pointerEvents="none"
            colors={['rgba(0, 0, 0, 0.92)', 'rgba(0, 0, 0, 0.65)', 'rgba(0, 0, 0, 0.25)', 'transparent']}
            locations={[0, 0.45, 0.78, 1]}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.topHeaderLeftCol}>
            <Image
              source={require('@/assets/images/vplex_logo_light_text.png')}
              style={styles.topLeftLogo}
              resizeMode="contain"
            />
            {Boolean(userProfile.username) && (
              <View style={styles.topGreetingRow}>
                <View style={[styles.topGreetingDot, { backgroundColor: theme.primary }]} />
                <Text style={styles.topUserGreeting} numberOfLines={1}>
                  Hello, <Text style={styles.topUserNameBold}>{userProfile.username}</Text>
                </Text>
              </View>
            )}
          </View>
          {Boolean(userProfile.username) && (
            <Image
              source={require('@/assets/images/developer_profile.jpg')}
              style={[styles.topUserAvatarImg, { borderColor: '#FFB800' }]}
              resizeMode="cover"
            />
          )}
        </View>
        <PosterCarousel
          filter={language}
          onItemPress={handleCarouselItemPress}
          autoPlay={true}
          autoPlayInterval={6000}
        />

        <View style={styles.contentContainer}>
          {/* Error state */}
          {!loading && errors.length > 0 && sections.length === 0 && addonSections.length === 0 && (
            <View style={styles.errorContainer}>
              <Text style={styles.errorText}>Failed to load feed</Text>
              <TouchableOpacity style={styles.retryButton} onPress={refresh}>
                <Text style={styles.retryText}>Retry</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Recently Added section (First 10 movies + See All button) */}
          {recentSlice.length > 0 && (
            <PosterList
              groups={recentSlice}
              title="Recently Added"
              type="movie"
              language={language}
              category="recentlyadded"
              loading={recentLoading}
              onSeeAll={handleSeeAll}
            />
          )}
        </View>
      </View>
    ),
    [
      language,
      handleCarouselItemPress,
      loading,
      errors.length,
      sections.length,
      refresh,
      recentSlice,
      recentLoading,
      addonSections.length,
      handleSeeAll,
      userProfile.username,
      insets.top,
      theme.primary,
    ]
  );

  // ── Render Paginated Category Screen (Maintains bottom navigation bar!) ──
  if (activeCategory) {
    return (
      <View style={styles.container}>
        <StatusBar />
        <BlurGradientBackground colors={['#08080A', '#08080A']} />
        <PaginatedCategoryView
          category={activeCategory.category}
          title={activeCategory.title}
          language={activeCategory.language}
          onBack={handleBackToCatalog}
          initialGroups={activeCategory.initialGroups}
          customLoadPage={activeCategory.customLoadPage}
        />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar />
      <BlurGradientBackground colors={['#08080A', '#08080A']} />

      <FlatList
        data={sections}
        renderItem={renderSectionItem}
        keyExtractor={(item) => `${language}-${item.category}`}
        ListHeaderComponent={listHeader}
        ListFooterComponent={
          <View>
            {addonSections.map((sec) => (
              <PosterList
                key={`addon-${language}-${sec.id}`}
                groups={sec.groups}
                title={sec.title}
                type={sec.type}
                language={language}
                category={sec.type === 'series' ? 'series' : 'recentlyadded'}
                onSeeAll={(cat, catTitle, catLang) =>
                  setActiveCategory({
                    category: cat,
                    title: catTitle,
                    language: catLang,
                    initialGroups: sec.groups,
                    customLoadPage: sec.loadPage,
                  })
                }
              />
            ))}
            <BottomSpacing space={100} />
          </View>
        }
        showsVerticalScrollIndicator={false}
        initialNumToRender={2}
        maxToRenderPerBatch={2}
        windowSize={5}
        removeClippedSubviews={Platform.OS === 'android'}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={theme.primary}
            colors={[theme.primary]}
          />
        }
      />
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: { flex: 1 },
  topUserHeader: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 18,
    paddingBottom: 28,
    backgroundColor: 'transparent',
  },
  topHeaderLeftCol: {
    flex: 1,
    alignItems: 'flex-start',
    gap: 4,
  },
  topLeftLogo: {
    width: 84,
    height: 28,
  },
  topGreetingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 2,
  },
  topGreetingDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  topUserGreeting: {
    fontSize: 13.5,
    fontWeight: '500',
    color: 'rgba(255, 255, 255, 0.78)',
    lineHeight: 18,
    textShadowColor: 'rgba(0, 0, 0, 0.85)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  topUserNameBold: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.1,
  },
  topUserAvatarImg: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 2,
  },
  filtersContainer: { paddingVertical: 6, paddingHorizontal: 5 },
  filterRow: { paddingHorizontal: 10, gap: 15 },
  filterButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 20,
    backgroundColor: '#1a1a1a',
    borderWidth: 1,
    borderColor: '#2a2a2a',
  },
  filterButtonActive: { backgroundColor: '#ffffff', borderColor: '#ffffff' },
  filterIcon: { marginRight: 6 },
  filterButtonText: {
    fontSize: 15,
    color: '#8E8E93',
    fontWeight: '600',
    letterSpacing: -0.2,
  },
  filterButtonTextActive: { color: '#000000', fontWeight: '700' },
  contentContainer: { marginTop: 6 },
  loadingContainer: {
    alignItems: 'center',
    paddingVertical: 60,
    gap: 12,
  },
  loadingText: { color: '#8E8E93', fontSize: 14 },
  errorContainer: {
    alignItems: 'center',
    paddingVertical: 60,
    gap: 16,
  },
  errorText: { color: '#ff4444', fontSize: 15 },
  retryButton: {
    backgroundColor: '#1a1a1a',
    paddingVertical: 10,
    paddingHorizontal: 24,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#2a2a2a',
  },
  retryText: { color: '#fff', fontWeight: '600' },
  errorActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  domainModalCard: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: '#13131A',
    borderWidth: 1,
    borderRadius: 24,
    padding: 22,
    alignItems: 'center',
  },
  domainModalIconBox: {
    width: 54,
    height: 54,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  domainModalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#ffffff',
    textAlign: 'center',
    marginBottom: 8,
  },
  domainModalSubtitle: {
    fontSize: 13,
    color: '#8E8E93',
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 16,
  },
  detectProgressBox: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 14,
  },
  detectProgressText: {
    flex: 1,
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '500',
  },
  detectErrorText: {
    color: '#ff453a',
    fontSize: 12.5,
    textAlign: 'center',
    marginBottom: 14,
    lineHeight: 17,
  },
  domainModalPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    height: 46,
    borderRadius: 14,
    marginBottom: 10,
  },
  domainModalPrimaryText: {
    color: '#ffffff',
    fontSize: 14.5,
    fontWeight: '700',
  },
  domainModalSecondaryRow: {
    flexDirection: 'row',
    width: '100%',
    gap: 10,
  },
  domainModalSecondaryBtn: {
    flex: 1,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
  },
  domainModalSecondaryText: {
    color: '#ffffff',
    fontSize: 12.5,
    fontWeight: '600',
  },
});
