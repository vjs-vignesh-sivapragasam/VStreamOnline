import React, { useRef, useMemo, useState, useEffect, useCallback } from 'react';
import {
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  Pressable,
  TouchableOpacity,
  Platform,
  ActivityIndicator,
  Modal,
  FlatList,
  Image,
  Linking,
  ToastAndroid,
  Share,
  Animated,
  Alert,
} from 'react-native';
import { Paths, Directory, File } from 'expo-file-system';
import { useLocalSearchParams, router, Stack } from 'expo-router';
import { StatusBar, Text, View } from '../../components/Themed';
import BottomSpacing from '@/components/BottomSpacing';
import * as Haptics from 'expo-haptics';
import * as Clipboard from 'expo-clipboard';
import { isHapticsSupported, showAlert } from '@/utils/platform';
import { Ionicons } from '@expo/vector-icons';
import {
  TorrentItem,
  fetchTamilMVTopicMagnets,
  searchTamilMV,
  cleanTopicTitle,
  Language,
  getTamilMVBaseUrl,
} from '@/hooks/useTamilMv';
import { StreamingServerClient, TorrentFile, resolveStreamingServerClient } from '@/clients/stremio';
import { StorageKeys, storageService } from '@/utils/StorageService';
import { downloadService, DownloadItem } from '@/services/DownloadService';
import { myListService } from '@/services/MyListService';
import { tmdbService, TmdbDetails, TmdbEpisode, TmdbSeason, detectLanguageCode, cleanMovieQuery } from '@/services/TmdbService';
import { useYouTubePlayer } from '@/contexts/YouTubePlayerContext';
import { youTubeService } from '@/services/YouTubeService';
import { DEFAULT_TRACKERS } from '@/clients/stremio';
import { externalPlayerService } from '@/utils/ExternalPlayerService';
import { ensureEmbeddedServerRunning } from '@/utils/StremioServerManager';
import { addonService, StremioStream } from '@/services/AddonService';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/contexts/ThemeContext';

// ─── Helpers ──────────────────────────────────────────────────────────────────
function extractQualityTag(title: string): string | null {
  const match = title.match(/\b(2160p|1080p|720p|4K)[^)]*?(WEB-?DL|BluRay|WEBRip|HDTV|PreDVD|x265|x264|HEVC|AVC)?/i);
  if (!match) return null;
  return [match[1], match[2]].filter(Boolean).join(' ');
}

function cleanTorrentTitle(title: string): string {
  if (!title) return '';
  return title
    .replace(/^(?:https?:\/\/)?(?:www\.)?[^\s-]+\.[a-z]{2,10}\s*[-_:]\s*/i, '')
    .replace(/^[a-z0-9\.-]+\.[a-z]{2,6}\s*[-_:]\s*/i, '')
    .trim();
}

function getMovieSearchTitle(title: string): string {
  if (!title) return '';
  return cleanTopicTitle(title).name;
}

function cleanTitle(title: string): string {
  return cleanTorrentTitle(title);
}

function formatFileSize(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(2)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  return `${(bytes / 1e3).toFixed(0)} KB`;
}

const KNOWN_LANGUAGES: { name: string; regex: RegExp }[] = [
  { name: 'Tamil', regex: /\b(tamil|tam)\b/i },
  { name: 'English', regex: /\b(english|eng)\b/i },
  { name: 'Telugu', regex: /\b(telugu|tel)\b/i },
  { name: 'Hindi', regex: /\b(hindi|hin)\b/i },
  { name: 'Malayalam', regex: /\b(malayalam|mal)\b/i },
  { name: 'Kannada', regex: /\b(kannada|kan)\b/i },
  { name: 'Korean', regex: /\b(korean|kor)\b/i },
  { name: 'Japanese', regex: /\b(japanese|jap)\b/i },
  { name: 'Chinese', regex: /\b(chinese|chi)\b/i },
  { name: 'Spanish', regex: /\b(spanish|spa)\b/i },
  { name: 'French', regex: /\b(french|fre)\b/i },
  { name: 'German', regex: /\b(german|ger)\b/i },
];

function extractLanguagesFromText(text: string): string[] {
  if (!text) return [];
  const matches: { name: string; index: number }[] = [];

  // 1. Look inside square brackets [ ... ] or parentheses ( ... ) where audio languages are listed
  const bracketMatches = Array.from(text.matchAll(/[\[\(]([^\]\)]+)[\]\)]/g));
  const bracketText = bracketMatches.map((m) => m[1]).join(' ');
  const target = bracketText.length > 0 ? bracketText : text;

  for (const lang of KNOWN_LANGUAGES) {
    const idx = target.search(lang.regex);
    if (idx !== -1) {
      matches.push({ name: lang.name, index: idx });
    }
  }

  // 2. Fallback to searching the whole title if bracket text didn't match languages
  if (matches.length === 0 && target !== text) {
    for (const lang of KNOWN_LANGUAGES) {
      const idx = text.search(lang.regex);
      if (idx !== -1) {
        matches.push({ name: lang.name, index: idx });
      }
    }
  }

  matches.sort((a, b) => a.index - b.index);
  return matches.map((m) => m.name);
}

function getAllMovieLanguages(
  topicTitle: string,
  items: TorrentItem[],
  tmdbLanguages?: string,
  fallbackLang: string = 'Tamil'
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();

  const add = (lang: string) => {
    if (!lang) return;
    const key = lang.trim().toLowerCase();
    if (key && !seen.has(key)) {
      seen.add(key);
      const formatted = lang.trim().charAt(0).toUpperCase() + lang.trim().slice(1);
      result.push(formatted);
    }
  };

  // 1. Extract from topic title
  extractLanguagesFromText(topicTitle).forEach(add);

  // 2. Extract from variant torrent item titles & language tags
  if (items && items.length > 0) {
    for (const it of items) {
      if (it.title) {
        extractLanguagesFromText(it.title).forEach(add);
      }
      if (it.language) {
        const normalized = it.language.charAt(0).toUpperCase() + it.language.slice(1).toLowerCase();
        if (['Tamil', 'Telugu', 'Hindi', 'Malayalam', 'Kannada', 'English'].includes(normalized)) {
          add(normalized);
        }
      }
    }
  }

  // 3. Extract from TMDB languages
  if (tmdbLanguages) {
    const list = tmdbLanguages.split(',').map((s) => s.trim()).filter(Boolean);
    for (const t of list) {
      const match = KNOWN_LANGUAGES.find((k) => k.regex.test(t));
      if (match) add(match.name);
      else if (t.length > 0 && t.length < 25) add(t);
    }
  }

  // 4. Fallback if empty
  if (result.length === 0 && fallbackLang) {
    add(fallbackLang);
  }

  return result;
}

function getItemLanguages(item: TorrentItem, topicTitle?: string): string[] {
  const result: string[] = [];
  const seen = new Set<string>();

  const add = (lang: string) => {
    if (!lang) return;
    const formatted = lang.trim().charAt(0).toUpperCase() + lang.trim().slice(1).toLowerCase();
    const key = formatted.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(formatted);
    }
  };

  // 1. Extract from item title
  if (item.title) {
    extractLanguagesFromText(item.title).forEach(add);
  }
  // 2. Extract from item name
  if (item.name && item.name !== item.title) {
    extractLanguagesFromText(item.name).forEach(add);
  }

  // 3. If item mentions multi-audio or dual-audio, or has no specific languages,
  // check if topicTitle has languages
  const combinedText = `${item.title || ''} ${item.name || ''}`.toLowerCase();
  const isMultiOrDual = combinedText.includes('multi') || combinedText.includes('dual');

  if ((result.length === 0 || isMultiOrDual) && topicTitle) {
    extractLanguagesFromText(topicTitle).forEach(add);
  }

  // 4. Check item.language (only as a fallback if nothing detected yet)
  if (result.length === 0 && item.language) {
    const formatted = item.language.trim().charAt(0).toUpperCase() + item.language.trim().slice(1).toLowerCase();
    if (['Tamil', 'Telugu', 'Hindi', 'Malayalam', 'Kannada', 'English'].includes(formatted)) {
      add(formatted);
    }
  }

  return result;
}

function parseQualityMeta(title: string) {
  const is4K = /\b(4k|2160p|uhd)\b/i.test(title);
  const is1080p = /\b(1080p|fhd)\b/i.test(title);
  const is720p = /\b(720p|hd)\b/i.test(title);

  let resolution = '';
  if (is4K) resolution = '4K UHD';
  else if (is1080p) resolution = '1080p';
  else if (is720p) resolution = '720p';
  else {
    const resMatch = title.match(/\b(\d{3,4}p)\b/i);
    if (resMatch) resolution = resMatch[1];
  }

  const sizeMatch = title.match(/(\d+(?:\.\d+)?\s*(?:GB|MB))\b/i);
  const fileSize = sizeMatch ? sizeMatch[1].toUpperCase() : null;

  const audioMatch = title.match(/\b(DDP\s*5\.1|DD\+?\s*5\.1|Atmos|AAC(?:\s*2\.0)?|AC3|5\.1)\b/i);
  const audio = audioMatch ? audioMatch[1] : null;

  const codecMatch = title.match(/\b(HEVC|x265|x264|AVC|10bit|HDR10\+?|HDR)\b/i);
  const codec = codecMatch ? codecMatch[1].toUpperCase() : null;

  const languages = extractLanguagesFromText(title);

  return {
    is4K,
    is1080p,
    is720p,
    resolution,
    fileSize,
    audio,
    codec,
    languages,
  };
}

function getQualityScore(item: TorrentItem): { rank: number; sizeMB: number } {
  const text = `${item.title || ''} ${item.name || ''}`.toLowerCase();
  const meta = parseQualityMeta(item.title || item.name || '');

  let rank = 2; // Default 720p / HD
  if (meta.is4K || /\b(4k|2160p|uhd)\b/i.test(text)) {
    rank = 4;
  } else if (meta.is1080p || /\b(1080p|fhd)\b/i.test(text)) {
    rank = 3;
  } else if (meta.is720p || /\b(720p|hd)\b/i.test(text)) {
    rank = 2;
  } else if (/\b(480p|360p|240p|sd|predvd|cam|dvdrip|tc|ts)\b/i.test(text)) {
    rank = 1; // Lowest quality
  }

  // Parse file size in MB
  let sizeMB = 1000; // default 1GB
  if (meta.fileSize) {
    const m = meta.fileSize.match(/(\d+(?:\.\d+)?)\s*(GB|MB)/i);
    if (m) {
      const val = parseFloat(m[1]);
      sizeMB = m[2].toUpperCase() === 'GB' ? val * 1024 : val;
    }
  } else {
    const sizeMatch = text.match(/(\d+(?:\.\d+)?)\s*(gb|mb)/i);
    if (sizeMatch) {
      const val = parseFloat(sizeMatch[1]);
      sizeMB = sizeMatch[2].toUpperCase() === 'GB' ? val * 1024 : val;
    }
  }

  return { rank, sizeMB };
}

function extractSeedCount(item: TorrentItem): number | null {
  const text = `${item.title || ''} ${item.name || ''}`;
  const match = text.match(/(?:\uD83D\uDC64|seeds?:|seeders?:|\bS:)\s*(\d+)/iu);
  return match ? parseInt(match[1], 10) : null;
}

function pickLowestQualityItem(
  items: TorrentItem[],
  targetLang: string = 'Tamil',
  movieTitle?: string
): TorrentItem | null {
  const validItems = items.filter((i) => Boolean(i.infoHash || i.magnetUrl || (i as any).url));
  if (validItems.length === 0) return items[0] || null;

  // 1. Prefer items with healthy active seeders (avoid 0/low-seed dead torrents from Torrentio)
  const highSeeded = validItems.filter((i) => {
    const seeds = extractSeedCount(i);
    return seeds === null || seeds >= 20;
  });
  const wellSeeded = validItems.filter((i) => {
    const seeds = extractSeedCount(i);
    return seeds === null || seeds >= 5;
  });
  const anySeeded = validItems.filter((i) => {
    const seeds = extractSeedCount(i);
    return seeds === null || seeds > 0;
  });
  const seededPool =
    highSeeded.length > 0
      ? highSeeded
      : wellSeeded.length > 0
        ? wellSeeded
        : anySeeded.length > 0
          ? anySeeded
          : validItems;

  // 2. Filter for items matching targetLang (default 'Tamil')
  const langMatches = seededPool.filter((item) => {
    const langs = getItemLanguages(item, movieTitle);
    return langs.some((l) => l.toLowerCase() === targetLang.toLowerCase());
  });

  const candidatePool = langMatches.length > 0 ? [...langMatches] : [...seededPool];

  // 3. Sort candidatePool: prefer TamilMV/direct or well-seeded streams, then lowest quality & smallest size
  candidatePool.sort((a, b) => {
    const seedsA = extractSeedCount(a);
    const seedsB = extractSeedCount(b);
    if (seedsA !== null && seedsB !== null && (seedsA < 20 || seedsB < 20) && seedsA !== seedsB) {
      return seedsB - seedsA;
    }
    const scoreA = getQualityScore(a);
    const scoreB = getQualityScore(b);
    if (scoreA.rank !== scoreB.rank) {
      return scoreA.rank - scoreB.rank; // Lowest rank first (1 -> 2 -> 3 -> 4)
    }
    return scoreA.sizeMB - scoreB.sizeMB; // Smallest file size first
  });

  return candidatePool[0] || null;
}

const LANGUAGE_NAMES: Record<Language, string> = {
  tamil: 'Tamil',
  english: 'English',
  malayalam: 'Malayalam',
  hindi: 'Hindi',
  telugu: 'Telugu',
  kannada: 'Kannada',
};

