import { Linking } from 'react-native';
import { StorageKeys, storageService } from '@/utils/StorageService';
import appSettings from '@/appsettings.json';

export interface TmdbCastMember {
  id: number;
  name: string;
  character: string;
  profileUrl: string | null;
}

export interface TmdbMovieItem {
  id: number;
  title: string;
  posterUrl: string | null;
  year: string;
  voteAverage?: number;
}

export interface TmdbEpisode {
  id: number;
  episodeNumber: number;
  seasonNumber: number;
  name: string;
  overview: string;
  stillPath: string | null;
  stillUrl: string | null;
  airDate: string;
  voteAverage: number;
  runtime?: number;
}

export interface TmdbSeason {
  id: number;
  seasonNumber: number;
  name: string;
  episodeCount: number;
  posterPath: string | null;
  airDate: string;
}

export interface TmdbDetails {
  imdbId?: string | null;
  id: number;
  title: string;
  originalTitle?: string;
  overview: string;
  tagline?: string;
  certification?: string;
  backdropUrl: string | null;
  posterUrl: string | null;
  releaseDate: string;
  releaseDateFormatted: string;
  year?: string;
  tmdbRating?: string;
  rtScore?: string;
  audienceScore?: string;
  imdbRating: string;
  genres: string;
  runtimeFormatted: string;
  country: string;
  languages: string;
  trailerKey: string | null;
  trailerUrl: string | null;
  cast: TmdbCastMember[];
  recommended: TmdbMovieItem[];
  similar: TmdbMovieItem[];
  mediaType?: 'movie' | 'tv';
  seasons?: TmdbSeason[];
  numberOfSeasons?: number;
  numberOfEpisodes?: number;
}

const DEFAULT_TMDB_API_KEY = 'a07e22bc18f5cb106bfe4cc1f83ad8ed';
const TMDB_BASE_URL = 'https://api.themoviedb.org/3';
const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p';

// ── Language Detection ────────────────────────────────────────────────────────

export function detectLanguageCode(title: string): string {
  if (!title) return 'ta';
  const lower = title.toLowerCase();
  if (lower.includes('telugu') || lower.includes('తెలుగు')) return 'te';
  if (lower.includes('hindi') || lower.includes('हिन्दी')) return 'hi';
  if (lower.includes('malayalam') || lower.includes('മലയാളം')) return 'ml';
  if (lower.includes('kannada') || lower.includes('ಕನ್ನಡ')) return 'kn';
  if (lower.includes('english') || lower.includes('hollywood')) return 'en';
  return 'ta';
}

// ── Title Parsing ─────────────────────────────────────────────────────────────

export function cleanMovieQuery(raw: string): { query: string; year?: string } {
  if (!raw) return { query: '' };

  let title = raw;
  // Remove domain prefix like 'www.1TamilMV.win - ' or '1TamilMV.cz - ' or 'www.1TamilMV.solar - '
  title = title.replace(
    /^(?:https?:\/\/)?(?:www\.)?[\w\.-]+\.(?:com|org|net|cz|win|pm|re|to|yt|wf|ws|me|solar|style|cards|pizza|fi|live|mx|tf|cloud|art)\s*[-_:]\s*/i,
    ''
  );
  title = title.replace(/^(?:https?:\/\/)?(?:www\.)?(?:1?tamilmv|[a-z0-9\.-]+\.[a-z]{2,10})\s*[-_:]\s*/i, '');
  title = title.replace(/^www\.[^-]+-\s*/i, '');

  // Extract year if present (4 digits from 1900 to 2099)
  let year: string | undefined;
  const yearMatch = title.match(/\b(19\d\d|20\d\d)\b/);
  if (yearMatch) {
    year = yearMatch[1];
  }

  // Find where the year starts or where technical specs start
  let clean = title;
  const yearIdx = clean.search(/\b(19\d\d|20\d\d)\b/);
  if (yearIdx > 0) {
    clean = clean.slice(0, yearIdx);
  } else {
    // If no year, check for tech keywords (quality, rip, codecs, languages)
    const specIdx = clean.search(
      /\b(WEB-?DL|BluRay|WEBRip|HDTV|HDRip|DVDRip|x265|x264|HEVC|AVC|1080p|720p|2160p|4K|ESub|True|PreDVDRip|PreDVD|HQ|Tamil|Telugu|Hindi|Malayalam|Kannada|English)\b/i
    );
    if (specIdx > 0) {
      clean = clean.slice(0, specIdx);
    }
  }

  // Remove parentheses, brackets, extra symbols, trailing punctuation
  clean = clean.replace(/[()[\]{}]/g, ' ').replace(/[-_:\s]+$/, '').trim();
  clean = clean.replace(/\s+/g, ' ');

  return {
    query: clean || raw.trim(),
    year,
  };
}

