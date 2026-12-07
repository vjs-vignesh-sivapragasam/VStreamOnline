import React, { createContext, useContext, useState, useRef, useCallback, useMemo, ReactNode } from 'react';
import { youTubeService, YouTubeVideoDetails, YouTubeVideoItem } from '@/services/YouTubeService';
import { dataConsumptionService } from '@/services/DataConsumptionService';
import { youTubeHistoryService } from '@/services/YouTubeHistoryService';

export interface ActiveYouTubeVideo {
  id: string;
  title: string;
  channel: string;
  thumbnail: string;
  duration?: string;
  views?: string;
  published?: string;
}

export interface YouTubePlayerContextType {
  currentVideo: ActiveYouTubeVideo | null;
  videoDetails: YouTubeVideoDetails | null;
  streamUrl: string | null;
  isPlaying: boolean;
  isBuffering: boolean;
  isMinimized: boolean;
  currentTime: number;
  duration: number;
  seekTarget: number | null;
  playbackError: string | null;
  currentQuality: string;
  playbackSpeed: number;
  isLooping: boolean;
  availableQualities: string[];
  setPlaybackSpeed: (speed: number) => void;
  setIsLooping: (loop: boolean) => void;
  changeQuality: (quality: string) => Promise<void>;
  playVideo: (video: ActiveYouTubeVideo) => Promise<void>;
  pauseVideo: () => void;
  resumeVideo: () => void;
  togglePlay: () => void;
  minimize: () => void;
  expand: () => void;
  close: () => void;
  seekTo: (seconds: number) => void;
  clearSeekTarget: () => void;
  updateProgress: (currentTime: number, duration: number) => void;
  setIsBuffering: (buffering: boolean) => void;
  setPlaybackError: (error: string | null) => void;
  handlePlayerError: (error: string) => void;
  retryStream: () => void;
  isShortsVisible: boolean;
  activeShortIndex: number;
  shortsList: ActiveYouTubeVideo[];
  playShort: (short: ActiveYouTubeVideo, feed?: ActiveYouTubeVideo[]) => void;
  closeShorts: () => void;
  setActiveShortIndex: (index: number) => void;
}

export interface YouTubePlayerActionsContextType {
  playVideo: (video: ActiveYouTubeVideo) => Promise<void>;
  playShort: (short: ActiveYouTubeVideo, feed?: ActiveYouTubeVideo[]) => void;
  pauseVideo: () => void;
  resumeVideo: () => void;
  togglePlay: () => void;
  minimize: () => void;
  expand: () => void;
  close: () => void;
}

const YouTubePlayerContext = createContext<YouTubePlayerContextType | null>(null);
const YouTubePlayerActionsContext = createContext<YouTubePlayerActionsContextType | null>(null);

// Always prefer muxed audio+video progressive streams so video never plays without audio
function pickMuxedFormat(formats: YouTubeVideoDetails['formats'] | undefined, targetQuality: string) {
  const progressiveList = (formats?.progressive || []).filter((f) => f.hasAudio !== false && (f.url || f.proxyUrl));
  if (progressiveList.length === 0) return null;

  if (targetQuality === 'Auto') {
    return (
      progressiveList.find((f) => f.quality && (f.quality.includes('720') || f.quality.includes('1080'))) ||
      progressiveList.find((f) => f.quality && (f.quality.includes('480') || f.quality.includes('360'))) ||
      progressiveList[0]
    );
  }

  const cleanQuality = targetQuality.replace(/D/g, '') || '480';
  const exact = progressiveList.find((f) => f.quality && f.quality.includes(cleanQuality));
  if (exact) return exact;

  const targetNum = parseInt(cleanQuality, 10) || 480;
  const sorted = [...progressiveList].sort((a, b) => {
    const numA = parseInt((a.quality.match(/d+/) || ['360'])[0], 10);
    const numB = parseInt((b.quality.match(/d+/) || ['360'])[0], 10);
    return Math.abs(numA - targetNum) - Math.abs(numB - targetNum);
  });
  return sorted[0];
}

