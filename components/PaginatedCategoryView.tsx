import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  FlatList,
  StyleSheet,
  Image,
  Pressable,
  TouchableOpacity,
  useWindowDimensions,
  ActivityIndicator,
  Modal,
  TextInput,
  ScrollView,
  RefreshControl,
} from 'react-native';
import { router } from 'expo-router';
import { Text } from '@/components/Themed';
import {
  useTamilMVPaginated,
  getPaginationItems,
  cleanMovieTitle,
  GroupedItem,
  TorrentItem,
  Language,
  Category,
} from '@/hooks/useTamilMv';
import { tmdbService } from '@/services/TmdbService';
import { SvgXml } from 'react-native-svg';
import { DefaultPosterImgXml } from '@/utils/Svg';
import * as Haptics from 'expo-haptics';
import { isHapticsSupported } from '@/utils/platform';
import BottomSpacing from '@/components/BottomSpacing';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/contexts/ThemeContext';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getBestItem(group: GroupedItem): TorrentItem {
  return group.items.find((i) => i.poster) ?? group.items[0];
}

// ─── Movie / Series Card Component ─────────────────────────────────────────────

const CategoryItemCard = ({
  group,
  category,
  cardWidth,
  posterHeight,
  onPress,
}: {
  group: GroupedItem;
  category: Category;
  cardWidth: number;
  posterHeight: number;
  onPress: (group: GroupedItem, posterUrl: string | null) => void;
}) => {
  const [imgError, setImgError] = useState(false);
  const best = getBestItem(group);
  const [posterUri, setPosterUri] = useState<string | null>(best?.poster || null);
  const releasesCount = group.items.length;
  const type = category === 'series' ? 'series' : 'movie';

  const cleanedTitle = useMemo(() => {
    return cleanMovieTitle(group.name ?? best?.title ?? '');
  }, [group.name, best?.title]);

  useEffect(() => {
    if (best?.poster) {
      setPosterUri(best.poster);
      return;
    }

    let isMounted = true;
    tmdbService
      .getMovieFullInfo(group.name || '', group.year || undefined, type)
      .then((info) => {
        if (isMounted && info?.posterUrl) {
          setPosterUri(info.posterUrl);
        }
      })
      .catch(() => {});

    return () => {
      isMounted = false;
    };
  }, [best?.poster, group.name, group.year, type]);

  return (
    <Pressable
      style={({ pressed }) => [
        styles.cardContainer,
        { width: cardWidth, opacity: pressed ? 0.75 : 1 },
      ]}
      onPress={() => onPress(group, posterUri)}
    >
      <View style={[styles.posterWrap, { width: cardWidth, height: posterHeight }]}>
        {posterUri && !imgError ? (
          <Image
            source={{ uri: posterUri }}
            onError={() => setImgError(true)}
            style={styles.posterImage}
            resizeMode="cover"
          />
        ) : (
          <View style={[styles.posterImage, styles.posterFallback]}>
            <SvgXml
              xml={DefaultPosterImgXml}
              width={cardWidth * 0.5}
              height={posterHeight * 0.4}
            />
          </View>
        )}
      </View>
    </Pressable>
  );
};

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
            <Ionicons name="search-outline" size={13} color="#8E8E93" style={{ marginRight: 4 }} />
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
          {pages.map((item, index) => {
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
            <TouchableOpacity style={[styles.modalGoBtn, { backgroundColor: theme.primary }]} onPress={handleConfirm}>
              <Text style={styles.modalGoText}>Go</Text>
            </TouchableOpacity>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
};

// ─── Main Component ───────────────────────────────────────────────────────────

export interface PaginatedCategoryViewProps {
  language: Language;
  category: Category;
  title: string;
  onBack?: () => void;
  initialGroups?: GroupedItem[];
  customLoadPage?: (page: number) => Promise<{ items: GroupedItem[]; totalPages: number }>;
}

export default function PaginatedCategoryView({
  language,
  category,
  title,
  onBack,
  initialGroups,
  customLoadPage,
}: PaginatedCategoryViewProps) {
  const { theme } = useTheme();
  const tamilMv = useTamilMVPaginated(language, category, 1);

  const [customItems, setCustomItems] = useState<GroupedItem[]>(initialGroups || []);
  const [customPage, setCustomPage] = useState(1);
  const [customTotalPages, setCustomTotalPages] = useState(1);
  const [customLoading, setCustomLoading] = useState(false);
  const [customError, setCustomError] = useState<string | null>(null);

  const loadCustom = useCallback(
    async (page: number) => {
      if (!customLoadPage) return;
      setCustomLoading(true);
      setCustomError(null);
      try {
        const res = await customLoadPage(page);
        setCustomItems(res.items || []);
        setCustomTotalPages(Math.max(1, res.totalPages || 1));
        setCustomPage(page);
      } catch (err: any) {
        setCustomError(err?.message || 'Failed to load items');
      } finally {
        setCustomLoading(false);
      }
    },
    [customLoadPage]
  );

  useEffect(() => {
    if (customLoadPage) {
      loadCustom(1);
    }
  }, [customLoadPage, loadCustom]);

  const items = customLoadPage ? customItems : tamilMv.items;
  const currentPage = customLoadPage ? customPage : tamilMv.currentPage;
  const totalPages = customLoadPage ? customTotalPages : tamilMv.totalPages;
  const loading = customLoadPage ? customLoading : tamilMv.loading;
  const error = customLoadPage ? customError : tamilMv.error;
  const goToPage = customLoadPage ? loadCustom : tamilMv.goToPage;
  const refresh = customLoadPage ? () => loadCustom(customPage) : tamilMv.refresh;

  const [jumpModalVisible, setJumpModalVisible] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const flatListRef = useRef<FlatList>(null);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter((g) => {
      const name = (g.name || '').toLowerCase();
      const year = (g.year || '').toString().toLowerCase();
      const itemMatch = g.items?.some((i) => (i.title || '').toLowerCase().includes(q));
      return name.includes(q) || year.includes(q) || itemMatch;
    });
  }, [items, searchQuery]);

  const { width } = useWindowDimensions();
  const numColumns = 3;
  const spacing = 12;
  const horizontalPadding = 15;
  const itemWidth =
    (width - horizontalPadding * 2 - spacing * (numColumns - 1)) / numColumns;
  const posterHeight = itemWidth * 1.5;

  const handlePageChange = useCallback(
    (page: number) => {
      goToPage(page);
      flatListRef.current?.scrollToOffset({ offset: 0, animated: true });
    },
    [goToPage]
  );

  const handlePressCard = useCallback(
    async (group: GroupedItem, posterUrl: string | null) => {
      if (await isHapticsSupported()) {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      }
      const best = getBestItem(group);
      const type = category === 'series' ? 'series' : 'movie';
      router.push({
        pathname: '/torrent/details',
        params: {
          guid: best.guid,
          groupid: best.groupid,
          topicUrl: best.guid,
          title: group.name ?? best.title,
          magnetUrl: best.magnetUrl,
          infoHash: best.infoHash,
          poster: posterUrl || best.poster || '',
          year: group.year || (best.publishDate ? new Date(best.publishDate).getFullYear().toString() : ''),
          type,
          publishDate: best.publishDate,
          allItems: JSON.stringify(group.items),
        },
      });
    },
    [category]
  );

  const handleBackPress = async () => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    if (onBack) {
      onBack();
    } else {
      router.back();
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      {/* Top Header Bar with Back Button */}
      <View style={styles.headerBar}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={handleBackPress}
          activeOpacity={0.7}
        >
          <Ionicons name="chevron-back" size={24} color="#ffffff" />
          <Text style={styles.backButtonText}>Home</Text>
        </TouchableOpacity>

        <View style={styles.headerMetaRow}>
          <View style={[styles.headerBadge, { backgroundColor: theme.iconBg, borderColor: theme.cardBorder }]}>
            <Text style={[styles.headerBadgeText, { color: theme.primaryLight || theme.primary }]}>
              PAGE {currentPage} OF {totalPages}
            </Text>
          </View>
          <TouchableOpacity
            style={[
              styles.headerSearchBtn,
              {
                backgroundColor: searchOpen ? theme.primary : 'rgba(255, 255, 255, 0.08)',
                borderColor: searchOpen ? theme.primary : 'rgba(255, 255, 255, 0.14)',
              },
            ]}
            onPress={() => {
              if (searchOpen) {
                setSearchQuery('');
                setSearchOpen(false);
              } else {
                setSearchOpen(true);
              }
            }}
            activeOpacity={0.75}
            accessibilityLabel={searchOpen ? 'Close search' : 'Search category'}
          >
            <Ionicons name={searchOpen ? 'close' : 'search-outline'} size={17} color="#ffffff" />
          </TouchableOpacity>
        </View>
      </View>

      {searchOpen && (
        <View style={styles.inlineSearchWrap}>
          <View style={[styles.inlineSearchBox, { borderColor: searchQuery ? theme.primary : 'rgba(255, 255, 255, 0.14)' }]}>
            <Ionicons name="search-outline" size={17} color="#8E8E93" style={{ marginRight: 8 }} />
            <TextInput
              autoFocus
              style={styles.inlineSearchInput}
              placeholder={`Filter ${title}...`}
              placeholderTextColor="#6E6E73"
              value={searchQuery}
              onChangeText={setSearchQuery}
              returnKeyType="search"
              autoCorrect={false}
              autoCapitalize="none"
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => setSearchQuery('')} hitSlop={8}>
                <Ionicons name="close-circle" size={18} color="#8E8E93" />
              </TouchableOpacity>
            )}
          </View>
        </View>
      )}

      {loading && items.length === 0 ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={theme.primary} />
          <Text style={styles.loadingText}>Loading {title} (Page {currentPage})…</Text>
        </View>
      ) : error && items.length === 0 ? (
        <View style={styles.centered}>
          <Ionicons name="alert-circle-outline" size={48} color="#ff4444" />
          <Text style={styles.errorText}>{error}</Text>
          <Pressable style={styles.retryButton} onPress={refresh}>
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          ref={flatListRef}
          data={filteredItems}
          keyExtractor={(item, index) => `${item.name}-${currentPage}-${index}`}
          numColumns={numColumns}
          contentContainerStyle={styles.listContent}
          columnWrapperStyle={styles.row}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={loading}
              onRefresh={refresh}
              tintColor={theme.primary}
              colors={[theme.primary]}
            />
          }
          ListHeaderComponent={
            <View style={styles.headerTitleWrap}>
              <Text style={styles.screenTitle}>{title}</Text>
              {filteredItems.length > 0 && (
                <Text style={styles.headerCountText}>
                  {filteredItems.length} titles available
                </Text>
              )}
            </View>
          }
          renderItem={({ item }) => (
            <CategoryItemCard
              group={item}
              category={category}
              cardWidth={itemWidth}
              posterHeight={posterHeight}
              onPress={handlePressCard}
            />
          )}
          ListFooterComponent={
            <View>
              {totalPages > 0 && (
                <PaginationControls
                  currentPage={currentPage}
                  totalPages={totalPages}
                  onPageChange={handlePageChange}
                  onOpenJumpModal={() => setJumpModalVisible(true)}
                />
              )}
              {/* Extra spacing to stay comfortably above the native bottom tab bar */}
              <BottomSpacing space={90} />
            </View>
          }
        />
      )}

      <JumpModal
        visible={jumpModalVisible}
        onClose={() => setJumpModalVisible(false)}
        totalPages={totalPages}
        onJump={handlePageChange}
      />
    </SafeAreaView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#0a0a0a',
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 6,
    paddingRight: 12,
  },
  backButtonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '600',
  },
  headerTitleWrap: {
    marginBottom: 16,
    paddingHorizontal: 2,
  },
  screenTitle: {
    fontSize: 26,
    fontWeight: '700',
    color: '#ffffff',
    letterSpacing: -0.5,
    marginBottom: 4,
  },
  headerMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerSearchBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineSearchWrap: {
    paddingHorizontal: 15,
    paddingTop: 8,
    paddingBottom: 4,
  },
  inlineSearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderRadius: 12,
    borderWidth: 1,
    height: 42,
    paddingHorizontal: 12,
  },
  inlineSearchInput: {
    flex: 1,
    color: '#ffffff',
    fontSize: 14,
    paddingVertical: 0,
  },
  headerBadge: {
    backgroundColor: 'rgba(83, 90, 255, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(83, 90, 255, 0.45)',
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 6,
  },
  headerBadgeText: {
    color: '#7b82ff',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  headerCountText: {
    color: '#8E8E93',
    fontSize: 12,
    fontWeight: '500',
  },
  listContent: {
    paddingHorizontal: 15,
    paddingTop: 12,
    paddingBottom: 24,
  },
  row: {
    gap: 12,
    marginBottom: 14,
  },

  // ─── Card Styles ─────────────────────────────────────────────────────────────
  cardContainer: {
    marginBottom: 6,
  },
  posterWrap: {
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#141414',
    position: 'relative',
  },
  posterImage: {
    width: '100%',
    height: '100%',
  },
  posterFallback: {
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#161618',
  },
  topBadgesRow: {
    position: 'absolute',
    top: 6,
    left: 6,
    right: 6,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    pointerEvents: 'none',
  },
  yearBadge: {
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderWidth: 0.5,
    borderColor: 'rgba(255, 255, 255, 0.2)',
  },
  yearBadgeText: {
    color: '#ffffff',
    fontSize: 10,
    fontWeight: '700',
  },
  langBadge: {
    backgroundColor: 'rgba(83, 90, 255, 0.85)',
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 2,
  },
  langBadgeText: {
    color: '#ffffff',
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  releaseBadge: {
    position: 'absolute',
    bottom: 6,
    right: 6,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 2,
  },
  releaseBadgeText: {
    color: '#b0b0b5',
    fontSize: 10,
    fontWeight: '500',
  },
  cardTitle: {
    marginTop: 8,
    fontSize: 13,
    fontWeight: '600',
    color: '#ffffff',
    letterSpacing: -0.2,
    lineHeight: 18,
  },
  cardYear: {
    marginTop: 2,
    fontSize: 11,
    color: '#8E8E93',
    fontWeight: '500',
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
    color: '#ffffff',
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
  pageBtnActive: {
    backgroundColor: '#535aff',
    borderColor: '#535aff',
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

  // ─── Modal Styles ────────────────────────────────────────────────────────────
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
    backgroundColor: '#535aff',
  },
  modalGoText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 14,
  },

  // ─── Status Views ────────────────────────────────────────────────────────────
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#0a0a0a',
    gap: 14,
    paddingHorizontal: 24,
  },
  loadingText: {
    color: '#8E8E93',
    fontSize: 14,
  },
  errorText: {
    color: '#ff4444',
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 22,
  },
  retryButton: {
    marginTop: 8,
    backgroundColor: '#1c1c1e',
    paddingVertical: 10,
    paddingHorizontal: 28,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#2c2c2e',
  },
  retryText: {
    color: '#fff',
    fontWeight: '600',
    fontSize: 14,
  },
});