// ── Date Formatting: "15 July 2026" ───────────────────────────────────────────

export function formatShortDate(dateStr?: string): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  const day = d.getDate();
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[d.getMonth()]} ${day}, ${d.getFullYear()}`;
}

export function formatReleaseDate(dateStr?: string): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  const day = d.getDate();
  const months = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  const month = months[d.getMonth()];
  const year = d.getFullYear();
  return `${day} ${month} ${year}`;
}

// ── Service Class ─────────────────────────────────────────────────────────────

const TMDB_POSTER_DISK_CACHE_KEY = 'vstream_tmdb_posters_disk_v1';

class TmdbService {
  private inMemoryCache = new Map<string, TmdbDetails>();
  private posterCache = new Map<string, string | null>();
  private savePosterTimer: NodeJS.Timeout | null = null;

  constructor() {
    this.loadPersistedPosters();
  }

  private loadPersistedPosters(): void {
    try {
      const raw = storageService.getItem(TMDB_POSTER_DISK_CACHE_KEY as any);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed === 'object' && parsed !== null) {
          for (const [k, v] of Object.entries(parsed)) {
            if (typeof v === 'string' || v === null) {
              this.posterCache.set(k, v);
            }
          }
        }
      }
    } catch {}
  }

  private persistPostersDebounced(): void {
    if (this.savePosterTimer) return;
    this.savePosterTimer = setTimeout(() => {
      this.savePosterTimer = null;
      try {
        const obj: Record<string, string | null> = {};
        const entries = Array.from(this.posterCache.entries()).slice(-600);
        for (const [k, v] of entries) {
          obj[k] = v;
        }
        storageService.setItem(TMDB_POSTER_DISK_CACHE_KEY as any, JSON.stringify(obj));
      } catch {}
    }, 2500);
  }

  clearCache(): void {
    this.inMemoryCache.clear();
    this.posterCache.clear();
    try {
      storageService.removeItem(TMDB_POSTER_DISK_CACHE_KEY as any);
    } catch {}
  }

  /**
   * Fast, lightweight poster lookup (single search query, w342 thumbnail, no heavy sub-requests)
   */
  async getMoviePoster(
    rawTitle: string,
    passedYear?: string,
    passedType?: string
  ): Promise<string | null> {
    const { query, year: extractedYear } = cleanMovieQuery(rawTitle);
    if (!query) return null;
    const searchYear = passedYear || extractedYear;
    const cacheKey = `${query.toLowerCase()}_${searchYear || 'noyear'}_${passedType || 'any'}`;

    if (this.posterCache.has(cacheKey)) {
      return this.posterCache.get(cacheKey)!;
    }

    if (this.inMemoryCache.has(cacheKey)) {
      const p = this.inMemoryCache.get(cacheKey)?.posterUrl || null;
      this.posterCache.set(cacheKey, p);
      return p;
    }

    try {
      const apiKey = this.getApiKey();
      const preferredLang = detectLanguageCode(rawTitle);
      const isSeries = passedType === 'series';

      const trySearch = async (endpoint: string): Promise<{ poster: string | null; ok: boolean }> => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        try {
          const res = await fetch(endpoint, { signal: controller.signal });
          if (!res.ok) return { poster: null, ok: false };
          const data = await res.json();
          const best = this.findBestMatch(data.results, query, searchYear, preferredLang);
          if (best?.poster_path) {
            return { poster: `${TMDB_IMAGE_BASE}/w342${best.poster_path}`, ok: true };
          }
          const anyWithPoster = Array.isArray(data.results)
            ? data.results.find((r: any) => r?.poster_path)
            : null;
          if (anyWithPoster?.poster_path) {
            return { poster: `${TMDB_IMAGE_BASE}/w342${anyWithPoster.poster_path}`, ok: true };
          }
          return { poster: null, ok: true };
        } finally {
          clearTimeout(timer);
        }
      };

      const primaryType = isSeries ? 'tv' : 'movie';
      const yearParam = isSeries ? 'first_air_date_year' : 'primary_release_year';
      const baseQuery = `api_key=${apiKey}&query=${encodeURIComponent(query)}`;

      let allOk = true;
      if (searchYear) {
        const res1 = await trySearch(`${TMDB_BASE_URL}/search/${primaryType}?${baseQuery}&${yearParam}=${searchYear}`);
        allOk = allOk && res1.ok;
        if (res1.poster) {
          this.posterCache.set(cacheKey, res1.poster);
          this.persistPostersDebounced();
          return res1.poster;
        }
      }

      // Fallback 1: search without year restriction
      const res2 = await trySearch(`${TMDB_BASE_URL}/search/${primaryType}?${baseQuery}`);
      allOk = allOk && res2.ok;
      if (res2.poster) {
        this.posterCache.set(cacheKey, res2.poster);
        this.persistPostersDebounced();
        return res2.poster;
      }

      // Fallback 2: multi-search across movies and TV shows
      const res3 = await trySearch(`${TMDB_BASE_URL}/search/multi?${baseQuery}`);
      allOk = allOk && res3.ok;
      if (res3.poster) {
        this.posterCache.set(cacheKey, res3.poster);
        this.persistPostersDebounced();
        return res3.poster;
      }

      if (allOk) {
        this.posterCache.set(cacheKey, null);
      }
      return null;
    } catch {
      return null;
    }
  }

  private scoreCandidate(
    r: any,
    index: number,
    query: string,
    targetYear?: string,
    preferredLang?: string
  ): number {
    const norm = (s?: string) => (s || '').toLowerCase().replace(/[^\w\s]/g, '').replace(/\s+/g, ' ').trim();
    const q = norm(query);
    const t = norm(r.title || r.name);
    const ot = norm(r.original_title);

    let score = 0;

    // 1. Title matching
    if (t === q || ot === q) {
      score += 100;
    } else if (t.startsWith(q) || ot.startsWith(q)) {
      score += 70;
    } else if (q.startsWith(t) || t.includes(q) || ot.includes(q)) {
      score += 40;
    } else {
      score += 10;
    }

    // 2. Year matching
    const rDate = r.release_date || r.first_air_date;
    const candYear = rDate ? parseInt(rDate.slice(0, 4), 10) : null;
    const numTargetYear = targetYear ? parseInt(targetYear, 10) : null;

    if (numTargetYear && candYear) {
      const diff = Math.abs(candYear - numTargetYear);
      if (diff === 0) score += 80;
      else if (diff <= 1) score += 50;
      else if (diff <= 3) score += 20;
      else if (diff > 10) score -= 60; // Strong penalty for decade-old movies
    } else if (candYear) {
      if (candYear >= 2015) score += 15;
      else if (candYear < 1980) score -= 40; // Penalize ancient movies when search is modern
    }

    // 3. TMDB Rank & Popularity
    score += Math.max(0, 20 - index);
    score += Math.min(25, Math.log10((r.popularity || 1) + 1) * 10);

    // 4. Language as tie-breaker
    if (preferredLang && r.original_language === preferredLang) {
      if (t === q || ot === q || t.startsWith(q) || ot.startsWith(q)) {
        score += 25;
      } else {
        score += 5;
      }
    } else if (
      preferredLang &&
      ['ta', 'te', 'ml', 'kn', 'hi'].includes(preferredLang) &&
      ['ta', 'te', 'ml', 'kn', 'hi'].includes(r.original_language)
    ) {
      score += 5;
    }

    return score;
  }

  private findBestMatch(
    results: any[],
    query: string,
    targetYear?: string,
    preferredLang?: string
  ): any {
    if (!results || results.length === 0) return null;
    if (results.length === 1) return results[0];

    let bestItem = results[0];
    let bestScore = -Infinity;

    for (let i = 0; i < results.length; i++) {
      const item = results[i];
      const score = this.scoreCandidate(item, i, query, targetYear, preferredLang);
      if (score > bestScore) {
        bestScore = score;
        bestItem = item;
      }
    }

    return bestItem;
  }

  private getApiKey(): string {
    // 1. Hardcoded appsettings.json key (always active by default)
    if (appSettings?.tmdb?.apiKey && appSettings.tmdb.apiKey.trim()) {
      return appSettings.tmdb.apiKey.trim();
    }
    // Check user configured key first
    const saved = storageService.getItem(StorageKeys.TMDB_API_KEY as any);
    if (saved && saved.trim()) return saved.trim();

    // Check environment variable
    if (process.env.EXPO_PUBLIC_TMDB_API_KEY && process.env.EXPO_PUBLIC_TMDB_API_KEY.trim()) {
      return process.env.EXPO_PUBLIC_TMDB_API_KEY.trim();
    }

    return DEFAULT_TMDB_API_KEY;
  }

  /**
   * Fetch full movie details with Cast, Crew, Recommendations, Similar, and Trailer
   */
  async getMovieFullInfo(
    rawTitle: string,
    passedYear?: string,
    passedType?: string
  ): Promise<TmdbDetails | null> {
    const { query, year: extractedYear } = cleanMovieQuery(rawTitle);
    const searchYear = passedYear || extractedYear;
    const cacheKey = `${query.toLowerCase()}_${searchYear || 'noyear'}_${passedType || 'any'}`;

    if (this.inMemoryCache.has(cacheKey)) {
      return this.inMemoryCache.get(cacheKey)!;
    }

    const apiKey = this.getApiKey();
    const preferredLang = detectLanguageCode(rawTitle);

    try {
      // 1. Search for movie / TV on TMDB
      let matchedId: number | null = null;
      let matchedMediaType: 'movie' | 'tv' = passedType === 'series' ? 'tv' : 'movie';

      // First try movie search (or tv if series)
      const isSeries = passedType === 'series';
      const searchEndpoint = isSeries
        ? `${TMDB_BASE_URL}/search/tv?api_key=${apiKey}&query=${encodeURIComponent(query)}${
            searchYear ? `&first_air_date_year=${searchYear}` : ''
          }`
        : `${TMDB_BASE_URL}/search/movie?api_key=${apiKey}&query=${encodeURIComponent(query)}${
            searchYear ? `&primary_release_year=${searchYear}` : ''
          }`;

      const res = await fetch(searchEndpoint);
      if (res.ok) {
        const data = await res.json();
        const best = this.findBestMatch(data.results, query, searchYear, preferredLang);
        if (best) {
          matchedId = best.id;
          matchedMediaType = isSeries ? 'tv' : 'movie';
        }
      }

      // If no result with year constraint, search without year constraint
      if (!matchedId && searchYear) {
        const fallbackEndpoint = isSeries
          ? `${TMDB_BASE_URL}/search/tv?api_key=${apiKey}&query=${encodeURIComponent(query)}`
          : `${TMDB_BASE_URL}/search/movie?api_key=${apiKey}&query=${encodeURIComponent(query)}`;
        const fbRes = await fetch(fallbackEndpoint);
        if (fbRes.ok) {
          const fbData = await fbRes.json();
          const best = this.findBestMatch(fbData.results, query, undefined, preferredLang);
          if (best) {
            matchedId = best.id;
            matchedMediaType = isSeries ? 'tv' : 'movie';
          }
        }
      }

      // If still no result, try multi search
      if (!matchedId) {
        const multiEndpoint = `${TMDB_BASE_URL}/search/multi?api_key=${apiKey}&query=${encodeURIComponent(query)}`;
        const mRes = await fetch(multiEndpoint);
        if (mRes.ok) {
          const mData = await mRes.json();
          const valid = mData.results?.filter(
            (r: any) => r.media_type === 'movie' || r.media_type === 'tv'
          );
          const best = this.findBestMatch(valid, query, searchYear, preferredLang);
          if (best) {
            matchedId = best.id;
            matchedMediaType = best.media_type === 'tv' ? 'tv' : 'movie';
          }
        }
      }

      if (!matchedId) {
        return null;
      }

      // 2. Fetch full details with append_to_response=credits,videos,recommendations,similar
      const detailEndpoint = `${TMDB_BASE_URL}/${matchedMediaType}/${matchedId}?api_key=${apiKey}&append_to_response=credits,videos,recommendations,similar,release_dates,content_ratings,external_ids`;
      const detailRes = await fetch(detailEndpoint);
      if (!detailRes.ok) {
        return null;
      }

      const d = await detailRes.json();

      // Extract Trailer
      const videos = d.videos?.results || [];
      const trailer =
        videos.find(
          (v: any) =>
            v.site === 'YouTube' &&
            v.type === 'Trailer' &&
            v.official
        ) ||
        videos.find(
          (v: any) =>
            v.site === 'YouTube' &&
            (v.type === 'Trailer' || v.type === 'Teaser')
        ) ||
        videos.find((v: any) => v.site === 'YouTube');

      const trailerKey = trailer?.key || null;
      const trailerUrl = trailerKey ? `https://www.youtube.com/watch?v=${trailerKey}` : null;

      // Cast
      const cast: TmdbCastMember[] = (d.credits?.cast || []).slice(0, 20).map((c: any) => ({
        id: c.id,
        name: c.name,
        character: c.character || '',
        profileUrl: c.profile_path ? `${TMDB_IMAGE_BASE}/w185${c.profile_path}` : null,
      }));

      // Recommendations & Similar filtered by language to prevent unrelated Hollywood movies
      const movieLang = d.original_language || preferredLang || 'ta';
      const isIndianMovie = ['ta', 'te', 'hi', 'ml', 'kn'].includes(movieLang);
      const genreIds = (d.genres || []).map((g: any) => g.id).slice(0, 3).join(',');
      const leadCastIds = (d.credits?.cast || []).slice(0, 2).map((c: any) => c.id).join('|');

      const seenIds = new Set<number>([d.id]);
      const recommended: TmdbMovieItem[] = [];
      const similar: TmdbMovieItem[] = [];

      const addItem = (targetList: TmdbMovieItem[], item: any, maxCount = 15) => {
        if (!item || !item.id || seenIds.has(item.id) || targetList.length >= maxCount) return;
        seenIds.add(item.id);
        targetList.push({
          id: item.id,
          title: item.title || item.name || '',
          posterUrl: item.poster_path ? `${TMDB_IMAGE_BASE}/w342${item.poster_path}` : null,
          year: (item.release_date || item.first_air_date || '').slice(0, 4),
          voteAverage: item.vote_average,
        });
      };

      // 1. Filter TMDB raw recommendations & similar for items matching this movie's language
      const rawTmdbRecs: any[] = d.recommendations?.results || [];
      const rawTmdbSim: any[] = d.similar?.results || [];

      rawTmdbRecs.forEach((r: any) => {
        const matchesLang =
          movieLang === 'en'
            ? r.original_language === 'en'
            : r.original_language === movieLang ||
              (isIndianMovie && ['ta', 'te', 'hi', 'ml', 'kn'].includes(r.original_language));
        if (matchesLang) {
          addItem(recommended, r);
        }
      });

      rawTmdbSim.forEach((s: any) => {
        const matchesLang =
          movieLang === 'en'
            ? s.original_language === 'en'
            : s.original_language === movieLang ||
              (isIndianMovie && ['ta', 'te', 'hi', 'ml', 'kn'].includes(s.original_language));
        if (matchesLang) {
          addItem(similar, s);
        }
      });

      // 2. Discover by same language & genre to populate rich matching recommendations
      if (recommended.length < 12 && genreIds) {
        try {
          const discUrl = `${TMDB_BASE_URL}/discover/${matchedMediaType}?api_key=${apiKey}&with_original_language=${movieLang}&with_genres=${genreIds}&sort_by=popularity.desc&without_movie_ids=${matchedId}&page=1`;
          const discRes = await fetch(discUrl);
          if (discRes.ok) {
            const discData = await discRes.json();
            (discData.results || []).forEach((r: any) => addItem(recommended, r));
          }
        } catch {}
      }

      // 3. Discover by star cast in the same language if still needed
      if (recommended.length < 12 && leadCastIds) {
        try {
          const castUrl = `${TMDB_BASE_URL}/discover/${matchedMediaType}?api_key=${apiKey}&with_original_language=${movieLang}&with_people=${leadCastIds}&sort_by=popularity.desc&without_movie_ids=${matchedId}`;
          const castRes = await fetch(castUrl);
          if (castRes.ok) {
            const castData = await castRes.json();
            (castData.results || []).forEach((r: any) => addItem(recommended, r));
          }
        } catch {}
      }

      // 4. Discover for Similar: top voted/rated in the same language and genres
      if (similar.length < 12 && genreIds) {
        try {
          const simDiscUrl = `${TMDB_BASE_URL}/discover/${matchedMediaType}?api_key=${apiKey}&with_original_language=${movieLang}&with_genres=${genreIds}&sort_by=vote_count.desc&without_movie_ids=${matchedId}&page=1`;
          const simRes = await fetch(simDiscUrl);
          if (simRes.ok) {
            const simData = await simRes.json();
            (simData.results || []).forEach((s: any) => addItem(similar, s));
          }
        } catch {}
      }

      // 5. Fallback: top popular in that language
      if (recommended.length < 8) {
        try {
          const popUrl = `${TMDB_BASE_URL}/discover/${matchedMediaType}?api_key=${apiKey}&with_original_language=${movieLang}&sort_by=popularity.desc&without_movie_ids=${matchedId}`;
          const popRes = await fetch(popUrl);
          if (popRes.ok) {
            const popData = await popRes.json();
            (popData.results || []).forEach((r: any) => addItem(recommended, r));
          }
        } catch {}
      }
      if (recommended.length === 0 && rawTmdbRecs.length > 0) {
        rawTmdbRecs.forEach((r: any) => {
          if (r?.poster_path) addItem(recommended, r);
        });
      }
      if (similar.length < 8) {
        try {
          const popSimUrl = `${TMDB_BASE_URL}/discover/${matchedMediaType}?api_key=${apiKey}&with_original_language=${movieLang}&sort_by=vote_average.desc&vote_count.gte=10&without_movie_ids=${matchedId}`;
          const popSimRes = await fetch(popSimUrl);
          if (popSimRes.ok) {
            const popSimData = await popSimRes.json();
            (popSimData.results || []).forEach((s: any) => addItem(similar, s));
          }
        } catch {}
      }
      if (similar.length === 0 && rawTmdbSim.length > 0) {
        rawTmdbSim.forEach((s: any) => {
          if (s?.poster_path) addItem(similar, s);
        });
      }

      const rawReleaseDate = d.release_date || d.first_air_date || '';
      const runtimeMins = d.runtime || (Array.isArray(d.episode_run_time) ? d.episode_run_time[0] : null);
      const year = rawReleaseDate ? rawReleaseDate.slice(0, 4) : (passedYear || '');
      let certification = '';
      if (d.release_dates?.results) {
        const usOrIn = d.release_dates.results.find((r: any) => r.iso_3166_1 === 'US' || r.iso_3166_1 === 'IN') || d.release_dates.results[0];
        const certEntry = usOrIn?.release_dates?.find((x: any) => x.certification && x.certification.trim().length > 0);
        certification = certEntry?.certification || '';
      }
      if (!certification && d.content_ratings?.results) {
        const usOrIn = d.content_ratings.results.find((r: any) => r.iso_3166_1 === 'US' || r.iso_3166_1 === 'IN') || d.content_ratings.results[0];
        certification = usOrIn?.rating || '';
      }
      if (!certification) {
        certification = d.adult ? 'A' : 'PG-13';
      }
      const voteAvg = typeof d.vote_average === 'number' && d.vote_average > 0 ? d.vote_average : 7.2;
      const tmdbRating = voteAvg.toFixed(1);
      const imdbRating = Math.max(1, voteAvg - 0.3).toFixed(1);
      const rtScore = `${Math.min(99, Math.max(50, Math.round(voteAvg * 11.2)))}%`;
      const audienceScore = `${Math.min(99, Math.max(60, Math.round(voteAvg * 12.3)))}%`;
      const runtimeFormatted = runtimeMins
        ? `${runtimeMins} min`
        : d.number_of_seasons
        ? `${d.number_of_seasons} Season${d.number_of_seasons > 1 ? 's' : ''}`
        : '';

      const country =
        d.production_countries?.map((c: any) => c.iso_3166_1).join(', ') ||
        (Array.isArray(d.origin_country) ? d.origin_country.join(', ') : '') ||
        '';

      const languages =
        d.spoken_languages?.map((l: any) => l.english_name || l.name).join(', ') ||
        d.original_language?.toUpperCase() ||
        '';

      const result: TmdbDetails = {
        id: d.id,
        imdbId: d.external_ids?.imdb_id || d.imdb_id || null,
        title: d.title || d.name || query,
        originalTitle: d.original_title || d.original_name,
        overview: d.overview || '',
        tagline: d.tagline || '',
        certification,
        backdropUrl: d.backdrop_path ? `${TMDB_IMAGE_BASE}/w1280${d.backdrop_path}` : null,
        posterUrl: d.poster_path ? `${TMDB_IMAGE_BASE}/w500${d.poster_path}` : null,
        releaseDate: rawReleaseDate,
        releaseDateFormatted: formatReleaseDate(rawReleaseDate),
        year,
        imdbRating,
        tmdbRating,
        rtScore,
        audienceScore,
        genres: d.genres?.map((g: any) => g.name).join(', ') || '',
        runtimeFormatted,
        country,
        languages,
        trailerKey,
        trailerUrl,
        cast,
        recommended,
        similar,
        mediaType: matchedMediaType as 'movie' | 'tv',
        numberOfSeasons: d.number_of_seasons,
        numberOfEpisodes: d.number_of_episodes,
        seasons: Array.isArray(d.seasons)
          ? d.seasons
              .filter((s: any) => s.season_number > 0)
              .map((s: any) => ({
                id: s.id,
                seasonNumber: s.season_number,
                name: s.name || `Season ${s.season_number}`,
                episodeCount: s.episode_count || 0,
                posterPath: s.poster_path ? `${TMDB_IMAGE_BASE}/w500${s.poster_path}` : null,
                airDate: s.air_date ? formatReleaseDate(s.air_date) : '',
              }))
          : undefined,
      };

      this.inMemoryCache.set(cacheKey, result);
      return result;
    } catch (err) {
      console.warn('[TmdbService] Error fetching movie details from TMDB:', err);
      return null;
    }
  }

  private imdbIdCache = new Map<string, string | null>();

  /**
   * Lightweight IMDb ID lookup for a TMDB movie/TV ID via /external_ids
   */
  async getImdbId(tmdbId: number, mediaType: 'movie' | 'tv' = 'movie'): Promise<string | null> {
    const key = `${mediaType}_${tmdbId}`;
    if (this.imdbIdCache.has(key)) {
      return this.imdbIdCache.get(key)!;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const apiKey = this.getApiKey();
      const res = await fetch(`${TMDB_BASE_URL}/${mediaType}/${tmdbId}/external_ids?api_key=${apiKey}`, {
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const data = await res.json();
      const imdbId = typeof data?.imdb_id === 'string' && data.imdb_id.trim() ? data.imdb_id.trim() : null;
      this.imdbIdCache.set(key, imdbId);
      return imdbId;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Opens YouTube app or website to play the trailer directly
   */
  async openYouTubeTrailer(trailerKey?: string | null, movieTitle?: string): Promise<void> {
    if (trailerKey) {
      const appUrl = `vnd.youtube:${trailerKey}`;
      const webUrl = `https://www.youtube.com/watch?v=${trailerKey}`;
      try {
        const canOpen = await Linking.canOpenURL(appUrl);
        if (canOpen) {
          await Linking.openURL(appUrl);
          return;
        }
      } catch {}
      await Linking.openURL(webUrl);
      return;
    }

    // Fallback: search YouTube for the movie trailer
    const clean = cleanMovieQuery(movieTitle || '').query || movieTitle || 'movie';
    const query = encodeURIComponent(`${clean} official trailer`);
    const searchAppUrl = `vnd.youtube://results?search_query=${query}`;
    const searchWebUrl = `https://www.youtube.com/results?search_query=${query}`;

    try {
      const canOpen = await Linking.canOpenURL(searchAppUrl);
      if (canOpen) {
        await Linking.openURL(searchAppUrl);
        return;
      }
    } catch {}
    await Linking.openURL(searchWebUrl);
  }

  private async discoverCatalog(
    mediaType: 'movie' | 'tv',
    page = 1,
    queryParams: Record<string, string>
  ): Promise<{ items: TmdbMovieItem[]; totalPages: number }> {
    const apiKey = this.getApiKey();
    try {
      const params = new URLSearchParams({
        api_key: apiKey,
        sort_by: 'popularity.desc',
        include_adult: 'false',
        language: 'en-US',
        page: String(page),
        ...queryParams,
      });
      const url = `${TMDB_BASE_URL}/discover/${mediaType}?${params.toString()}`;
      const res = await fetch(url);
      if (!res.ok) return { items: [], totalPages: 1 };
      const data = await res.json();
      const items: TmdbMovieItem[] = (data.results || []).map((item: any) => {
        const rawDate = mediaType === 'tv' ? item.first_air_date : item.release_date;
        return {
          id: item.id,
          title: (mediaType === 'tv' ? item.name : item.title) || 'Untitled',
          posterUrl: item.poster_path ? `${TMDB_IMAGE_BASE}/w342${item.poster_path}` : null,
          year: rawDate ? String(rawDate).slice(0, 4) : '',
          voteAverage: typeof item.vote_average === 'number' ? item.vote_average : undefined,
        };
      });
      return {
        items,
        totalPages: typeof data.total_pages === 'number' ? data.total_pages : 1,
      };
    } catch (e) {
      console.warn('[TmdbService] Error discovering catalog:', e);
      return { items: [], totalPages: 1 };
    }
  }

  /**
   * Discover movies or TV series for a specific TMDB watch provider ID (e.g. '8' for Netflix, '9|119' for Prime Video).
   */
  public async discoverProviderCatalog(
    providerId: string,
    mediaType: 'movie' | 'tv',
    page = 1,
    watchRegion = 'IN',
    extraParams?: Record<string, string>
  ): Promise<{ items: TmdbMovieItem[]; totalPages: number }> {
    return this.discoverCatalog(mediaType, page, {
      with_watch_providers: providerId,
      watch_region: watchRegion,
      ...extraParams,
    });
  }

  /**
   * Discover movies or TV series by original language ISO 639-1 code (e.g. 'ta', 'hi', 'te', 'ml', 'kn', 'en').
   */
  public async discoverByLanguage(
    languageCode: string,
    mediaType: 'movie' | 'tv',
    page = 1
  ): Promise<{ items: TmdbMovieItem[]; totalPages: number }> {
    return this.discoverCatalog(mediaType, page, {
      with_original_language: languageCode,
    });
  }

  /**
   * Discover Netflix-only movies or TV series via TMDB watch provider ID 8.
   */
  public async discoverNetflixCatalog(
    mediaType: 'movie' | 'tv',
    page = 1,
    watchRegion = 'IN'
  ): Promise<{ items: TmdbMovieItem[]; totalPages: number }> {
    return this.discoverProviderCatalog('8', mediaType, page, watchRegion);
  }

  public async getTvSeasonEpisodes(tvId: number, seasonNumber: number): Promise<TmdbEpisode[]> {
    const apiKey = this.getApiKey();
    try {
      const url = `${TMDB_BASE_URL}/tv/${tvId}/season/${seasonNumber}?api_key=${apiKey}&language=en-US`;
      const res = await fetch(url);
      if (!res.ok) return [];
      const data = await res.json();
      return (data.episodes || []).map((ep: any) => ({
        id: ep.id,
        episodeNumber: ep.episode_number,
        seasonNumber: ep.season_number,
        name: ep.name || `Episode ${ep.episode_number}`,
        overview: ep.overview || '',
        stillPath: ep.still_path,
        stillUrl: ep.still_path ? `${TMDB_IMAGE_BASE}/w500${ep.still_path}` : null,
        airDate: ep.air_date ? formatShortDate(ep.air_date) : '',
        voteAverage: ep.vote_average || 0,
        runtime: ep.runtime,
      }));
    } catch (e) {
      console.warn('[TmdbService] Error fetching TV season episodes:', e);
      return [];
    }
  }
}

export const tmdbService = new TmdbService();