export const YouTubePlayerProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [currentVideo, setCurrentVideo] = useState<ActiveYouTubeVideo | null>(null);
  const [videoDetails, setVideoDetails] = useState<YouTubeVideoDetails | null>(null);
  const [streamUrl, setStreamUrl] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [seekTarget, setSeekTarget] = useState<number | null>(null);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [currentQuality, setCurrentQuality] = useState<string>('480p');
  const [playbackSpeed, setPlaybackSpeedState] = useState<number>(1.0);
  const [isLooping, setIsLooping] = useState<boolean>(false);
  const [isShortsVisible, setIsShortsVisible] = useState(false);
  const [activeShortIndex, setActiveShortIndex] = useState(0);
  const [shortsList, setShortsList] = useState<ActiveYouTubeVideo[]>([]);

  const activeVideoIdRef = useRef<string | null>(null);
  const fallbackCountRef = useRef<number>(0);
  const lastTrackTimeRef = useRef<number>(0);
  const lastUiTimeRef = useRef<number>(0);

  const playVideo = useCallback(async (video: ActiveYouTubeVideo) => {
    console.log(`[YouTubePlayer] ▶️ playVideo requested for ID: "${video.id}", Title: "${video.title}"`);
    activeVideoIdRef.current = video.id;
    youTubeHistoryService.addToHistory(video).catch(() => {});
    fallbackCountRef.current = 0;
    lastTrackTimeRef.current = 0;
    setCurrentVideo(video);
    setVideoDetails(null);
    setStreamUrl(null);
    setPlaybackError(null);
    setCurrentQuality('480p');
    setPlaybackSpeedState(1.0);
    setCurrentTime(0);
    setDuration(0);
    setIsBuffering(true);
    setIsPlaying(true);
    setIsMinimized(false);

    try {
      console.log(`[YouTubePlayer] ⏳ Calling youTubeService.getVideoDetails for: ${video.id}`);
      const details = await youTubeService.getVideoDetails(video.id);

      if (activeVideoIdRef.current !== video.id) {
        console.log(`[YouTubePlayer] ⏹️ Active video ID changed, discarding result for ${video.id}`);
        return;
      }

      console.log(`[YouTubePlayer] ✅ Received videoDetails for: ${video.id}`);
      setVideoDetails(details);
      if (details.title && details.title !== 'YouTube Video') {
        youTubeHistoryService.addToHistory({
          id: video.id,
          title: details.title,
          channel: details.channel || video.channel,
          thumbnail: details.thumbnail || video.thumbnail,
          duration: details.duration ? `${Math.floor(details.duration / 60)}:${(details.duration % 60).toString().padStart(2, '0')}` : video.duration,
          views: details.views ? details.views.toLocaleString() : video.views,
        }).catch(() => {});
      }
      if (details.duration) {
        setDuration(details.duration);
      }

      // Always pick a muxed audio+video progressive stream (never silent videoAdaptive)
      const chosenFormat = pickMuxedFormat(details.formats, '480');

      if (!chosenFormat) {
        const errMsg = 'No playable format returned from streaming engine';
        console.error(`[YouTubePlayer] ❌ ${errMsg}`);
        setPlaybackError(errMsg);
        setIsBuffering(false);
        return;
      }

      const selectedUrl = chosenFormat.url || chosenFormat.proxyUrl || null;
      console.log(`[YouTubePlayer] 🚀 Setting active streamUrl: ${selectedUrl ? selectedUrl.substring(0, 85) + '...' : 'null'}`);
      setStreamUrl(selectedUrl);
    } catch (err: any) {
      console.warn(`[YouTubePlayer] ⚠️ playVideo error:`, err?.message || err);
      setPlaybackError(err?.message || 'Could not load video stream');
      setIsBuffering(false);
    }
  }, []);

  const retryStream = useCallback(() => {
    console.log('[YouTubePlayer] 🔄 retryStream triggered');
    if (!videoDetails) {
      if (currentVideo) {
        playVideo(currentVideo);
      }
      return;
    }

    const chosenFormat = pickMuxedFormat(videoDetails.formats, currentQuality);

    if (!chosenFormat) return;

    // Toggle between direct CDN URL and proxy URL
    if (streamUrl === chosenFormat.url && chosenFormat.proxyUrl) {
      console.log('[YouTubePlayer] 🔄 Switching to local engine proxy URL...');
      setStreamUrl(chosenFormat.proxyUrl);
      setPlaybackError(null);
      setIsBuffering(true);
    } else if (chosenFormat.url) {
      console.log('[YouTubePlayer] 🔄 Switching to direct CDN URL...');
      setStreamUrl(chosenFormat.url);
      setPlaybackError(null);
      setIsBuffering(true);
    } else {
      console.log('[YouTubePlayer] 🔄 Reloading stream URL...');
      const cur = streamUrl;
      setStreamUrl(null);
      setTimeout(() => setStreamUrl(cur), 200);
      setPlaybackError(null);
      setIsBuffering(true);
    }
  }, [videoDetails, currentVideo, playVideo, streamUrl]);

  const handlePlayerError = useCallback(
    (errorMsg: string) => {
      console.warn('[YouTubePlayer] ⚠️ handlePlayerError triggered with:', errorMsg);
      if (!videoDetails) {
        setPlaybackError(errorMsg);
        setIsBuffering(false);
        return;
      }

      const chosenFormat = pickMuxedFormat(videoDetails.formats, currentQuality);

      if (!chosenFormat) {
        setPlaybackError(errorMsg);
        setIsBuffering(false);
        return;
      }

      // Auto-fallback: if currently on proxyUrl, switch to direct CDN URL
      if (streamUrl === chosenFormat.proxyUrl && chosenFormat.url && fallbackCountRef.current === 0) {
        console.log('[YouTubePlayer] 🔄 Auto-fallback from proxy to direct CDN URL...');
        fallbackCountRef.current += 1;
        setStreamUrl(chosenFormat.url);
        setPlaybackError(null);
        setIsBuffering(true);
        return;
      }

      // Auto-fallback: if currently on direct CDN URL, switch to proxyUrl
      if (streamUrl === chosenFormat.url && chosenFormat.proxyUrl && fallbackCountRef.current === 0) {
        console.log('[YouTubePlayer] 🔄 Auto-fallback from direct CDN to proxy URL...');
        fallbackCountRef.current += 1;
        setStreamUrl(chosenFormat.proxyUrl);
        setPlaybackError(null);
        setIsBuffering(true);
        return;
      }

      setPlaybackError(errorMsg);
      setIsBuffering(false);
    },
    [videoDetails, streamUrl]
  );

  const pauseVideo = useCallback(() => {
    console.log('[YouTubePlayer] ⏸️ pauseVideo called');
    setIsPlaying(false);
  }, []);

  const resumeVideo = useCallback(() => {
    console.log('[YouTubePlayer] ▶️ resumeVideo called');
    setIsPlaying(true);
  }, []);

  const togglePlay = useCallback(() => {
    setIsPlaying((prev) => {
      console.log('[YouTubePlayer] ⏯️ togglePlay -> now:', !prev ? 'playing' : 'paused');
      return !prev;
    });
  }, []);



  const expand = useCallback(() => {
    console.log('[YouTubePlayer] 🔼 expand to full watch screen');
    setIsMinimized(false);
  }, []);

  const close = useCallback(() => {
    console.log('[YouTubePlayer] ✖️ close player completely');
    activeVideoIdRef.current = null;
    setCurrentVideo(null);
    setVideoDetails(null);
    setStreamUrl(null);
    setPlaybackError(null);
    setCurrentQuality('480p');
    setPlaybackSpeedState(1.0);
    setIsLooping(false);
    setIsPlaying(false);
    setIsBuffering(false);
    setIsMinimized(false);
    setCurrentTime(0);
    setDuration(0);
  }, []);

  const minimize = useCallback(() => {
    console.log('[YouTubePlayer] 🔽 minimize called -> switching to floating miniplayer');
    setIsMinimized(true);
  }, []);

  const playShort = useCallback((short: ActiveYouTubeVideo, _feed?: ActiveYouTubeVideo[]) => {
    // Shorts mode disabled: route directly to standard YouTube Watch screen
    playVideo(short);
  }, [playVideo]);

  const closeShorts = useCallback(() => {
    setIsShortsVisible(false);
  }, []);

  const availableQualities = useMemo(() => {
    const qualities = new Set<string>();
    qualities.add('Auto');

    const allFormats = [
      ...(videoDetails?.formats?.progressive || []),
      ...(videoDetails?.formats?.videoAdaptive || []),
    ];

    allFormats.forEach((f) => {
      if (f.quality) {
        const match = f.quality.match(/\d+p/);
        if (match) {
          qualities.add(match[0]);
        } else if (f.quality && f.quality !== 'Standard') {
          qualities.add(f.quality);
        }
      }
    });

    // Always include standard YouTube quality choices so the user can freely select
    const standardQualities = ['1080p', '720p', '480p', '360p', '240p', '144p'];
    standardQualities.forEach((q) => qualities.add(q));

    const standardOrder = ['Auto', '2160p', '1440p', '1080p', '720p', '480p', '360p', '240p', '144p'];
    return standardOrder.filter((q) => qualities.has(q));
  }, [videoDetails]);

  const changeQuality = useCallback(
    async (quality: string) => {
      try {
        console.log(`[YouTubePlayer] 🎯 changeQuality requested: ${quality}`);
        setCurrentQuality(quality);

        if (!videoDetails?.formats) return;

        // Preserve current playback position accurately
        const resumePosition = currentTime;
        console.log(`[YouTubePlayer] ⏱️ Preserving playback position: ${resumePosition}s`);

        const chosenFormat = pickMuxedFormat(videoDetails.formats, quality);

        if (!chosenFormat) {
          console.warn(`[YouTubePlayer] ⚠️ No format found specifically matching ${quality}`);
          return;
        }

        const targetUrl = chosenFormat.url || chosenFormat.proxyUrl;
        console.log(`[YouTubePlayer] 🔄 New format chosen: ${chosenFormat.quality} (${chosenFormat.container})`);

        if (!targetUrl || targetUrl === streamUrl) {
          console.log(`[YouTubePlayer] ℹ️ Already playing this URL or targetUrl empty, skipping reload`);
          return;
        }

        // Seamlessly switch stream and queue seek to resumePosition
        setSeekTarget(resumePosition);
        setStreamUrl(targetUrl);
        setIsBuffering(true);
        setPlaybackError(null);
      } catch (err) {
        console.error('[YouTubePlayer] ❌ Error in changeQuality:', err);
      }
    },
    [videoDetails, currentTime, streamUrl]
  );

  const setPlaybackSpeed = useCallback((speed: number) => {
    console.log(`[YouTubePlayer] ⚡ setPlaybackSpeed to: ${speed}x`);
    setPlaybackSpeedState(speed);
  }, []);

  const seekTo = useCallback((seconds: number) => {
    console.log('[YouTubePlayer] ⏩ seekTo:', seconds);
    setSeekTarget(seconds);
    setCurrentTime(seconds);
  }, []);

  const clearSeekTarget = useCallback(() => {
    setSeekTarget(null);
  }, []);

  const updateProgress = useCallback((cur: number, dur: number) => {
    if (cur > 0) {
      setPlaybackError((prev) => (prev ? null : prev));
    }
    if (cur === 0 || Math.abs(cur - lastUiTimeRef.current) >= 0.8) {
      lastUiTimeRef.current = cur;
      setCurrentTime(cur);
    }
    if (dur > 0) {
      setDuration((prev) => (Math.abs(prev - dur) >= 1 ? dur : prev));
    }

    // Track streaming data consumption incrementally (~every 4-5s)
    const delta = cur - lastTrackTimeRef.current;
    if (delta >= 4 && delta < 30) {
      lastTrackTimeRef.current = cur;
      dataConsumptionService.trackStreamingSeconds(delta, currentQuality);
    } else if (delta < 0 || delta >= 30) {
      lastTrackTimeRef.current = cur;
    }
  }, [currentQuality]);

  const actionsValue = useMemo<YouTubePlayerActionsContextType>(
    () => ({
      playVideo,
      playShort,
      pauseVideo,
      resumeVideo,
      togglePlay,
      minimize,
      expand,
      close,
    }),
    [playVideo, playShort, pauseVideo, resumeVideo, togglePlay, minimize, expand, close]
  );

  const playerValue = useMemo<YouTubePlayerContextType>(
    () => ({
      currentVideo,
      videoDetails,
      streamUrl,
      isPlaying,
      isBuffering,
      isMinimized,
      currentTime,
      duration,
      seekTarget,
      playbackError,
      currentQuality,
      playbackSpeed,
      isLooping,
      availableQualities,
      setPlaybackSpeed,
      setIsLooping,
      changeQuality,
      playVideo,
      pauseVideo,
      resumeVideo,
      togglePlay,
      minimize,
      expand,
      close,
      seekTo,
      clearSeekTarget,
      updateProgress,
      setIsBuffering,
      setPlaybackError,
      handlePlayerError,
      retryStream,
      isShortsVisible,
      activeShortIndex,
      shortsList,
      playShort,
      closeShorts,
      setActiveShortIndex,
    }),
    [
      currentVideo,
      videoDetails,
      streamUrl,
      isPlaying,
      isBuffering,
      isMinimized,
      currentTime,
      duration,
      seekTarget,
      playbackError,
      currentQuality,
      playbackSpeed,
      isLooping,
      availableQualities,
      setPlaybackSpeed,
      changeQuality,
      playVideo,
      pauseVideo,
      resumeVideo,
      togglePlay,
      minimize,
      expand,
      close,
      seekTo,
      clearSeekTarget,
      updateProgress,
      handlePlayerError,
      retryStream,
      isShortsVisible,
      activeShortIndex,
      shortsList,
      playShort,
      closeShorts,
    ]
  );

  return (
    <YouTubePlayerActionsContext.Provider value={actionsValue}>
      <YouTubePlayerContext.Provider value={playerValue}>
        {children}
      </YouTubePlayerContext.Provider>
    </YouTubePlayerActionsContext.Provider>
  );
};

export function useYouTubePlayer(): YouTubePlayerContextType {
  const context = useContext(YouTubePlayerContext);
  if (!context) {
    throw new Error('useYouTubePlayer must be used within a YouTubePlayerProvider');
  }
  return context;
}

export function useYouTubePlayerActions(): YouTubePlayerActionsContextType {
  const context = useContext(YouTubePlayerActionsContext);
  if (!context) {
    throw new Error('useYouTubePlayerActions must be used within a YouTubePlayerProvider');
  }
  return context;
}