// ─── Component ────────────────────────────────────────────────────────────────
const TorrentDetails = () => {
  const {
    title,
    poster,
    publishDate,
    year: paramYear,
    type,
    allItems: allItemsRaw,
    topicUrl,
    groupid,
    guid,
    imdbId,
  } = useLocalSearchParams<{
    title: string;
    poster: string;
    publishDate?: string;
    year?: string;
    type?: string;
    allItems?: string;
    topicUrl?: string;
    groupid?: string;
    guid?: string;
    imdbId?: string;
  }>();

  const { height, width } = useWindowDimensions();
  const isPortrait = height > width;
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<any>(null);
  const { theme } = useTheme();
  const { playVideo } = useYouTubePlayer();

  // ── TMDB State ──
  const [tmdbData, setTmdbData] = useState<TmdbDetails | null>(null);
  const [isTmdbLoading, setIsTmdbLoading] = useState(true);
  const [isOverviewExpanded, setIsOverviewExpanded] = useState(false);
  const backdropUri = tmdbData?.backdropUrl || poster;
  const [trailerThumbnailUri, setTrailerThumbnailUri] = useState<string | null>(null);

  useEffect(() => {
    if (tmdbData?.trailerKey) {
      setTrailerThumbnailUri(`https://img.youtube.com/vi/${tmdbData.trailerKey}/maxresdefault.jpg`);
    } else if (backdropUri) {
      setTrailerThumbnailUri(backdropUri);
    } else {
      setTrailerThumbnailUri(poster || null);
    }
  }, [tmdbData?.trailerKey, backdropUri, poster]);

  const handleTrailerThumbError = () => {
    if (backdropUri && trailerThumbnailUri !== backdropUri) {
      setTrailerThumbnailUri(backdropUri);
    } else if (tmdbData?.trailerKey && !trailerThumbnailUri?.includes('mqdefault')) {
      setTrailerThumbnailUri(`https://img.youtube.com/vi/${tmdbData.trailerKey}/mqdefault.jpg`);
    }
  };

  // Series Season & Episode State
  const [selectedSeason, setSelectedSeason] = useState(1);
  const [seasonEpisodes, setSeasonEpisodes] = useState<TmdbEpisode[]>([]);
  const [isLoadingEpisodes, setIsLoadingEpisodes] = useState(false);
  const [seasonModalVisible, setSeasonModalVisible] = useState(false);
  const [loadingEpisodeNumber, setLoadingEpisodeNumber] = useState<number | null>(null);

  // ── File picker & Download state ──
  const [loadingItem, setLoadingItem] = useState<string | null>(null);
  const [downloadingGuid, setDownloadingGuid] = useState<string | null>(null);
  const [copiedGuid, setCopiedGuid] = useState<string | null>(null);
  const [downloadingTorrentFileGuid, setDownloadingTorrentFileGuid] = useState<string | null>(null);
  const [activeDownloadsMap, setActiveDownloadsMap] = useState<Record<string, DownloadItem>>({});
  const [pickerFiles, setPickerFiles] = useState<TorrentFile[]>([]);
  const [pendingItem, setPendingItem] = useState<TorrentItem | null>(null);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [pickerMode, setPickerMode] = useState<'stream' | 'download'>('stream');
  const [qualityModalVisible, setQualityModalVisible] = useState(false);
  const [qualityModalMode, setQualityModalMode] = useState<'watch' | 'download'>('watch');

  // Fetch TMDB data for Cast, Crew, Trailer, Recommendations, Information
  useEffect(() => {
    let isMounted = true;
    setIsTmdbLoading(true);

    const targetYear =
      paramYear ||
      cleanMovieQuery(title).year ||
      cleanTopicTitle(title).year ||
      (publishDate ? new Date(publishDate).getFullYear().toString() : undefined);

    tmdbService.getMovieFullInfo(title, targetYear, type)
      .then((info) => {
        if (isMounted) {
          setTmdbData(info);
        }
      })
      .catch((err) => {
        console.warn('[TorrentDetails] Failed to fetch TMDB info:', err);
      })
      .finally(() => {
        if (isMounted) {
          setIsTmdbLoading(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [title, type, publishDate, paramYear]);

  // Subscribe to real-time download updates (speed, peers, progress)
  useEffect(() => {
    const unsubscribe = downloadService.addListener((items) => {
      const map: Record<string, DownloadItem> = {};
      items.forEach((d) => {
        map[d.infoHash] = d;
      });
      setActiveDownloadsMap(map);
    });
    return unsubscribe;
  }, []);

  const [items, setItems] = useState<TorrentItem[]>(() => {
    try {
      return allItemsRaw ? JSON.parse(allItemsRaw) : [];
    } catch {
      return [];
    }
  });
  const [isLoadingVariants, setIsLoadingVariants] = useState(false);
  const [isStartingPlay, setIsStartingPlay] = useState(false);

  // When items have no valid magnet URLs (e.g. from TamilMV website search, or Recommended movies),
  // fetch from topicUrl / groupid, OR auto-search TamilMV by title
  useEffect(() => {
    let isMounted = true;

    const rawParsed: TorrentItem[] = allItemsRaw ? (() => {
      try { return JSON.parse(allItemsRaw); } catch { return []; }
    })() : [];

    const hasRealMagnets = rawParsed.length > 0 && rawParsed.some(i => i.magnetUrl && i.magnetUrl.startsWith('magnet:?'));
    if (hasRealMagnets) {
      setItems(rawParsed);
      setIsLoadingVariants(false);
      return;
    }

    const targetUrl = (topicUrl?.startsWith('http') ? topicUrl : null) || (groupid?.startsWith('http') ? groupid : null) || (rawParsed[0]?.groupid?.startsWith('http') ? rawParsed[0].groupid : null);
    if (targetUrl) {
      setIsLoadingVariants(true);
      fetchTamilMVTopicMagnets(targetUrl)
        .then(res => {
          if (isMounted) {
            if (res.items.length > 0) {
              setItems(res.items);
            } else {
              setItems(rawParsed);
            }
          }
        })
        .catch(err => {
          console.warn('[TorrentDetails] Failed to fetch topic magnets:', err);
          if (isMounted) setItems(rawParsed);
        })
        .finally(() => {
          if (isMounted) setIsLoadingVariants(false);
        });
      return;
    }

    // Auto-search TamilMV when opened with just a title (e.g. Recommended or Similar movies)
    const searchTitle = !isAddonMedia ? getMovieSearchTitle(title) : '';
    if (searchTitle) {
      setIsLoadingVariants(true);
      searchTamilMV(searchTitle, 'all')
        .then(async (groups) => {
          if (!isMounted) return;
          if (groups && groups.length > 0) {
            const targetYear = publishDate ? new Date(publishDate).getFullYear().toString() : null;
            let candidateGroup = targetYear
              ? groups.find(g => g.year === targetYear) || groups[0]
              : groups[0];

            const candidateGroups = [candidateGroup, ...groups.filter(g => g !== candidateGroup)].slice(0, 3);

            for (const grp of candidateGroups) {
              const bestCandidate = grp.items.find(i => i.groupid?.startsWith('http')) || grp.items[0];
              const topic = bestCandidate?.groupid || bestCandidate?.guid;
              if (topic && topic.startsWith('http')) {
                try {
                  const res = await fetchTamilMVTopicMagnets(topic);
                  if (isMounted && res.items.length > 0) {
                    setItems(res.items);
                    return;
                  }
                } catch (e) {
                  console.warn('[TorrentDetails] Error fetching topic magnets:', topic, e);
                }
              }
            }
          }
          if (isMounted) {
            setItems((prev) => prev);
          }
        })
        .catch(err => {
          console.warn('[TorrentDetails] Auto-search failed for title:', searchTitle, err);
          if (isMounted) setItems((prev) => prev);
        })
        .finally(() => {
          if (isMounted) setIsLoadingVariants(false);
        });
    } else {
      const playableParsed = rawParsed.filter((i) => Boolean(i.infoHash || i.magnetUrl || (i as any).url));
      setItems(playableParsed);
      setIsLoadingVariants(false);
    }

    return () => {
      isMounted = false;
    };
  }, [allItemsRaw, topicUrl, groupid, title, publishDate]);

  // ── Query installed Stremio stream addons for matching streams ──
  useEffect(() => {
    let isMounted = true;
    const mediaId =
      imdbId ||
      (guid?.startsWith('tt') ? guid : null) ||
      (groupid?.startsWith('tt') ? groupid : null) ||
      tmdbData?.imdbId;

    if (!mediaId || type === 'series') return;

    setIsLoadingVariants(true);
    (async () => {
      try {
        if (addonService.getInstalledAddons().length === 0) {
          await addonService.installAddon('https://torrentio.strem.fun/manifest.json', true).catch(() => {});
        }
        const streams = await addonService.fetchStreamsForMedia(type || 'movie', mediaId);
        if (!isMounted) return;

        if (streams && streams.length > 0) {
          const converted: TorrentItem[] = streams.map((st, idx) => {
            const streamName = st.name ? `[${st.name.replace(/\n/g, ' ')}] ` : '';
            const displayTitle = st.title
              ? `${streamName}${st.title.replace(/\n/g, ' • ')}`
              : (st.name || 'Stream');
            const trackers = [
              ...(st.sources || []).filter((s: string) => s.startsWith('tracker:')).map((s: string) => s.replace(/^tracker:/, '')),
              ...DEFAULT_TRACKERS,
            ];
            const trackerParams = trackers.map((t) => `tr=${encodeURIComponent(t)}`).join('&');
            const magnetUrl = st.infoHash
              ? `magnet:?xt=urn:btih:${st.infoHash}&${trackerParams}`
              : (st.url || '');
            const item: any = {
              name: displayTitle,
              year: paramYear || null,
              language: 'Multi',
              groupid: `addon-${st.addonName || 'stream'}`,
              guid: `addon-${mediaId}-${idx}-${st.infoHash || st.url || idx}`,
              poster: poster || null,
              title: displayTitle,
              magnetUrl,
              infoHash: st.infoHash || '',
              publishDate: publishDate || '',
              url: st.url,
              fileIdx: (st.fileIdx !== undefined && st.fileIdx >= 0) ? st.fileIdx : -1,
            };
            return item as TorrentItem;
          });

          setItems((prev) => {
            const realPrev = prev.filter((i) => Boolean(i.infoHash || i.magnetUrl || (i as any).url));
            const existingHashes = new Set(realPrev.map((i) => i.infoHash).filter(Boolean));
            const newItems = converted.filter((c) => !c.infoHash || !existingHashes.has(c.infoHash));
            return [...realPrev, ...newItems];
          });
          return;
        }

        const fallbackTitle = getMovieSearchTitle(title);
        if (fallbackTitle) {
          const groups = await searchTamilMV(fallbackTitle, 'all').catch(() => []);
          if (!isMounted || !groups || groups.length === 0) return;
          for (const grp of groups.slice(0, 3)) {
            const bestCandidate = grp.items.find((i) => i.groupid?.startsWith('http')) || grp.items[0];
            const topic = bestCandidate?.groupid || bestCandidate?.guid;
            if (topic && topic.startsWith('http')) {
              const res = await fetchTamilMVTopicMagnets(topic).catch(() => ({ items: [] as TorrentItem[] }));
              if (isMounted && res.items.length > 0) {
                setItems(res.items);
                return;
              }
            }
          }
        }
      } catch (e) {
        console.warn('[TorrentDetails] Failed to fetch addon streams:', e);
      } finally {
        if (isMounted) setIsLoadingVariants(false);
      }
    })();

    return () => {
      isMounted = false;
    };
  }, [imdbId, guid, groupid, tmdbData?.imdbId, type, paramYear, poster, publishDate]);

  const allItems = items;

  // ── My List status & toggle ──
  const [inMyList, setInMyList] = useState(() => myListService.isInMyList(title));

  useEffect(() => {
    setInMyList(myListService.isInMyList(title));
    const unsubscribe = myListService.subscribe(() => {
      setInMyList(myListService.isInMyList(title));
    });
    return unsubscribe;
  }, [title]);

  const handleToggleMyList = async () => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    }
    const added = await myListService.toggleMyList({
      id: title,
      title,
      poster: poster ?? tmdbData?.posterUrl ?? '',
      publishDate,
      type,
      guid: allItems[0]?.guid,
      groupid: allItems[0]?.groupid,
      infoHash: allItems[0]?.infoHash,
      magnetUrl: allItems[0]?.magnetUrl,
      allItems,
    });
    setInMyList(added);
  };

  // Resolve the TamilMV web page URL for this movie
  const getMovieWebUrl = useCallback((): string => {
    const currentBase = getTamilMVBaseUrl();
    const candidate =
      topicUrl ||
      (groupid?.startsWith('http') ? groupid : null) ||
      allItems.find((i) => i.groupid && i.groupid.startsWith('http'))?.groupid ||
      allItems.find((i) => i.guid && i.guid.startsWith('http') && i.guid.includes('/forums/topic/'))?.guid;

    if (candidate) {
      try {
        const parsed = new URL(candidate);
        const baseParsed = new URL(currentBase);
        return `${baseParsed.origin}${parsed.pathname}${parsed.search}${parsed.hash}`;
      } catch {
        if (candidate.startsWith('/')) {
          return `${currentBase.replace(/\/$/, '')}${candidate}`;
        }
        return candidate;
      }
    }

    // Fallback: search TamilMV for this movie title
    const searchName = getMovieSearchTitle(tmdbData?.title || title);
    return `${currentBase.replace(/\/$/, '')}/index.php?/search/&q=${encodeURIComponent(searchName)}&quick=1`;
  }, [topicUrl, groupid, allItems, tmdbData?.title, title]);

  const handleOpenWebPage = useCallback(async () => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    const webUrl = getMovieWebUrl();
    router.push({
      pathname: '/browser',
      params: { url: webUrl },
    } as any);
  }, [getMovieWebUrl]);

  const handleOpenExternalWebPage = useCallback(async () => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    }
    const webUrl = getMovieWebUrl();
    try {
      const supported = await Linking.canOpenURL(webUrl);
      if (supported) {
        await Linking.openURL(webUrl);
        return;
      }
    } catch {}
    router.push({
      pathname: '/browser',
      params: { url: webUrl },
    } as any);
  }, [getMovieWebUrl]);

  // ── Language Detection & Category Feeds (matching index.tsx categories) ──
  const movieLanguage: Language = useMemo(() => {
    const rawParsed: TorrentItem[] = allItemsRaw ? (() => {
      try { return JSON.parse(allItemsRaw); } catch { return []; }
    })() : [];
    const firstLang = rawParsed[0]?.language?.toLowerCase() || items[0]?.language?.toLowerCase();
    if (firstLang && ['tamil', 'telugu', 'hindi', 'malayalam', 'kannada', 'english'].includes(firstLang)) {
      return firstLang as Language;
    }
    const code = detectLanguageCode(title);
    const codeMap: Record<string, Language> = {
      ta: 'tamil',
      te: 'telugu',
      hi: 'hindi',
      ml: 'malayalam',
      kn: 'kannada',
      en: 'english',
    };
    return codeMap[code] || 'tamil';
  }, [allItemsRaw, items, title]);

  const displayLanguage = LANGUAGE_NAMES[movieLanguage] || 'Tamil';

  const isSeries = Boolean(
    type === 'series' ||
    type === 'tv' ||
    tmdbData?.mediaType === 'tv' ||
    (tmdbData?.numberOfSeasons && tmdbData.numberOfSeasons > 0)
  );

  const isTmdbRecommendation = Boolean(guid?.startsWith('tmdb-') || groupid?.startsWith('tmdb-'));
  const isAddonMedia = !isTmdbRecommendation && Boolean(
    groupid?.startsWith('addon-') ||
    guid?.startsWith('addon-') ||
    imdbId ||
    (groupid && /^tt\d+/i.test(groupid)) ||
    (guid && /^tt\d+/i.test(guid)) ||
    (!topicUrl?.startsWith('http') && !groupid?.startsWith('http'))
  );

  // ── Available Languages (Detected from title, torrent items, and TMDB) ──
  const availableLanguages = useMemo(() => {
    if (items && items.length > 0) {
      const allVariantLangs = new Set<string>();
      items.forEach((it) => {
        getItemLanguages(it, title).forEach((l) => allVariantLangs.add(l));
      });
      if (allVariantLangs.size > 0) {
      return Array.from(allVariantLangs).sort((a, b) => (a === 'Tamil' ? -1 : b === 'Tamil' ? 1 : 0));
      }
    }
    const langs = getAllMovieLanguages(title, items, tmdbData?.languages, displayLanguage);
    return [...langs].sort((a, b) => (a === 'Tamil' ? -1 : b === 'Tamil' ? 1 : 0));
  }, [title, items, tmdbData?.languages, displayLanguage]);

  // ── Modal Language Filter State ──
  const isRetrievingInfo = isTmdbLoading || isLoadingVariants || (isSeries && isLoadingEpisodes);
  const [selectedModalLanguage, setSelectedModalLanguage] = useState<string>('All');

  const languageCounts = useMemo(() => {
    const validItems = allItems.filter((i) => Boolean(i.infoHash || i.magnetUrl || (i as any).url));
    const pool = validItems.length > 0 ? validItems : allItems;
    const counts: Record<string, number> = { All: pool.length };
    availableLanguages.forEach((lang) => {
      counts[lang] = pool.filter((item) =>
        getItemLanguages(item, title).some((l) => l.toLowerCase() === lang.toLowerCase())
      ).length;
    });
    return counts;
  }, [allItems, availableLanguages, title]);

  const filteredModalItems = useMemo(() => {
    const validItems = allItems.filter((i) => Boolean(i.infoHash || i.magnetUrl || (i as any).url));
    const pool = validItems.length > 0 ? validItems : allItems;
    if (selectedModalLanguage === 'All') return pool;
    return pool.filter((item) => {
      const langs = getItemLanguages(item, title);
      return langs.some((l) => l.toLowerCase() === selectedModalLanguage.toLowerCase());
    });
  }, [allItems, selectedModalLanguage, title]);


  // ── Metadata Values for Hero Header ──
  const releaseYear = tmdbData?.year || (publishDate ? new Date(publishDate).getFullYear().toString() : '');
  const genresText = tmdbData?.genres
    ? tmdbData.genres.split(',').slice(0, 3).map((g) => g.trim()).join(', ')
    : '';
  const runtimeText = tmdbData?.runtimeFormatted || (isSeries ? 'Series' : '');
  const certificationText = tmdbData?.certification || '';

  const imdbRating = tmdbData?.imdbRating;
  const tmdbRating = tmdbData?.tmdbRating;
  const rtScore = tmdbData?.rtScore;
  const audienceScore = tmdbData?.audienceScore;

  // ── Trailer Press Handler ──
  const handleTrailerPress = async () => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    const cleanTitle = getMovieSearchTitle(tmdbData?.title || title);
    if (tmdbData?.trailerKey) {
      await playVideo({
        id: tmdbData.trailerKey,
        title: `${cleanTitle} - Official Trailer`,
        channel: 'Trailer',
        thumbnail: trailerThumbnailUri || `https://img.youtube.com/vi/${tmdbData.trailerKey}/hqdefault.jpg`,
        duration: '',
        views: '',
        published: '',
      });
      return;
    }
    try {
      const results = await youTubeService.search(`${cleanTitle} official trailer`);
      if (results && results.length > 0) {
        await playVideo(results[0]);
        return;
      }
    } catch {}
    showAlert('Trailer Unavailable', 'Could not find a trailer for this title.');
  };

  // ── Watch Now Handler ──
  const handleWatchNow = async (preselectedLang?: string) => {
    if (isStartingPlay || isLoadingVariants || loadingItem) return;
    setIsStartingPlay(true);
    try {
      if (await isHapticsSupported()) {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      }
      if (isSeries && seasonEpisodes.length > 0) {
        await handleEpisodePress(seasonEpisodes[0], 'watch');
        return;
      }

      const playableItems = allItems.filter((i) => Boolean(i.infoHash || i.magnetUrl || (i as any).url));
      if (playableItems.length > 0) {
        const targetLang = preselectedLang || 'Tamil';
        const best = pickLowestQualityItem(playableItems, targetLang, title);
        if (best) {
          await handleStream(best);
          return;
        }
        setSelectedModalLanguage(preselectedLang || 'All');
        setQualityModalMode('watch');
        setQualityModalVisible(true);
      } else {
        showAlert(
          'No Streams Found',
          'No direct torrent streams were found for this title on TamilMV. You can search manually in the Search tab or open Web View.'
        );
      }
    } finally {
      setIsStartingPlay(false);
    }
  };

  // ── Download Button Handler ──
  const handleDownloadPress = async () => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    if (isSeries && seasonEpisodes.length > 0) {
      handleEpisodePress(seasonEpisodes[0], 'download');
      return;
    }
    if (isLoadingVariants) {
      showAlert('Loading Downloads', 'Fetching available download qualities. Please wait a moment...');
      return;
    }

    if (allItems.length > 0) {
      const defaultLang = availableLanguages.includes('Tamil') ? 'Tamil' : (availableLanguages[0] || 'All');
      setSelectedModalLanguage(defaultLang);
      setQualityModalMode('download');
      setQualityModalVisible(true);
    } else {
      showAlert(
        'No Downloads Found',
        'No direct torrent files were found for this title on TamilMV. You can search manually in the Search tab or open Web View.'
      );
    }
  };

  const hasActiveDownload = allItems.some(
    (i) => activeDownloadsMap[i.infoHash]?.status === 'downloading'
  );
  const hasCompletedDownload = allItems.some(
    (i) => activeDownloadsMap[i.infoHash]?.status === 'completed'
  );

  // ?? Automatic Real Peer Check for Playability Indicator ??
  const healthDotOpacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(healthDotOpacity, {
          toValue: 0.2,
          duration: 600,
          useNativeDriver: true,
        }),
        Animated.timing(healthDotOpacity, {
          toValue: 1,
          duration: 600,
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [healthDotOpacity]);

  const [streamHealth, setStreamHealth] = useState<{
    status: 'checking' | 'green' | 'orange' | 'red';
    label: string;
  }>({ status: 'checking', label: 'Checking peers...' });

  useEffect(() => {
    let cancelled = false;
    let pollTimer: ReturnType<typeof setTimeout> | null = null;

    if (isLoadingVariants || isTmdbLoading) {
      setStreamHealth({ status: 'orange', label: 'Checking available streams...' });
      return;
    }

    if (hasCompletedDownload) {
      setStreamHealth({ status: 'green', label: 'Downloaded ? Ready to play offline' });
      return;
    }

    const playableItems = allItems.filter((i) => Boolean(i.infoHash || i.magnetUrl || (i as any).url));
    if (playableItems.length === 0) {
      if (isSeries && seasonEpisodes.length > 0) {
        setStreamHealth({ status: 'orange', label: 'Tap Play or an episode to check peers' });
      } else {
        setStreamHealth({ status: 'red', label: 'Not playable ? No streams found' });
      }
      return;
    }

    const best = pickLowestQualityItem(playableItems, 'Tamil', title) || playableItems[0];
    if (!best.infoHash && ((best as any).url || best.magnetUrl?.startsWith('http'))) {
      setStreamHealth({ status: 'green', label: 'Direct stream ? Ready to play' });
      return;
    }

    if (!best.infoHash) {
      setStreamHealth({ status: 'red', label: 'Not playable ? Missing torrent hash' });
      return;
    }

    setStreamHealth({ status: 'orange', label: 'Probing torrent peers...' });

    (async () => {
      try {
        ensureEmbeddedServerRunning().catch(() => {});
        const client = await resolveStreamingServerClient();
        const isOnline = await client.isServerOnline(2500);
        if (cancelled) return;

        if (!isOnline) {
          const listedSeeds = extractSeedCount(best);
          if (listedSeeds !== null && listedSeeds >= 5) {
            setStreamHealth({ status: 'orange', label: `Engine starting ? ${listedSeeds} listed seeders` });
          } else {
            setStreamHealth({ status: 'red', label: 'Streaming engine offline ? Cannot check peers' });
          }
          return;
        }

        // Trigger /create so the torrent engine begins connecting to peers
        await client.getTorrentFiles(best.infoHash, 4500, best.magnetUrl).catch(() => []);
        if (cancelled) return;

        const checkStats = async (attempt: number) => {
          if (cancelled) return;
          const stats = await client.getTorrentStats(best.infoHash);
          if (cancelled) return;

          const peers = stats?.peers ?? stats?.swarmConnections ?? 0;
          const swarm = stats?.swarmSize ?? 0;
          const speed = stats?.downloadSpeed ?? 0;
          const progress = stats?.streamProgress ?? 0;

          if (peers >= 2 || speed > 0 || progress > 0) {
            const speedStr = speed >= 1024 * 1024
              ? ` ? ${(speed / (1024 * 1024)).toFixed(1)} MB/s`
              : speed >= 1024
                ? ` ? ${Math.round(speed / 1024)} KB/s`
                : '';
            setStreamHealth({
              status: 'green',
              label: `Playable ? ${peers} ${peers === 1 ? 'peer' : 'peers'} connected${speedStr}`,
            });
            return;
          }

          if (attempt < 4) {
            if (peers === 1 || swarm > 0) {
              setStreamHealth({
                status: 'orange',
                label: peers === 1 ? 'Weak ? 1 peer connected (checking more...)' : `Swarm: ${swarm} ? Connecting to peers...`,
              });
            }
            pollTimer = setTimeout(() => { void checkStats(attempt + 1); }, 1500);
            return;
          }

          if (peers === 1) {
            setStreamHealth({ status: 'orange', label: 'Slow ? Only 1 peer connected' });
          } else if (swarm > 0) {
            setStreamHealth({ status: 'orange', label: `Low availability ? 0/${swarm} peers responded` });
          } else {
            setStreamHealth({ status: 'red', label: 'Not playable ? 0 active peers' });
          }
        };

        await checkStats(0);
      } catch {
        if (!cancelled) {
          setStreamHealth({ status: 'red', label: 'Peer check failed ? May not play' });
        }
      }
    })();

    return () => {
      cancelled = true;
      if (pollTimer) clearTimeout(pollTimer);
    };
  }, [allItems, isLoadingVariants, isTmdbLoading, hasCompletedDownload, isSeries, seasonEpisodes.length, title]);

  const rawRecList = useMemo(() => {
    if (tmdbData?.recommended && tmdbData.recommended.length > 0) return tmdbData.recommended;
    return tmdbData?.similar || [];
  }, [tmdbData?.recommended, tmdbData?.similar]);

  const [playableRecMap, setPlayableRecMap] = useState<Record<number, boolean>>({});
  const [isCheckingRecPlayability, setIsCheckingRecPlayability] = useState<boolean>(false);
  const [hasEnabledStreamAddons, setHasEnabledStreamAddons] = useState<boolean>(() =>
    addonService.getEnabledAddons().some((a) => addonService.hasResource(a, 'stream'))
  );

  useEffect(() => {
    return addonService.subscribe(() => {
      setHasEnabledStreamAddons(
        addonService.getEnabledAddons().some((a) => addonService.hasResource(a, 'stream'))
      );
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    setPlayableRecMap({});
    if (!hasEnabledStreamAddons || rawRecList.length === 0) {
      setIsCheckingRecPlayability(false);
      return;
    }

    const candidates = rawRecList.slice(0, 10);
    setIsCheckingRecPlayability(true);

    const recMediaType: 'movie' | 'tv' = isSeries ? 'tv' : 'movie';
    const addonMediaType: 'movie' | 'series' = isSeries ? 'series' : 'movie';

    const checkOne = async (rec: typeof candidates[number]) => {
      try {
        const recImdbId = await tmdbService.getImdbId(rec.id, recMediaType);
        if (cancelled || !recImdbId) return;
        const streams = await Promise.race([
          addonService.fetchStreamsForMedia(addonMediaType, recImdbId).catch(() => []),
          new Promise<any[]>((resolve) => setTimeout(() => resolve([]), 5000)),
        ]);
        if (cancelled || !streams || streams.length === 0) return;
        const hasPlayableStream = streams.some((st: any) => {
          if (!st.infoHash && !st.url) return false;
          if (st.url) return true;
          const txt = `${st.title || ''} ${st.name || ''}`;
          const m = txt.match(/(?:\uD83D\uDC64|seeds?:|seeders?:|\bS:)\s*(\d+)/i);
          return !m || parseInt(m[1], 10) >= 5;
        });
        if (!cancelled && hasPlayableStream) {
          setPlayableRecMap((prev) => ({ ...prev, [rec.id]: true }));
        }
      } catch {}
    };

    (async () => {
      for (let i = 0; i < candidates.length; i += 3) {
        if (cancelled) break;
        await Promise.all(candidates.slice(i, i + 3).map(checkOne));
      }
      if (!cancelled) setIsCheckingRecPlayability(false);
    })();

    return () => { cancelled = true; };
  }, [rawRecList, isSeries, hasEnabledStreamAddons]);

  const formattedDate = publishDate
    ? new Date(publishDate).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    })
    : null;

  // ── Navigate to player ──
  const navigateToPlayer = (item: TorrentItem, fileIdx: number) => {
    const streamList = allItems.length > 0 ? allItems : [item];
    const itemIndex = streamList.findIndex(
      (i) => (i.guid && i.guid === item.guid) || (i.infoHash && i.infoHash === item.infoHash)
    );
    const selectedIdx = itemIndex >= 0 ? itemIndex : 0;

    const streams = JSON.stringify(
      streamList.map((it) => ({
        name: it.title,
        title: it.title,
        infoHash: it.infoHash,
        magnet: it.magnetUrl,
        magnetLink: it.magnetUrl,
        url: (it as any).url || (it.magnetUrl?.startsWith('http') ? it.magnetUrl : undefined),
        fileIdx: (it as any).fileIdx !== undefined && (it as any).fileIdx >= 0
          ? (it as any).fileIdx
          : (it.guid === item.guid || it.infoHash === item.infoHash ? fileIdx : -1),
      }))
    );

    router.push({
      pathname: '/stream/player',
      params: {
        streams,
        selectedStreamIndex: String(selectedIdx),
        title: tmdbData?.title || cleanTitle(title),
        poster: poster ?? tmdbData?.posterUrl ?? '',
        allItems: JSON.stringify(allItems),
      },
    });
  };

  // ── Handle stream: fetch files via /create, auto-select or show picker ──
  const handleStream = async (item: TorrentItem) => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    }

    setLoadingItem(item.guid);
    try {
      // Validate that the item has a streamable link or hash
      if (!item.infoHash && !item.magnetUrl && !((item as any).url)) {
        if (isLoadingVariants) {
          showAlert('Loading Streams', 'Fetching torrent resolutions from TamilMV. Please wait a moment...');
          return;
        }
        showAlert('No Stream Found', 'Please select a quality with an active magnet link.');
        return;
      }

      // Warm up embedded streaming server
      ensureEmbeddedServerRunning().catch(() => {});

      // If direct URL without infoHash, play immediately
      if (!item.infoHash && ((item as any).url || item.magnetUrl?.startsWith('http'))) {
        setQualityModalVisible(false);
        navigateToPlayer(item, -1);
        return;
      }

      // If item already specifies file index from addon
      if ((item as any).fileIdx !== undefined && (item as any).fileIdx >= 0) {
        setQualityModalVisible(false);
        navigateToPlayer(item, (item as any).fileIdx);
        return;
      }

      const client = await resolveStreamingServerClient();
      const files = await client.getTorrentFiles(item.infoHash, 4000, item.magnetUrl).catch(() => []);

      if (files && files.length > 1) {
        // Filter out non-video files (txt, nfo) and small sample videos (< 100MB)
        const videoFiles = files.filter((f) => {
          const lowerName = f.name.toLowerCase();
          const ext = lowerName.split('.').pop() || '';
          const isVideo = ['mkv', 'mp4', 'avi', 'mov', 'ts', 'webm', 'm4v'].includes(ext);
          const isSample = lowerName.includes('sample') && f.length < 100 * 1024 * 1024;
          return isVideo && !isSample;
        });

        if (videoFiles.length === 1) {
          // Exactly 1 main video file
          setQualityModalVisible(false);
          navigateToPlayer(item, videoFiles[0].id);
        } else if (videoFiles.length > 1) {
          // Multiple video files (episodes or multi-part)
          setQualityModalVisible(false);
          setPendingItem(item);
          setPickerFiles(videoFiles);
          setPickerMode('stream');
          setPickerVisible(true);
        } else {
          // Fallback to largest file
          const sorted = [...files].sort((a, b) => b.length - a.length);
          setQualityModalVisible(false);
          navigateToPlayer(item, sorted[0]?.id ?? -1);
        }
      } else if (files && files.length === 1) {
        setQualityModalVisible(false);
        navigateToPlayer(item, files[0].id);
      } else {
        // fileIdx -1 lets the streaming server automatically guess the largest movie file
        setQualityModalVisible(false);
        navigateToPlayer(item, -1);
      }
    } catch (e) {
      console.warn('[TorrentDetails] Could not fetch file list from streaming server:', e);
      setQualityModalVisible(false);
      navigateToPlayer(item, -1);
    } finally {
      setLoadingItem(null);
    }
  };

  // ── Download handlers ──
  const getMagnetUri = useCallback((item: TorrentItem): string => {
    if (item.magnetUrl && item.magnetUrl.startsWith('magnet:')) return item.magnetUrl;
    if (item.infoHash) {
      return `magnet:?xt=urn:btih:${item.infoHash}&dn=${encodeURIComponent(cleanTitle(item.title))}`;
    }
    return item.magnetUrl || (item as any).url || '';
  }, []);

  const handleCopyMagnet = useCallback(async (item: TorrentItem) => {
    const uri = getMagnetUri(item);
    if (!uri) {
      showAlert('Unavailable', 'No magnet link available for this item.');
      return;
    }
    await Clipboard.setStringAsync(uri);
    if (await isHapticsSupported()) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }
    const key = item.guid || item.infoHash;
    setCopiedGuid(key);
    if (Platform.OS === 'android') {
      ToastAndroid.show('Magnet URL copied', ToastAndroid.SHORT);
    }
    setTimeout(() => {
      setCopiedGuid((prev) => (prev === key ? null : prev));
    }, 2000);
  }, [getMagnetUri]);

  const handleOpenTorrentApp = useCallback(async (item: TorrentItem, silentFallback = false) => {
    const uri = getMagnetUri(item);
    if (!uri) {
      showAlert('Unavailable', 'No magnet link available for this item.');
      return;
    }
    if (await isHapticsSupported()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    }
    try {
      if (Platform.OS === 'android' && silentFallback) {
        ToastAndroid.show('Opening in Torrent app...', ToastAndroid.SHORT);
      }
      await Linking.openURL(uri);
    } catch {
      await Clipboard.setStringAsync(uri);
      showAlert(
        'No Torrent App Found',
        'Could not open an external Torrent app. The magnet URL has been copied to your clipboard instead.'
      );
    }
  }, [getMagnetUri]);

  const handleDownloadTorrentFile = useCallback(async (item: TorrentItem) => {
    const uri = getMagnetUri(item);
    const hashMatch = (item.infoHash || '').trim() || uri.match(/btih:([a-zA-Z0-9]+)/i)?.[1] || '';
    const infoHash = hashMatch.toUpperCase();
    if (!infoHash) {
      showAlert('Unavailable', 'No infoHash found to download a .torrent file.');
      return;
    }
    const key = item.guid || item.infoHash || infoHash;
    setDownloadingTorrentFileGuid(key);
    try {
      if (await isHapticsSupported()) {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      }
      const safeName = (cleanTitle(item.title) || infoHash).replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 60);
      const fileName = `${safeName}.torrent`;
      const torrentsDir = new Directory(Paths.document, 'torrents');
      try { torrentsDir.create({ intermediates: true, idempotent: true }); } catch {}
      const destFile = new File(torrentsDir, fileName);
      const cacheUrls = [
        `https://itorrents.org/torrent/${infoHash}.torrent`,
        `https://torrage.info/torrent.php?h=${infoHash}`,
      ];
      let savedUri: string | null = null;
      for (const cacheUrl of cacheUrls) {
        try {
          const downloaded = await File.downloadFileAsync(cacheUrl, destFile, { idempotent: true });
          if (downloaded?.exists && (downloaded.size ?? 0) > 100) {
            savedUri = downloaded.uri;
            break;
          }
        } catch {}
      }
      if (savedUri) {
        if (Platform.OS === 'web') {
          Linking.openURL(cacheUrls[0]);
        } else {
          await Share.share({ url: savedUri, title: fileName });
        }
      } else {
        showAlert(
          'Torrent File Not Cached',
          'A .torrent file was not found in public caches for this hash. You can use the magnet icon or copy magnet instead.'
        );
      }
    } catch (e: any) {
      showAlert('Download Failed', e?.message || 'Could not download .torrent file.');
    } finally {
      setDownloadingTorrentFileGuid((prev) => (prev === key ? null : prev));
    }
  }, [getMagnetUri]);

  const extractBtihFromMagnet = (magnet?: string): string => {
    if (!magnet) return '';
    const m = magnet.match(/xt=urn:btih:([a-fA-F0-9]{40}|[A-Za-z2-7]{32})/i);
    return m ? m[1] : '';
  };

  const showDetailedDownloadError = (titleText: string, message: string, item: TorrentItem) => {
    const magnetUri = getMagnetUri(item);
    if (Platform.OS !== 'web' && magnetUri && magnetUri.startsWith('magnet:')) {
      Alert.alert(titleText, message, [
        { text: 'OK', style: 'cancel' },
        {
          text: 'Open in Torrent App',
          onPress: () => {
            void handleOpenTorrentApp(item, true);
          },
        },
      ]);
      return;
    }
    showAlert(titleText, message);
  };

  const executeDownload = async (item: TorrentItem, fileIdx: number, fileName?: string, fileLength?: number) => {
    try {
      if (await isHapticsSupported()) {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      }
      const clean = cleanTitle(item.title);
      const finalFileName = fileName || `${clean}.mkv`;
      const resolvedHash = (item.infoHash || extractBtihFromMagnet(item.magnetUrl)).trim();
      const validFileIdx = fileIdx >= 0 ? fileIdx : (((item as any).fileIdx !== undefined && (item as any).fileIdx >= 0) ? (item as any).fileIdx : 0);

      if (!resolvedHash && ((item as any).url || item.magnetUrl?.startsWith('http'))) {
        const directUrl = (item as any).url || item.magnetUrl;
        const result = await downloadService.startDirectDownload({
          id: item.guid || `direct_${Date.now()}`,
          title: clean,
          poster: poster ?? tmdbData?.posterUrl ?? '',
          fileName: finalFileName,
          streamUrl: directUrl,
          fileLength,
        });
        if (result?.status === 'error') {
          throw new Error(result.errorMessage || result.statusDetail || 'Direct download failed.');
        }
        return;
      }

      if (!resolvedHash) {
        throw new Error('Missing torrent infoHash and magnet link for this release.');
      }

      if (Platform.OS !== 'web') {
        await ensureEmbeddedServerRunning().catch(() => false);
      }
      const client = await resolveStreamingServerClient();
      const streamUrl = await client.getStreamingURL(resolvedHash, validFileIdx, item.magnetUrl);

      const result = await downloadService.startDownload({
        infoHash: resolvedHash,
        fileIdx: validFileIdx,
        title: clean,
        poster: poster ?? tmdbData?.posterUrl ?? '',
        fileName: finalFileName,
        streamUrl,
        magnetUrl: item.magnetUrl,
        fileLength,
      });

      if (result?.status === 'error') {
        throw new Error(
          result.errorMessage ||
            result.statusDetail ||
            `Streaming server at ${client.getBaseURL()} could not start the download.`
        );
      }
      return;
    } catch (err: any) {
      const detail = err?.message || 'Could not start internal download. Ensure the streaming server is running or check Settings > Streaming Server.';
      showDetailedDownloadError('Internal Download Failed', detail, item);
    }
  };

  const handleDownload = async (item: TorrentItem) => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }

    const clean = cleanTitle(item.title);
    setDownloadingGuid(item.guid);
    try {
      const resolvedHash = (item.infoHash || extractBtihFromMagnet(item.magnetUrl)).trim();
      if (!resolvedHash && ((item as any).url || item.magnetUrl?.startsWith('http'))) {
        setQualityModalVisible(false);
        await executeDownload(item, -1);
        return;
      }

      if (!resolvedHash) {
        showDetailedDownloadError('Internal Download Failed', 'No torrent infoHash or magnet link found for this item.', item);
        return;
      }

      if ((item as any).fileIdx !== undefined && (item as any).fileIdx >= 0) {
        setQualityModalVisible(false);
        await executeDownload(item, (item as any).fileIdx);
        return;
      }

      if (Platform.OS !== 'web') {
        ensureEmbeddedServerRunning().catch(() => {});
      }

      const client = await resolveStreamingServerClient();
      const files = await client.getTorrentFiles(resolvedHash, 8000, item.magnetUrl).catch(() => []);

      if (files && files.length > 1) {
        setPendingItem(item);
        const videoFiles = files.filter((f) => {
          const lowerName = f.name.toLowerCase();
          const ext = lowerName.split('.').pop() || '';
          const isVideo = ['mkv', 'mp4', 'avi', 'mov', 'ts', 'webm', 'm4v'].includes(ext);
          const isSample = lowerName.includes('sample') && f.length < 100 * 1024 * 1024;
          return isVideo && !isSample;
        });
        if (videoFiles.length === 1) {
          await executeDownload(item, videoFiles[0].id, videoFiles[0].name, videoFiles[0].length);
          return;
        }
        const candidates = videoFiles.length > 0 ? videoFiles : [...files].sort((a, b) => b.length - a.length);
        setPickerFiles(candidates);
        setPickerMode('download');
        setPickerVisible(true);
      } else {
        const fileIdx = files && files.length === 1 ? files[0].id : -1;
        const fileName = files && files.length === 1 ? files[0].name : `${clean}.mkv`;
        const fileLength = files && files.length === 1 ? files[0].length : undefined;
        await executeDownload(item, fileIdx, fileName, fileLength);
      }
    } catch (err: any) {
      showDetailedDownloadError(
        'Internal Download Failed',
        err?.message || 'Could not resolve torrent files from streaming server.',
        item
      );
    } finally {
      setDownloadingGuid(null);
    }
  };

  const handleFilePick = (file: TorrentFile) => {
    setPickerVisible(false);
    if (!pendingItem) return;
    if (pickerMode === 'download') {
      executeDownload(pendingItem, file.id, file.name, file.length);
    } else {
      navigateToPlayer(pendingItem, file.id);
    }
  };



  // Load episodes when media is a TV series and TMDB data or season changes
  useEffect(() => {
    if (!isSeries || !tmdbData?.id) return;
    let isMounted = true;
    setIsLoadingEpisodes(true);

    tmdbService
      .getTvSeasonEpisodes(tmdbData.id, selectedSeason)
      .then((eps) => {
        if (isMounted) {
          setSeasonEpisodes(eps);
          setIsLoadingEpisodes(false);
        }
      })
      .catch((err) => {
        console.warn('[TorrentDetails] Error fetching episodes:', err);
        if (isMounted) setIsLoadingEpisodes(false);
      });

    return () => {
      isMounted = false;
    };
  }, [isSeries, tmdbData?.id, selectedSeason]);

  // Handle Episode selection: fetch addon streams for that specific episode
  const handleEpisodePress = async (ep: TmdbEpisode, mode: 'watch' | 'download' = 'watch') => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    setLoadingEpisodeNumber(ep.episodeNumber);
    try {
      const mediaId =
        imdbId ||
        (guid && /^tt\d+/i.test(guid) ? guid : null) ||
        (groupid && /^tt\d+/i.test(groupid) ? groupid : null) ||
        tmdbData?.imdbId;

      if (!mediaId) {
        showAlert('Media Not Identified', 'Could not locate IMDb ID for this series to query addon streams.');
        return;
      }

      // Query addon streams for this specific episode: e.g. tt4574334:1:1
      const epId = `${mediaId}:${selectedSeason}:${ep.episodeNumber}`;
      const streams = await addonService.fetchStreamsForMedia('series', epId);

      if (streams && streams.length > 0) {
        const converted: TorrentItem[] = streams.map((st, idx) => {
          const streamName = st.name ? `[${st.name.replace(/\n/g, ' ')}] ` : '';
          const displayTitle = st.title
            ? `${streamName}${st.title.replace(/\n/g, ' • ')}`
            : (st.name || 'Stream');
          const trackers = [
            ...(st.sources || []).filter((s: string) => s.startsWith('tracker:')).map((s: string) => s.replace(/^tracker:/, '')),
            ...DEFAULT_TRACKERS,
          ];
          const trackerParams = trackers.map((t) => `tr=${encodeURIComponent(t)}`).join('&');
          const magnetUrl = st.infoHash
            ? `magnet:?xt=urn:btih:${st.infoHash}&${trackerParams}`
            : (st.url || '');
          return {
            name: displayTitle,
            year: paramYear || null,
            language: 'Multi',
            groupid: `addon-${st.addonName || 'stream'}`,
            guid: `addon-${mediaId}-s${selectedSeason}e${ep.episodeNumber}-${idx}`,
            poster: ep.stillUrl || poster || null,
            title: displayTitle,
            magnetUrl,
            infoHash: st.infoHash || '',
            publishDate: ep.airDate || publishDate || '',
            url: st.url,
            fileIdx: (st.fileIdx !== undefined && st.fileIdx >= 0) ? st.fileIdx : 0,
          } as TorrentItem;
        });

        setItems(converted);
        if (mode === 'watch') {
          const best = pickLowestQualityItem(converted, 'Tamil', title);
          if (best) {
            handleStream(best);
            return;
          }
        }
        const defaultLang = mode === 'download'
          ? (availableLanguages.includes('Tamil') ? 'Tamil' : (availableLanguages[0] || 'All'))
          : 'All';
        setSelectedModalLanguage(defaultLang);
        setQualityModalMode(mode);
        setQualityModalVisible(true);
      } else {
        showAlert('No Streams Found', `No active streams found for Season ${selectedSeason} Episode ${ep.episodeNumber}. Please check your installed addons or try another episode.`);
      }
    } catch (e) {
      console.warn('[TorrentDetails] Error loading episode streams:', e);
      setQualityModalVisible(true);
    } finally {
      setLoadingEpisodeNumber(null);
    }
  };

  // Movie backdrop image or poster fallback (declared above)

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView
        ref={scrollRef}
        style={styles.container}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.contentContainer}
      >
        <StatusBar />

        {/* ── Cinematic Backdrop Banner with Back Button & Gradient Fade ── */}
        <View style={styles.backdropWrap}>
          {backdropUri ? (
            <Image
              source={{ uri: backdropUri }}
              style={styles.backdropImage}
              resizeMode="cover"
            />
          ) : (
            <View style={[styles.backdropImage, { backgroundColor: '#101010' }]} />
          )}

          <LinearGradient
            colors={['rgba(0,0,0,0.45)', 'transparent', 'rgba(0,0,0,0.85)', '#000000']}
            locations={[0, 0.4, 0.8, 1]}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />

          {/* Circular Back Button (top left) */}
          <TouchableOpacity
            style={[styles.backButton, { top: Math.max(insets.top + 6, 20) }]}
            onPress={() => router.back()}
            activeOpacity={0.7}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons name="chevron-back" size={24} color="#ffffff" />
          </TouchableOpacity>

          {/* TamilMV Movie Link Button (top right corner near poster) */}
          <TouchableOpacity
            style={[
              styles.webPageButton,
              { top: Math.max(insets.top + 6, 20) },
            ]}
            onPress={handleOpenWebPage}
            onLongPress={handleOpenExternalWebPage}
            activeOpacity={0.7}
            hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }}
            accessibilityRole="button"
            accessibilityLabel="Open TamilMV Movie Page"
            accessibilityHint="Opens TamilMV movie page in built-in browser"
          >
            <Ionicons name="globe-outline" size={21} color="#ffffff" />
          </TouchableOpacity>
        </View>

        {/* ── Movie Title (Centered & Bold) ── */}
        <View style={styles.titleSection}>
          <Text style={styles.movieTitleMain}>{getMovieSearchTitle(tmdbData?.title || title)}</Text>

          {/* Metadata Row: 2024 · Adventure, Thriller · 2h 15m · PG-13 */}
          {(releaseYear || genresText || runtimeText) ? (
            <Text style={styles.metaRowText} numberOfLines={1}>
              {[releaseYear, genresText, runtimeText, certificationText].filter(Boolean).join('  ·  ')}
            </Text>
          ) : null}

          {/* Ratings Badges Row (IMDb, TMDB, RT, Popcorn) */}
          {(imdbRating || tmdbRating) && (
            <View style={styles.ratingsRow}>
              {imdbRating ? (
                <View style={styles.badgePill}>
                  <View style={styles.imdbLabel}>
                    <Text style={styles.imdbLabelText}>IMDb</Text>
                  </View>
                  <Text style={styles.badgeScoreText}>{imdbRating}</Text>
                </View>
              ) : null}

              {tmdbRating ? (
                <View style={styles.badgePill}>
                  <View style={styles.tmdbLabel}>
                    <Text style={styles.tmdbLabelText}>TMDB</Text>
                  </View>
                  <Text style={styles.badgeScoreText}>{tmdbRating}</Text>
                </View>
              ) : null}

              {rtScore ? (
                <View style={styles.badgePill}>
                  <View style={styles.rtLabel}>
                    <Text style={styles.rtLabelText}>RT</Text>
                  </View>
                  <Text style={styles.badgeScoreText}>{rtScore}</Text>
                </View>
              ) : null}

              {audienceScore ? (
                <View style={[styles.badgePill, styles.popcornPill]}>
                  <Text style={styles.popcornText}>🍿 {audienceScore}</Text>
                </View>
              ) : null}
            </View>
          )}

          {/* Languages Badges Row: [ 🔊 Tamil ] [ 🔊 English ] ... */}
          {availableLanguages.length > 0 && (
            <View style={styles.languagesBadgeRow}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.languagesScroll}
                contentContainerStyle={styles.languagesPillsWrap}
              >
                <View style={styles.languagesInlineHeader}>
                  <Ionicons name="volume-medium" size={13} color={theme.primary} style={{ marginRight: 4 }} />
                  <Text style={[styles.languagesHeaderLabel, { color: theme.primary }]}>
                    {availableLanguages.length > 1 ? 'Audio:' : 'Language:'}
                  </Text>
                </View>
                {availableLanguages.map((lang) => (
                  <TouchableOpacity
                    key={lang}
                    style={styles.languagePill}
                    onPress={() => handleWatchNow(lang)}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.languagePillText}>{lang}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          )}


          {/* Real-time Stream Playability Badge (Green / Orange / Red) */}
          <View
            style={[
              styles.streamHealthBadge,
              streamHealth.status === 'green'
                ? styles.streamHealthGreen
                : streamHealth.status === 'red'
                  ? styles.streamHealthRed
                  : styles.streamHealthOrange,
            ]}
          >
            <Animated.View
              style={[
                styles.streamHealthDot,
                {
                  opacity: healthDotOpacity,
                  backgroundColor:
                    streamHealth.status === 'green'
                      ? '#00e676'
                      : streamHealth.status === 'red'
                        ? '#ff453a'
                        : '#ff9800',
                },
              ]}
            />
            <Text
              style={[
                styles.streamHealthText,
                {
                  color:
                    streamHealth.status === 'green'
                      ? '#00e676'
                      : streamHealth.status === 'red'
                        ? '#ff453a'
                        : '#ff9800',
                },
              ]}
              numberOfLines={1}
            >
              {streamHealth.label}
            </Text>
          </View>
        </View>

        {/* ── Action Row (Trailer on Left, Centered Play, Download on Right) ── */}
        <View style={styles.actionRowContainer}>
          {/* Left: Circular My List Button */}
          <TouchableOpacity
            style={[
              styles.circularActionBtn,
              inMyList && {
                backgroundColor: theme.primary + '25',
                borderColor: theme.primary,
                borderWidth: 1,
              },
            ]}
            onPress={handleToggleMyList}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={inMyList ? 'Remove from My List' : 'Add to My List'}
          >
            <Ionicons
              name={inMyList ? 'bookmark' : 'bookmark-outline'}
              size={22}
              color={inMyList ? theme.primary : '#ffffff'}
            />
          </TouchableOpacity>

          {/* Center: Play Pill Button */}
          <TouchableOpacity
            style={[
              styles.watchNowBtn,
              (isRetrievingInfo || Boolean(loadingItem) || isStartingPlay) && { opacity: 0.65 },
            ]}
            onPress={() => handleWatchNow()}
            activeOpacity={0.8}
            disabled={isRetrievingInfo || Boolean(loadingItem) || isStartingPlay}
          >
            {isRetrievingInfo || loadingItem || isStartingPlay ? (
              <ActivityIndicator size="small" color="#000000" style={{ marginRight: 8 }} />
            ) : (
              <Ionicons name="play" size={20} color="#000000" style={{ marginRight: 8 }} />
            )}
            <Text style={styles.watchNowBtnText}>
              {isRetrievingInfo ? 'Loading...' : loadingItem || isStartingPlay ? 'Starting...' : 'Play'}
            </Text>
          </TouchableOpacity>

          {/* Right: Circular Download Button */}
          <TouchableOpacity
            style={[
              styles.circularActionBtn,
              hasActiveDownload && {
                backgroundColor: theme.primary + '25',
                borderColor: theme.primary,
                borderWidth: 1,
              },
              hasCompletedDownload && styles.circularActionBtnCompleted,
            ]}
            onPress={handleDownloadPress}
            activeOpacity={0.7}
            disabled={isRetrievingInfo}
          >
            {hasActiveDownload ? (
              <Ionicons name="arrow-down" size={22} color={theme.primary} />
            ) : hasCompletedDownload ? (
              <Ionicons name="checkmark-circle" size={22} color="#00e676" />
            ) : (
              <Ionicons name="cloud-download-outline" size={22} color="#ffffff" />
            )}
          </TouchableOpacity>
        </View>

        {/* ── Overview Description Paragraph ── */}
        {tmdbData?.overview ? (
          <View style={styles.overviewContainer}>
            <Text style={styles.sectionTitle}>Overview</Text>
            <Text
              style={styles.overviewText}
              numberOfLines={isOverviewExpanded ? undefined : 3}
            >
              {tmdbData.overview}
            </Text>
                        {tmdbData.overview.length > 120 && (
              <TouchableOpacity
                onPress={() => setIsOverviewExpanded(!isOverviewExpanded)}
                style={styles.moreButton}
                activeOpacity={0.7}
              >
                <Text style={styles.moreButtonText}>
                  {isOverviewExpanded ? 'LESS' : 'MORE'}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        ) : null}

        {/* ── Section: Episodes (Season-wise thumbnails for series) ── */}
        {isSeries && (
          <View style={styles.episodesSection}>
            <View style={styles.episodesHeaderRow}>
              <Text style={styles.episodesCountTitle}>
                Episodes: {seasonEpisodes.length}/{tmdbData?.seasons?.find((s) => s.seasonNumber === selectedSeason)?.episodeCount || seasonEpisodes.length}
              </Text>
              {tmdbData?.seasons && tmdbData.seasons.length > 0 && (
                <TouchableOpacity
                  style={styles.seasonPickerPill}
                  onPress={() => setSeasonModalVisible(true)}
                  activeOpacity={0.7}
                >
                  <Text style={styles.seasonPickerPillText}>Season {selectedSeason}</Text>
                  <Ionicons name="chevron-down" size={14} color="#ffffff" style={{ marginLeft: 4 }} />
                </TouchableOpacity>
              )}
            </View>

            {isLoadingEpisodes ? (
              <View style={styles.episodesLoadingWrap}>
                <ActivityIndicator size="small" color={theme.primary} />
                <Text style={styles.episodesLoadingText}>Loading episodes...</Text>
              </View>
            ) : seasonEpisodes.length > 0 ? (
              <FlatList
                data={seasonEpisodes}
                keyExtractor={(item) => `ep-${item.seasonNumber}-${item.episodeNumber}-${item.id}`}
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.episodesListContent}
                renderItem={({ item: ep }) => {
                  const isCurrentLoading = loadingEpisodeNumber === ep.episodeNumber;
                  return (
                    <TouchableOpacity
                      style={styles.episodeCard}
                      onPress={() => handleEpisodePress(ep)}
                      activeOpacity={0.8}
                    >
                      <View style={styles.episodeThumbnailWrap}>
                        <Image
                          source={{ uri: ep.stillUrl || backdropUri || poster }}
                          style={StyleSheet.absoluteFill}
                          resizeMode="cover"
                        />
                        <View style={styles.episodePlayOverlay}>
                          {isCurrentLoading ? (
                            <ActivityIndicator size="small" color="#ffffff" />
                          ) : (
                            <Ionicons name="play" size={20} color="#ffffff" style={{ marginLeft: 2 }} />
                          )}
                        </View>
                        <TouchableOpacity
                          style={styles.episodeDownloadBtn}
                          onPress={(e) => {
                            e.stopPropagation?.();
                            handleEpisodePress(ep, 'download');
                          }}
                          activeOpacity={0.75}
                          hitSlop={8}
                          disabled={isCurrentLoading}
                          accessibilityLabel={`Download Episode ${ep.episodeNumber}`}
                        >
                          <Ionicons name="cloud-download-outline" size={16} color="#ffffff" />
                        </TouchableOpacity>
                      </View>
                      <Text style={styles.episodeCardTitle} numberOfLines={1}>
                        {ep.episodeNumber}. {ep.name}
                      </Text>
                      {ep.airDate ? (
                        <Text style={styles.episodeCardAirDate}>{ep.airDate}</Text>
                      ) : null}
                      {ep.overview ? (
                        <Text style={styles.episodeCardOverview} numberOfLines={2}>
                          {ep.overview}
                        </Text>
                      ) : null}
                    </TouchableOpacity>
                  );
                }}
              />
            ) : (
              <Text style={styles.noEpisodesText}>No episodes available for Season {selectedSeason}.</Text>
            )}
          </View>
        )}

                {/* ── Section: Trailer (Positioned BEFORE Cast) ── */}
        {(tmdbData?.trailerKey || backdropUri) && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Trailer</Text>
            <TouchableOpacity
              style={styles.trailerCard}
              onPress={handleTrailerPress}
              activeOpacity={0.8}
            >
              <Image
                source={{
                  uri: trailerThumbnailUri || backdropUri || poster || undefined,
                  cache: 'force-cache' as any,
                }}
                style={styles.trailerThumbnail}
                resizeMode="cover"
                onError={handleTrailerThumbError}
              />
              <LinearGradient
                colors={['transparent', 'rgba(0, 0, 0, 0.55)']}
                style={StyleSheet.absoluteFill}
              />
              <View style={styles.trailerPlayOverlay}>
                <Ionicons name="play" size={26} color="#ffffff" style={{ marginLeft: 3 }} />
              </View>
            </TouchableOpacity>
          </View>
        )}

        {/* ── Section: Cast ── */}
        {tmdbData?.cast && tmdbData.cast.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Cast</Text>
            <FlatList
              data={tmdbData.cast}
              keyExtractor={(item) => `cast-${item.id}`}
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.castListContent}
              renderItem={({ item }) => (
                <View style={styles.castCard}>
                  <View style={styles.castAvatarWrap}>
                    {item.profileUrl ? (
                      <Image
                        source={{ uri: item.profileUrl }}
                        style={styles.castAvatar}
                        resizeMode="cover"
                      />
                    ) : (
                      <View style={styles.castAvatarFallback}>
                        <Ionicons name="person" size={28} color="#555555" />
                      </View>
                    )}
                  </View>
                  <Text style={styles.castName} numberOfLines={2}>
                    {item.name}
                  </Text>
                  {item.character ? (
                    <Text style={styles.castCharacter} numberOfLines={2}>
                      {item.character}
                    </Text>
                  ) : null}
                </View>
              )}
            />
          </View>
        )}

        {/* ── Section: Information ── */}
        {(tmdbData || formattedDate || availableLanguages.length > 0) && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Information</Text>
            <View style={styles.infoTable}>
              {tmdbData?.releaseDateFormatted ? (
                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>Released On:</Text>
                  <Text style={styles.infoValue}>{tmdbData.releaseDateFormatted}</Text>
                </View>
              ) : formattedDate ? (
                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>Released On:</Text>
                  <Text style={styles.infoValue}>{formattedDate}</Text>
                </View>
              ) : null}

              {tmdbData?.imdbRating ? (
                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>IMDB Rating:</Text>
                  <View style={styles.ratingValueRow}>
                    <Text style={styles.infoValue}>{tmdbData.imdbRating}</Text>
                    <Ionicons name="star" size={13} color="#f5c518" style={{ marginLeft: 4 }} />
                  </View>
                </View>
              ) : null}

              {tmdbData?.genres ? (
                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>Genre:</Text>
                  <Text style={styles.infoValue}>{tmdbData.genres}</Text>
                </View>
              ) : null}

              {tmdbData?.runtimeFormatted ? (
                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>Runtime:</Text>
                  <Text style={styles.infoValue}>{tmdbData.runtimeFormatted}</Text>
                </View>
              ) : null}

              {tmdbData?.country ? (
                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>Country:</Text>
                  <Text style={styles.infoValue}>{tmdbData.country}</Text>
                </View>
              ) : null}

              {availableLanguages.length > 0 && (
                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>Languages:</Text>
                  <Text style={styles.infoValue}>{availableLanguages.join(', ')}</Text>
                </View>
              )}
            </View>
          </View>
        )}

        {/* ?? Section: Recommended Movies ?? */}
        {(() => {
          if (rawRecList.length === 0) {
            if (!hasEnabledStreamAddons && !isSeries) {
              return (
                <View style={styles.section}>
                  <View style={styles.recHeaderRow}>
                    <Text style={[styles.sectionTitle, styles.recSectionTitle]}>
                      Recommended Movies
                    </Text>
                    <View style={styles.recTagPill}>
                      <Text style={styles.recTagText}>Addons disabled</Text>
                    </View>
                  </View>
                  <TouchableOpacity
                    style={styles.recDisabledBanner}
                    activeOpacity={0.8}
                    onPress={() => router.push('/settings/addons')}
                  >
                    <View style={[styles.recDisabledIconWrap, { backgroundColor: theme.primary + "22" }]}>
                      <Ionicons name="extension-puzzle-outline" size={18} color={theme.primary} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.recDisabledText}>
                        All the addons are disabled now. If you want more recommended movies then enable/install the addons as well.
                      </Text>
                      <Text style={[styles.recDisabledAction, { color: theme.primary }]}>
                        Open Addons Settings →
                      </Text>
                    </View>
                  </TouchableOpacity>
                </View>
              );
            }
            return null;
          }

          // Show all TMDB recommendations immediately; promote addon-verified playable titles first
          const recList = [...rawRecList].sort((a, b) => {
            const aPlayable = playableRecMap[a.id] ? 1 : 0;
            const bPlayable = playableRecMap[b.id] ? 1 : 0;
            return bPlayable - aPlayable;
          });
          const verifiedCount = recList.filter((item) => Boolean(playableRecMap[item.id])).length;

          return (
            <View style={styles.section}>
              <View style={styles.recHeaderRow}>
                <Text style={[styles.sectionTitle, styles.recSectionTitle]}>
                  {isSeries ? 'Recommended Series' : 'Recommended Movies'}
                </Text>
                <View style={styles.recTagPill}>
                  <Text style={styles.recTagText}>
                    {isCheckingRecPlayability
                      ? 'Checking addons...'
                      : verifiedCount > 0
                      ? `${verifiedCount} playable via addons`
                      : 'Similar & Recommended'}
                  </Text>
                </View>
              </View>
              <FlatList
                data={recList}
                keyExtractor={(item) => `rec-${item.id}`}
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.recListContent}
                renderItem={({ item }) => (
                  <TouchableOpacity
                    style={styles.recCard}
                    activeOpacity={0.8}
                    onPress={async () => {
                      if (await isHapticsSupported()) {
                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                      }
                      const recType = isSeries ? 'series' : 'movie';
                      const syntheticId = `tmdb-${recType}-${item.id}`;
                      router.push({
                        pathname: '/torrent/details',
                        params: {
                          guid: syntheticId,
                          groupid: syntheticId,
                          title: item.title,
                          poster: item.posterUrl || '',
                          year: item.year || '',
                          type: recType,
                        },
                      });
                    }}
                  >
                    <View style={styles.recPosterWrap}>
                      {item.posterUrl ? (
                        <Image
                          source={{ uri: item.posterUrl }}
                          style={styles.recPosterImg}
                          resizeMode="cover"
                        />
                      ) : (
                        <View style={styles.recPosterFallback}>
                          <Ionicons name="film-outline" size={26} color="#555555" />
                        </View>
                      )}
                      {item.voteAverage && item.voteAverage > 0 ? (
                        <View style={styles.recRatingBadge}>
                          <Ionicons name="star" size={10} color="#F5C518" />
                          <Text style={styles.recRatingText}>
                            {item.voteAverage.toFixed(1)}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={styles.recTitle} numberOfLines={2}>
                      {item.title}
                    </Text>
                    {item.year ? (
                      <Text style={styles.recYear}>{item.year}</Text>
                    ) : null}
                  </TouchableOpacity>
                )}
              />
            </View>
          );
        })()}

        <BottomSpacing space={60} />
      </ScrollView>

      {/* ── Season Selector Modal ── */}
      <Modal
        visible={seasonModalVisible}
        animationType="fade"
        transparent
        onRequestClose={() => setSeasonModalVisible(false)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => setSeasonModalVisible(false)}>
          <Pressable style={styles.seasonModalSheet} onPress={(e) => e.stopPropagation()}>
            <View style={styles.seasonModalHeader}>
              <View style={styles.modalHandle} />
              <Text style={styles.modalTitle}>Select Season</Text>
            </View>
            <ScrollView style={styles.seasonScroll} showsVerticalScrollIndicator={false}>
              {(tmdbData?.seasons || []).map((s) => {
                const isSelected = selectedSeason === s.seasonNumber;
                return (
                  <TouchableOpacity
                    key={`season-${s.seasonNumber}`}
                    style={[styles.seasonOptionRow, isSelected && styles.seasonOptionRowSelected]}
                    onPress={() => {
                      setSelectedSeason(s.seasonNumber);
                      setSeasonModalVisible(false);
                    }}
                    activeOpacity={0.7}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.seasonOptionText, isSelected && { color: theme.primary, fontWeight: '700' }]}>
                        {s.name}
                      </Text>
                      <Text style={styles.seasonOptionSub}>{s.episodeCount} Episodes</Text>
                    </View>
                    {isSelected && <Ionicons name="checkmark-circle" size={20} color={theme.primary} />}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {/* ── Choose Quality Modal (Watch Now / Download) ── */}
      <Modal
        visible={qualityModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setQualityModalVisible(false)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => setQualityModalVisible(false)}>
          <Pressable
            style={[styles.qualityModalSheet, { paddingBottom: Math.max(insets.bottom, 20) + 10 }]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.qualityModalHeader}>
              <View style={styles.modalHandle} />
              <View style={styles.qualityModalHeaderRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.modalTitle}>
                    {qualityModalMode === 'watch' ? 'Choose Quality to Play' : 'Choose Quality to Download'}
                  </Text>
                  <Text style={styles.modalSubtitle}>
                    {filteredModalItems.length} {filteredModalItems.length === 1 ? 'quality' : 'qualities'} available •{' '}
                    {qualityModalMode === 'watch' ? 'Tap to start playback' : 'Tap to start download'}
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.modalCloseBtn}
                  onPress={() => setQualityModalVisible(false)}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <Ionicons name="close" size={20} color="#8E8E93" />
                </TouchableOpacity>
              </View>
            </View>

            {/* Language Filter Chips in Modal */}
            {availableLanguages.length > 1 && (
              <View style={styles.modalFilterContainer}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={styles.modalFilterScrollView}
                  contentContainerStyle={styles.modalFilterScroll}
                >
                  {(qualityModalMode === 'download' ? availableLanguages : ['All', ...availableLanguages]).map((lang) => {
                    const isSelected = selectedModalLanguage === lang;
                    const count = languageCounts[lang] ?? 0;
                    return (
                      <TouchableOpacity
                        key={lang}
                        style={[
                          styles.modalFilterChip,
                          isSelected && [
                            styles.modalFilterChipActive,
                            { backgroundColor: theme.primary, borderColor: theme.primary },
                          ],
                        ]}
                        onPress={() => setSelectedModalLanguage(lang)}
                        activeOpacity={0.7}
                      >
                        <Ionicons
                          name={lang === 'All' ? 'layers-outline' : 'volume-medium'}
                          size={13}
                          color={isSelected ? '#000000' : theme.primary}
                          style={{ marginRight: 2 }}
                        />
                        <Text
                          style={[
                            styles.modalFilterChipText,
                            isSelected && styles.modalFilterChipTextActive,
                          ]}
                        >
                          {lang}
                        </Text>
                        <View
                          style={[
                            styles.modalFilterChipCount,
                            isSelected && styles.modalFilterChipCountActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.modalFilterChipCountText,
                              isSelected && { color: '#000000' },
                            ]}
                          >
                            {count}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
            )}

            {filteredModalItems.length === 0 ? (
              <View style={styles.emptyFilterContainer}>
                <Ionicons name="filter-outline" size={32} color="#8E8E93" />
                <Text style={styles.emptyFilterTitle}>No qualities found for {selectedModalLanguage}</Text>
                <Text style={styles.emptyFilterSubtitle}>
                  This title may only have other audio languages available.
                </Text>
                <TouchableOpacity
                  style={[styles.emptyFilterBtn, { backgroundColor: theme.primary }]}
                  onPress={() => setSelectedModalLanguage('All')}
                >
                  <Text style={styles.emptyFilterBtnText}>Show All ({allItems.length})</Text>
                </TouchableOpacity>
              </View>
            ) : (
            <FlatList
              style={styles.qualityFlatList}
              data={filteredModalItems}
              keyExtractor={(item, index) => item.guid || `${item.infoHash}-${index}`}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.qualityListContent}
              renderItem={({ item, index }) => {
                const clean = cleanTitle(item.title);
                const qualityTag = extractQualityTag(clean);
                const meta = parseQualityMeta(clean);
                const isLast = index === allItems.length - 1;
                const isLoadingStream = loadingItem === item.guid;
                const isStartingDownload = downloadingGuid === item.guid;
                const resolvedHash = (item.infoHash || extractBtihFromMagnet(item.magnetUrl)).trim();
                const downloadInfo = activeDownloadsMap[resolvedHash] || activeDownloadsMap[item.guid];
                const isItemCompleted = downloadInfo?.status === 'completed';
                const isItemDownloading = downloadInfo?.status === 'downloading';
                const isItemPaused = downloadInfo?.status === 'paused';
                const isItemError = downloadInfo?.status === 'error';
                const isWatchMode = qualityModalMode === 'watch';

                const itemKey = item.guid || item.infoHash;
                const isCopied = copiedGuid === itemKey;
                const hasMagnet = Boolean(getMagnetUri(item));

                const onCardPrimaryPress = () => {
                  if (isWatchMode) {
                    setQualityModalVisible(false);
                    if (isItemCompleted && downloadInfo?.fileUri) {
                      router.push({
                        pathname: '/stream/player' as any,
                        params: {
                          videoUrl: downloadInfo.fileUri,
                          title: clean,
                          poster: poster ?? tmdbData?.posterUrl ?? '',
                        },
                      });
                    } else {
                      handleStream(item);
                    }
                  } else {
                    if (isItemCompleted) {
                      setQualityModalVisible(false);
                      externalPlayerService.promptPlayerSelection({
                        fileUri: downloadInfo.fileUri,
                        title: clean,
                        poster: poster ?? tmdbData?.posterUrl ?? '',
                        fileLength: downloadInfo.totalBytes,
                        onPlayInternal: () => {
                          router.push({
                            pathname: '/stream/player' as any,
                            params: {
                              videoUrl: downloadInfo.fileUri,
                              title: clean,
                              poster: poster ?? tmdbData?.posterUrl ?? '',
                            },
                          });
                        },
                      });
                    } else if (isItemDownloading) {
                      downloadService.pauseDownload(downloadInfo.id);
                    } else if (isItemPaused) {
                      downloadService.resumeDownload(downloadInfo.id);
                    } else {
                      setQualityModalVisible(false);
                      handleDownload(item);
                    }
                  }
                };

                return (
                  <TouchableOpacity
                    key={itemKey}
                    style={[
                      styles.qualityOptionCard,
                      !isWatchMode && styles.qualityOptionCardDownload,
                      isLast && styles.qualityOptionCardLast,
                      isItemCompleted && styles.qualityOptionCardCompleted,
                    ]}
                    onPress={isWatchMode ? onCardPrimaryPress : undefined}
                    disabled={!isWatchMode}
                    activeOpacity={isWatchMode ? 0.75 : 1}
                  >
                    <View style={styles.qualityCardTopRow}>
                      <View
                        style={[
                          styles.qualityPillBadge,
                          meta.is4K && styles.qualityPillBadge4K,
                          meta.is1080p && styles.qualityPillBadge1080p,
                          meta.is720p && styles.qualityPillBadge720p,
                        ]}
                      >
                        <Text
                          style={[
                            styles.qualityPillText,
                            meta.is4K && styles.qualityPillText4K,
                            meta.is1080p && styles.qualityPillText1080p,
                            meta.is720p && styles.qualityPillText720p,
                          ]}
                        >
                          {meta.resolution || qualityTag || 'HD'}
                        </Text>
                      </View>

                      <View style={styles.qualityOptionBody}>
                        <Text style={styles.qualityOptionTitle} numberOfLines={2}>
                          {clean}
                        </Text>

                        <View style={styles.qualityOptionMetaRow}>
                          {meta.fileSize ? (
                            <View style={styles.qualityMetaBadge}>
                              <Ionicons name="folder-outline" size={10} color="#8E8E93" />
                              <Text style={styles.qualityMetaBadgeText}>{meta.fileSize}</Text>
                            </View>
                          ) : null}

                          {meta.audio ? (
                            <View style={styles.qualityMetaBadge}>
                              <Ionicons name="volume-medium-outline" size={10} color="#8E8E93" />
                              <Text style={styles.qualityMetaBadgeText}>{meta.audio}</Text>
                            </View>
                          ) : null}

                          {meta.codec ? (
                            <View style={styles.qualityMetaBadge}>
                              <Text style={styles.qualityMetaBadgeText}>{meta.codec}</Text>
                            </View>
                          ) : null}

                          {meta.languages && meta.languages.length > 0 && (
                            <View style={[styles.qualityMetaBadge, { backgroundColor: theme.primary + '18', borderColor: theme.primary + '40' }]}>
                              <Ionicons name="volume-medium" size={10} color={theme.primary} />
                              <Text style={[styles.qualityMetaBadgeText, { color: theme.primary, fontWeight: '700' }]}>
                                {meta.languages.join(' + ')}
                              </Text>
                            </View>
                          )}

                          {isItemCompleted && (
                            <View style={styles.qualityDownloadedBadge}>
                              <Ionicons name="checkmark-circle" size={10} color="#00e676" />
                              <Text style={styles.qualityDownloadedText}>Downloaded</Text>
                            </View>
                          )}

                          {isItemDownloading && (
                            <View style={styles.qualityDownloadingBadge}>
                              <Ionicons name="arrow-down" size={10} color="#00e676" />
                              <Text style={styles.qualityDownloadingText}>
                                {downloadInfo.progress}% • {downloadInfo.speedFormatted || '0 Mbps'}
                              </Text>
                            </View>
                          )}

                          {isItemError && (
                            <View style={[styles.qualityDownloadingBadge, { backgroundColor: 'rgba(255, 69, 58, 0.16)', borderColor: 'rgba(255, 69, 58, 0.35)' }]}>
                              <Ionicons name="alert-circle" size={11} color="#ff453a" />
                              <Text style={[styles.qualityDownloadingText, { color: '#ff453a', flexShrink: 1 }]} numberOfLines={2}>
                                {downloadInfo.errorMessage || downloadInfo.statusDetail || 'Download failed'}
                              </Text>
                            </View>
                          )}
                        </View>
                      </View>

                      {isWatchMode && (
                        <View style={styles.qualityPlayActionWrap}>
                          {isLoadingStream ? (
                            <ActivityIndicator size="small" color={theme.primary} />
                          ) : isItemCompleted ? (
                            <View style={[styles.qualityPlayBtn, styles.qualityPlayBtnOffline]}>
                              <Ionicons name="play" size={12} color="#00e676" />
                              <Text style={[styles.qualityPlayBtnText, { color: '#00e676' }]}>Play</Text>
                            </View>
                          ) : (
                            <View style={[styles.qualityPlayBtn, { backgroundColor: theme.primary }]}>
                              <Ionicons name="play" size={12} color="#000000" />
                              <Text style={[styles.qualityPlayBtnText, { color: '#000000' }]}>Play</Text>
                            </View>
                          )}
                        </View>
                      )}
                    </View>

                    {!isWatchMode && (
                      <View style={styles.qualityDownloadActionsRow}>
                        <TouchableOpacity
                          style={[
                            styles.qualityDownloadPrimaryBtn,
                            isItemCompleted
                              ? styles.qualityDownloadBtnCompleted
                              : isItemDownloading
                              ? styles.qualityDownloadBtnActive
                              : isItemPaused
                              ? styles.qualityDownloadBtnPaused
                              : { backgroundColor: theme.primary },
                          ]}
                          onPress={onCardPrimaryPress}
                          activeOpacity={0.8}
                        >
                          {isStartingDownload ? (
                            <ActivityIndicator size="small" color="#000000" />
                          ) : isItemCompleted ? (
                            <>
                              <Ionicons name="checkmark-circle" size={14} color="#00e676" />
                              <Text style={[styles.qualityPlayBtnText, { color: '#00e676' }]}>Downloaded</Text>
                            </>
                          ) : isItemDownloading ? (
                            <>
                              <Ionicons name="pause" size={13} color="#ff9800" />
                              <Text style={[styles.qualityPlayBtnText, { color: '#ff9800' }]}>Pause</Text>
                            </>
                          ) : isItemPaused ? (
                            <>
                              <Ionicons name="play" size={13} color="#7b82ff" />
                              <Text style={[styles.qualityPlayBtnText, { color: '#7b82ff' }]}>Resume</Text>
                            </>
                          ) : (
                            <>
                              <Ionicons name="cloud-download-outline" size={14} color="#000000" />
                              <Text style={[styles.qualityPlayBtnText, { color: '#000000' }]}>Download</Text>
                            </>
                          )}
                        </TouchableOpacity>

                        {hasMagnet && (
                          <>
                            <TouchableOpacity
                              style={styles.qualityIconActionBtn}
                              onPress={() => handleOpenTorrentApp(item)}
                              activeOpacity={0.75}
                              accessibilityLabel="Open in Torrent app"
                            >
                              <Ionicons name="magnet-outline" size={16} color={theme.primary} />
                            </TouchableOpacity>

                            <TouchableOpacity
                              style={[
                                styles.qualityIconActionBtn,
                                isCopied && styles.qualityIconActionBtnCopied,
                              ]}
                              onPress={() => handleCopyMagnet(item)}
                              activeOpacity={0.75}
                              accessibilityLabel="Copy Magnet URL"
                            >
                              <Ionicons
                                name={isCopied ? 'checkmark' : 'copy-outline'}
                                size={15}
                                color={isCopied ? '#00e676' : '#E5E7EB'}
                              />
                            </TouchableOpacity>

                            <TouchableOpacity
                              style={styles.qualityTorrentFileBtn}
                              onPress={() => handleDownloadTorrentFile(item)}
                              activeOpacity={0.75}
                              disabled={downloadingTorrentFileGuid === (item.guid || item.infoHash)}
                              accessibilityLabel="Download .torrent file"
                            >
                              {downloadingTorrentFileGuid === (item.guid || item.infoHash) ? (
                                <ActivityIndicator size="small" color={theme.primary} />
                              ) : (
                                <>
                                  <Ionicons name="arrow-down-circle-outline" size={15} color="#E5E7EB" />
                                  <Text style={styles.qualityTorrentFileBtnText}>.torrent</Text>
                                </>
                              )}
                            </TouchableOpacity>
                          </>
                        )}
                      </View>
                    )}
                  </TouchableOpacity>
                );
              }}
            />
            )}
          </Pressable>
        </Pressable>
      </Modal>

      {/* ── File Picker Modal ── */}
      <Modal
        visible={pickerVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setPickerVisible(false)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => setPickerVisible(false)}>
          <Pressable style={styles.modalSheet} onPress={() => {}}>
            <View style={styles.modalHeader}>
              <View style={styles.modalHandle} />
              <Text style={styles.modalTitle}>
                {pickerMode === 'download' ? 'Select File to Download' : 'Select File to Watch'}
              </Text>
              <Text style={styles.modalSubtitle}>
                {pickerFiles.length} files found • Tap to {pickerMode === 'download' ? 'download' : 'play'}
              </Text>
            </View>

            <FlatList
              data={pickerFiles}
              keyExtractor={(f, index) => `file-${f.id ?? index}`}
              style={styles.fileList}
              showsVerticalScrollIndicator={false}
              renderItem={({ item: file, index }) => {
                const isLast = index === pickerFiles.length - 1;
                const ext = file.name.split('.').pop()?.toUpperCase() ?? '';
                return (
                  <Pressable
                    style={({ pressed }) => [
                      styles.fileRow,
                      isLast && styles.fileRowLast,
                      pressed && styles.fileRowPressed,
                    ]}
                    onPress={() => handleFilePick(file)}
                  >
                    <View style={styles.fileIconWrap}>
                      <Ionicons name="document-outline" size={22} color={theme.primary} />
                    </View>
                    <View style={styles.fileBody}>
                      <Text style={styles.fileName} numberOfLines={2}>
                        {file.name}
                      </Text>
                      <View style={styles.fileMeta}>
                        {ext ? (
                          <View style={styles.extBadge}>
                            <Text style={styles.extBadgeText}>{ext}</Text>
                          </View>
                        ) : null}
                        <Text style={styles.fileSize}>{formatFileSize(file.length)}</Text>
                      </View>
                    </View>

                    <TouchableOpacity
                      style={styles.fileDownloadBtn}
                      onPress={(e) => {
                        e.stopPropagation();
                        if (pendingItem) {
                          setPickerVisible(false);
                          executeDownload(pendingItem, file.id, file.name, file.length);
                        }
                      }}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <Ionicons name="arrow-down-circle-outline" size={24} color={theme.primary} />
                    </TouchableOpacity>

                    <Ionicons name="play-circle-outline" size={26} color="#ffffff" />
                  </Pressable>
                );
              }}
            />
          </Pressable>
        </Pressable>
      </Modal>


    </>
  );
};

// ─── Styles ───────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000000' },
  contentContainer: { paddingBottom: 30 },

  /* Backdrop Banner */
  backdropWrap: {
    width: '100%',
    height: 380,
    backgroundColor: '#000000',
    position: 'relative',
  },
  backdropImage: {
    width: '100%',
    height: '100%',
  },
  backButton: {
    position: 'absolute',
    left: 16,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 99,
    elevation: 12,
  },
  webPageButton: {
    position: 'absolute',
    right: 16,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 99,
    elevation: 12,
  },
  bookmarkButton: {
    position: 'absolute',
    right: 16,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 99,
    elevation: 12,
  },
  bookmarkButtonActive: {
    backgroundColor: 'rgba(83, 90, 255, 0.35)',
    borderWidth: 1,
    borderColor: '#535aff',
  },

  /* Title */
  titleSection: {
    paddingHorizontal: 16,
    marginTop: -20,
    marginBottom: 16,
    alignItems: 'center',
  },
  movieTitleMain: {
    fontFamily: Platform.select({
      ios: 'AvenirNext-Heavy',
      android: 'sans-serif-black',
      default: 'sans-serif-black',
    }),
    fontSize: 32,
    fontWeight: '900',
    color: '#ffffff',
    textAlign: 'center',
    letterSpacing: 1.2,
    lineHeight: 38,
    textTransform: 'uppercase',
  },

  /* Action Row (Trailer on Left, Watch Now in Center, Download on Right) */
  actionRowContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    paddingHorizontal: 16,
    marginBottom: 20,
  },
  circularActionBtn: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    flexShrink: 0,
  },
  circularActionBtnActive: {
    backgroundColor: 'rgba(83, 90, 255, 0.2)',
    borderColor: '#535aff',
  },
  circularActionBtnCompleted: {
    backgroundColor: 'rgba(0, 230, 118, 0.15)',
    borderColor: '#00e676',
  },
  watchNowBtn: {
    flex: 1,
    minWidth: 160,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ffffff',
    paddingHorizontal: 24,
    height: 50,
    borderRadius: 25,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 5,
  },
  watchNowBtnText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#000000',
    letterSpacing: 0.2,
  },

  /* Overview Paragraph */
  overviewContainer: {
    paddingHorizontal: 16,
    marginBottom: 24,
  },
  overviewText: {
    fontSize: 14,
    lineHeight: 22,
    color: 'rgba(255, 255, 255, 0.8)',
    letterSpacing: 0.1,
  },
  moreButton: {
    marginTop: 6,
    alignSelf: 'flex-start',
  },
  moreButtonText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#8E8E93',
    letterSpacing: 0.5,
  },

  /* Sections */
  section: {
    marginTop: 20,
    paddingHorizontal: 16,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#ffffff',
    letterSpacing: -0.2,
    marginBottom: 14,
  },
  variantBadge: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  variantBadgeText: {
    fontSize: 11,
    color: '#8E8E93',
    fontWeight: '600',
  },

  /* Trailer Section */
  trailerCard: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: '#1c1c1e',
    marginBottom: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  trailerThumbnail: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: '100%',
    height: '100%',
  },
  trailerPlayOverlay: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Cast & Crew */
  castListContent: {
    gap: 16,
    paddingRight: 16,
  },
  castCard: {
    width: 86,
    alignItems: 'center',
  },
  castAvatarWrap: {
    width: 72,
    height: 72,
    borderRadius: 36,
    overflow: 'hidden',
    backgroundColor: '#1c1c1e',
    marginBottom: 8,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  castAvatar: {
    width: '100%',
    height: '100%',
  },
  castAvatarFallback: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  castName: {
    fontSize: 12,
    fontWeight: '600',
    color: '#ffffff',
    textAlign: 'center',
    lineHeight: 16,
  },
  castCharacter: {
    fontSize: 11,
    color: '#8E8E93',
    textAlign: 'center',
    marginTop: 2,
    lineHeight: 14,
  },

  /* Information */
  infoTable: {
    backgroundColor: 'transparent',
    gap: 14,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  infoLabel: {
    fontSize: 14,
    fontWeight: '500',
    color: 'rgba(255, 255, 255, 0.85)',
    width: '38%',
  },
  infoValue: {
    fontSize: 14,
    fontWeight: '500',
    color: '#ffffff',
    flex: 1,
    textAlign: 'right',
  },
  ratingValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    flex: 1,
  },

  /* Torrent list */
  torrentList: {
    backgroundColor: '#1c1c1e',
    borderRadius: 16,
    overflow: 'hidden',
    ...Platform.select({
      ios: { shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.3, shadowRadius: 10 },
      android: { elevation: 6 },
    }),
  },
  torrentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#2c2c2e',
    gap: 14,
  },
  torrentRowLast: { borderBottomWidth: 0 },
  torrentRowPressed: { backgroundColor: '#535aff12' },
  torrentRowLoading: { opacity: 0.6 },
  torrentIconWrap: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  torrentBody: { flex: 1, gap: 5 },
  torrentTitle: { fontSize: 14, fontWeight: '500', color: '#ffffff', letterSpacing: -0.1, lineHeight: 20 },
  torrentMetaRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  qualityBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#535aff22',
    borderRadius: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderWidth: 1,
    borderColor: '#535aff44',
  },
  qualityBadgeText: { fontSize: 11, fontWeight: '600', color: '#7b82ff', letterSpacing: 0.3 },

  rowSpeedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(0, 230, 118, 0.15)',
    borderRadius: 5,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  rowSpeedText: { fontSize: 10, fontWeight: '700', color: '#00e676' },

  rowPeersBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(83, 90, 255, 0.2)',
    borderRadius: 5,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  rowPeersText: { fontSize: 10, fontWeight: '600', color: '#7b82ff' },

  rowProgressContainer: { marginTop: 6, gap: 4 },
  rowProgressTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.12)',
    overflow: 'hidden',
  },
  rowProgressFill: { height: '100%', borderRadius: 2 },
  rowProgressStatsText: { fontSize: 10, color: 'rgba(255,255,255,0.5)', fontWeight: '500' },

  downloadBtn: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: '#535aff15',
    alignItems: 'center',
    justifyContent: 'center',
  },
  downloadBtnActive: {
    backgroundColor: 'rgba(255, 152, 0, 0.15)',
  },
  downloadBtnCompleted: {
    backgroundColor: 'rgba(0, 230, 118, 0.15)',
  },

  searchSourcesBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(83, 90, 255, 0.15)',
    borderWidth: 1,
    borderColor: '#535aff',
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 12,
  },
  searchSourcesBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#ffffff',
  },
  browserSourcesBtn: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderColor: 'rgba(255, 255, 255, 0.2)',
  },

  noStreamsContainer: {
    backgroundColor: '#1c1c1e',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#2c2c2e',
  },
  noStreamsText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#ffffff',
    textAlign: 'center',
  },
  noStreamsSubtext: {
    fontSize: 13,
    color: '#8E8E93',
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 18,
  },
  noStreamsBtnRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 16,
    flexWrap: 'wrap',
    justifyContent: 'center',
  },

  /* Modal */
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  modalSheet: {
    backgroundColor: '#1c1c1e',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '75%',
    paddingBottom: 34,
    ...Platform.select({
      ios: { shadowColor: '#000', shadowOffset: { width: 0, height: -4 }, shadowOpacity: 0.4, shadowRadius: 20 },
      android: { elevation: 20 },
    }),
  },
  modalHeader: { alignItems: 'center', paddingTop: 12, paddingBottom: 16, paddingHorizontal: 20 },
  modalHandle: { width: 36, height: 4, backgroundColor: '#3a3a3c', borderRadius: 2, marginBottom: 16 },
  modalTitle: { fontSize: 18, fontWeight: '700', color: '#ffffff', letterSpacing: -0.3 },
  modalSubtitle: { fontSize: 13, color: '#8E8E93', marginTop: 4 },

  /* File list */
  fileList: { paddingHorizontal: 16 },
  fileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#2c2c2e',
  },
  fileRowLast: { borderBottomWidth: 0 },
  fileRowPressed: { backgroundColor: '#535aff12', borderRadius: 10 },
  fileIconWrap: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: '#535aff18', borderRadius: 10 },
  fileBody: { flex: 1, gap: 5 },
  fileName: { fontSize: 13, fontWeight: '500', color: '#ffffff', lineHeight: 18 },
  fileMeta: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  extBadge: { backgroundColor: '#2c2c2e', borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2 },
  extBadgeText: { fontSize: 10, fontWeight: '700', color: '#8E8E93', letterSpacing: 0.5 },
  fileSize: { fontSize: 12, color: '#636366' },

  fileDownloadBtn: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: '#535aff15',
    marginRight: 4,
  },

  /* Episodes Section (Series Season-wise thumbnails) */
  episodesSection: {
    marginBottom: 26,
    paddingLeft: 16,
  },
  episodesHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingRight: 16,
    marginBottom: 14,
  },
  episodesCountTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#ffffff',
    letterSpacing: -0.2,
  },
  seasonPickerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
  },
  seasonPickerPillText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#ffffff',
  },
  episodesLoadingWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 20,
  },
  episodesLoadingText: {
    fontSize: 13,
    color: '#8E8E93',
  },
  episodesListContent: {
    gap: 14,
    paddingRight: 16,
  },
  episodeCard: {
    width: 250,
  },
  episodeThumbnailWrap: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: 12,
    backgroundColor: '#252528',
    overflow: 'hidden',
    marginBottom: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  episodePlayOverlay: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  episodeDownloadBtn: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  episodeCardTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#ffffff',
    marginBottom: 2,
  },
  episodeCardAirDate: {
    fontSize: 11,
    color: '#8E8E93',
    fontWeight: '500',
    marginBottom: 4,
  },
  episodeCardOverview: {
    fontSize: 12,
    color: 'rgba(255, 255, 255, 0.65)',
    lineHeight: 16,
  },
  noEpisodesText: {
    fontSize: 13,
    color: '#8E8E93',
    paddingVertical: 10,
  },

  /* Season Modal */
  seasonModalSheet: {
    backgroundColor: '#1c1c1e',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 34,
    maxHeight: '60%',
  },
  seasonModalHeader: {
    alignItems: 'center',
    marginBottom: 16,
  },
  seasonScroll: {
    maxHeight: 320,
  },
  seasonOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
  },
  seasonOptionRowSelected: {
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
  },
  seasonOptionText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#ffffff',
  },
  seasonOptionSub: {
    fontSize: 12,
    color: '#8E8E93',
    marginTop: 2,
  },

  /* Choose Quality Modal */
  qualityModalSheet: {
    backgroundColor: '#1c1c1e',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    height: '82%',
    maxHeight: '85%',
    ...Platform.select({
      ios: { shadowColor: '#000', shadowOffset: { width: 0, height: -4 }, shadowOpacity: 0.4, shadowRadius: 20 },
      android: { elevation: 20 },
    }),
  },
  qualityFlatList: {
    flex: 1,
    width: '100%',
  },
  qualityModalHeader: {
    alignItems: 'center',
    paddingTop: 12,
    paddingBottom: 16,
    paddingHorizontal: 20,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#2c2c2e',
    marginBottom: 8,
  },
  qualityModalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
  },
  modalCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#2c2c2e',
    alignItems: 'center',
    justifyContent: 'center',
  },
  qualityListContent: {
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 16,
  },
  qualityOptionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#252528',
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginBottom: 10,
    gap: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
  },
  qualityOptionCardLast: {
    marginBottom: 4,
  },
  qualityOptionCardDownload: {
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: 10,
  },
  qualityCardTopRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  qualityDownloadActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.06)',
  },
  qualityDownloadPrimaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 36,
    borderRadius: 12,
  },
  qualityIconActionBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  qualityIconActionBtnCopied: {
    backgroundColor: 'rgba(0, 230, 118, 0.14)',
    borderColor: 'rgba(0, 230, 118, 0.45)',
  },
  qualityTorrentFileBtn: {
    height: 36,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  qualityTorrentFileBtnText: {
    color: '#E5E7EB',
    fontSize: 11,
    fontWeight: '600',
  },
  qualityOptionCardCompleted: {
    borderColor: 'rgba(0, 230, 118, 0.35)',
    backgroundColor: 'rgba(0, 230, 118, 0.05)',
  },
  qualityPillBadge: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 64,
  },
  qualityPillBadge4K: {
    backgroundColor: 'rgba(255, 179, 0, 0.15)',
    borderColor: '#ffb300',
  },
  qualityPillBadge1080p: {
    backgroundColor: 'rgba(83, 90, 255, 0.18)',
    borderColor: '#535aff',
  },
  qualityPillBadge720p: {
    backgroundColor: 'rgba(0, 195, 255, 0.15)',
    borderColor: '#00c3ff',
  },
  qualityPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#ffffff',
  },
  qualityPillText4K: {
    color: '#ffb300',
  },
  qualityPillText1080p: {
    color: '#7b82ff',
  },
  qualityPillText720p: {
    color: '#00c3ff',
  },
  qualityOptionBody: {
    flex: 1,
    gap: 5,
  },
  qualityOptionTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: '#ffffff',
    lineHeight: 18,
  },
  qualityOptionMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  qualityMetaBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#1c1c1e',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  qualityMetaBadgeText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#8E8E93',
  },
  qualityDownloadedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(0, 230, 118, 0.15)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  qualityDownloadedText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#00e676',
  },
  qualityPlayActionWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  qualityPlayBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#535aff',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
  },
  qualityPlayBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#ffffff',
  },
  qualityPlayBtnOffline: {
    backgroundColor: 'rgba(0, 230, 118, 0.15)',
    borderWidth: 1,
    borderColor: '#00e676',
  },
  qualityDownloadBtn: {
    backgroundColor: '#535aff',
  },
  qualityDownloadBtnCompleted: {
    backgroundColor: 'rgba(0, 230, 118, 0.15)',
    borderWidth: 1,
    borderColor: '#00e676',
  },
  qualityDownloadBtnActive: {
    backgroundColor: 'rgba(255, 152, 0, 0.15)',
    borderWidth: 1,
    borderColor: '#ff9800',
  },
  qualityDownloadBtnPaused: {
    backgroundColor: 'rgba(123, 130, 255, 0.15)',
    borderWidth: 1,
    borderColor: '#7b82ff',
  },
  qualityDownloadingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(0, 230, 118, 0.12)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  qualityDownloadingText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#00e676',
  },

  /* Metadata Row under title */
  metaRowText: {
    fontSize: 13,
    fontWeight: '500',
    color: '#D1D1D6',
    textAlign: 'center',
    marginTop: 6,
    letterSpacing: 0.2,
  },

  /* Ratings Row */
  ratingsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    marginTop: 10,
    flexWrap: 'wrap',
  },
  badgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  imdbLabel: {
    paddingVertical: 0,
  },
  imdbLabelText: {
    fontSize: 12,
    fontWeight: '900',
    color: '#F5C518',
    letterSpacing: -0.2,
  },
  tmdbLabel: {
    paddingVertical: 0,
  },
  tmdbLabelText: {
    fontSize: 11,
    fontWeight: '900',
    color: '#01B4E4',
    letterSpacing: -0.2,
  },
  rtLabel: {
    paddingVertical: 0,
  },
  rtLabelText: {
    fontSize: 12,
    fontWeight: '900',
    color: '#FA320A',
    letterSpacing: -0.2,
  },
  badgeScoreText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#ffffff',
  },
  popcornPill: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  popcornText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#ffffff',
  },

  /* Languages Badges Row */
  recHeaderRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 14,
  },
  recSectionTitle: {
    marginBottom: 0,
  },
  recTagPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  recTagText: {
    color: 'rgba(255, 255, 255, 0.68)',
    fontSize: 10.5,
    fontWeight: '600',
  },
  recDisabledBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  recDisabledIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recDisabledText: {
    color: 'rgba(255, 255, 255, 0.78)',
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: '500',
  },
  recDisabledAction: {
    fontSize: 12,
    fontWeight: '700',
    marginTop: 6,
  },
  streamHealthBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: 7,
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
  },
  streamHealthGreen: {
    backgroundColor: 'rgba(0, 230, 118, 0.12)',
    borderColor: 'rgba(0, 230, 118, 0.35)',
  },
  streamHealthOrange: {
    backgroundColor: 'rgba(255, 152, 0, 0.12)',
    borderColor: 'rgba(255, 152, 0, 0.35)',
  },
  streamHealthRed: {
    backgroundColor: 'rgba(255, 69, 58, 0.12)',
    borderColor: 'rgba(255, 69, 58, 0.35)',
  },
  streamHealthDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  streamHealthText: {
    fontSize: 12,
    fontWeight: '600',
  },
  languagesBadgeRow: {
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
    width: '100%',
  },
  languagesScroll: {
    width: '100%',
  },
  languagesPillsWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexGrow: 1,
    paddingHorizontal: 16,
    gap: 8,
  },
  languagesInlineHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 2,
    height: 28,
  },
  languagesHeaderLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  languagePill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderColor: 'rgba(255, 255, 255, 0.16)',
  },
  languagePillText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#ffffff',
    letterSpacing: 0.3,
  },

  /* Modal Language Filter Chips */
  modalFilterContainer: {
    flexShrink: 0,
    paddingVertical: 4,
    marginBottom: 8,
  },
  modalFilterScrollView: {
    flexGrow: 0,
    flexShrink: 0,
    height: 38,
  },
  modalFilterScroll: {
    paddingHorizontal: 16,
    paddingVertical: 2,
    gap: 8,
    alignItems: 'center',
    flexDirection: 'row',
  },
  modalFilterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#252528',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    gap: 6,
  },
  modalFilterChipActive: {
    backgroundColor: '#535aff',
    borderColor: '#535aff',
  },
  modalFilterChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#8E8E93',
    lineHeight: 16,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  modalFilterChipTextActive: {
    color: '#000000',
    fontWeight: '800',
  },
  modalFilterChipCount: {
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    paddingHorizontal: 6,
    height: 20,
    borderRadius: 10,
    minWidth: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalFilterChipCountActive: {
    backgroundColor: 'rgba(0, 0, 0, 0.22)',
  },
  modalFilterChipCountText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#8E8E93',
    lineHeight: 12,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  emptyFilterContainer: {
    paddingVertical: 36,
    paddingHorizontal: 24,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  emptyFilterTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#ffffff',
    textAlign: 'center',
    marginTop: 6,
  },
  emptyFilterSubtitle: {
    fontSize: 13,
    color: '#8E8E93',
    textAlign: 'center',
    lineHeight: 18,
  },
  recListContent: {
    gap: 12,
    paddingRight: 16,
  },
  recCard: {
    width: 118,
  },
  recPosterWrap: {
    width: 118,
    height: 176,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#1a1a1f',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    position: 'relative',
  },
  recPosterImg: {
    width: '100%',
    height: '100%',
  },
  recPosterFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recRatingBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  recRatingText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#ffffff',
  },
  recTitle: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#e5e5ea',
    marginTop: 6,
    lineHeight: 16,
  },
  recYear: {
    fontSize: 11,
    color: '#8E8E93',
    marginTop: 2,
  },
  emptyFilterBtn: {
    marginTop: 12,
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: 16,
  },
  emptyFilterBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#000000',
  },
});

export default TorrentDetails;
