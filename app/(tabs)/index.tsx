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
} from 'react-native';
import { StatusBar, Text } from '@/components/Themed';
import PosterList from '@/components/PosterList';
import BottomSpacing from '@/components/BottomSpacing';
import PosterCarousel from '@/components/PosterCarousel';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { isHapticsSupported } from '@/utils/platform';
import BlurGradientBackground from '@/components/BlurGradientBackground';
import { useTheme } from '@/contexts/ThemeContext';
import {
  useTamilMVCatalog,
  useTamilMVRecentlyAdded,
  Language,
  CatalogSection,
  Category,
  CATEGORY_LABELS,
  autoDetectTamilMVDomain,
} from '@/hooks/useTamilMv';
import PaginatedCategoryView from '@/components/PaginatedCategoryView';
import ManualDomainBrowserModal from '@/components/ManualDomainBrowserModal';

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
  const [language, setLanguage] = useState<Language>('tamil');
  const [activeCategory, setActiveCategory] = useState<{
    category: Category;
    title: string;
    language: Language;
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

  useEffect(() => {
    if (!loading && !recentLoading && errors.length > 0 && sections.length === 0 && recentGroups.length === 0 && !domainModalDismissed) {
      setDetectErrorText(null);
      setDomainModalVisible(true);
    }
  }, [loading, recentLoading, errors.length, sections.length, recentGroups.length, domainModalDismissed]);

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

  const handleRefresh = useCallback(async () => {
    setDomainModalDismissed(false);
    setRefreshing(true);
    refresh();
    refreshRecent();
    setTimeout(() => setRefreshing(false), 1500);
  }, [refresh, refreshRecent]);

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

  const renderFilterItem = useCallback(
    ({ item }: { item: FilterItem }) => {
      const isSelected = language === item.key;
      return (
        <TouchableOpacity
          style={[styles.filterButton, isSelected && styles.filterButtonActive]}
          onPress={() => handleLanguageChange(item.key)}
          activeOpacity={0.7}
        >
          <Ionicons
            name={item.icon as any}
            size={18}
            color={isSelected ? '#000000' : '#8E8E93'}
            style={styles.filterIcon}
          />
          <Text style={[styles.filterButtonText, isSelected && styles.filterButtonTextActive]}>
            {item.label}
          </Text>
        </TouchableOpacity>
      );
    },
    [language, handleLanguageChange]
  );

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
        <PosterCarousel
          filter={language}
          onItemPress={handleCarouselItemPress}
          autoPlay={true}
          autoPlayInterval={6000}
        />

        <View style={styles.contentContainer}>
          {/* Language filter pills */}
          <View style={styles.filtersContainer}>
            <FlatList
              data={LANGUAGE_FILTERS}
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterRow}
              keyExtractor={(item) => item.key}
              renderItem={renderFilterItem}
            />
          </View>

          {/* Loading state */}
          {loading && (
            <View style={styles.loadingContainer}>
              <ActivityIndicator color={theme.primary} size="large" />
              <Text style={styles.loadingText}>Loading content…</Text>
            </View>
          )}

          {/* Error state */}
          {!loading && errors.length > 0 && sections.length === 0 && (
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
      renderFilterItem,
      loading,
      theme.primary,
      errors.length,
      sections.length,
      refresh,
      recentSlice,
      recentLoading,
      handleSeeAll,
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
        ListFooterComponent={<BottomSpacing space={100} />}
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
