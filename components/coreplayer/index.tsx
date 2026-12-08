import React, { useState, useRef, useCallback, useEffect } from 'react';
import { View, Text, TouchableOpacity, Animated, ActivityIndicator, Image, Platform } from 'react-native';
import { Ionicons, MaterialIcons } from '@expo/vector-icons';
import Slider from '@react-native-assets/slider';
import { styles } from './styles';
import { formatTime } from './utils';
import { MediaPlayerProps } from './models';
import { extractAudioCodec, extractHDR, extractQuality, extractSize, extractSource, extractVideoCodec } from '@/utils/StreamItem';
import { MenuAction } from '@react-native-menu/menu';
import { LinearGradient } from 'expo-linear-gradient';
import { BlurView } from 'expo-blur';
import { ResizeMode } from 'react-native-video';
import { ThemeSpinner } from '@/components/ThemeSpinner';
import { useTheme } from '@/contexts/ThemeContext';

// ==================== CONSTANTS ====================
export const CONSTANTS = {
    CONTROLS_AUTO_HIDE_DELAY: 3000,
    CONTENT_FIT_LABEL_DELAY: 1000,
    SUBTITLE_UPDATE_INTERVAL: 50,
    PLAYBACK_SPEEDS: [0.25, 0.50, 0.75, 0.8, 0.85, 0.9, 0.95, 1.0, 1.1, 1.15, 1.20, 1.25, 1.50, 1.75, 2.0],
    CONTENT_FIT_OPTIONS: ['contain', 'cover', 'fill'] as const,
    RN_VIDEO_CONTENT_FIT_OPTIONS: [ResizeMode.CONTAIN, ResizeMode.COVER, ResizeMode.STRETCH]
};

export type SubtitlePosition = number;

// ==================== TYPES ====================

interface Stream {
    name: string;
    title?: string;
    url?: string;
    embed?: string;
    infoHash?: string;
    magnet?: string;
    magnetLink?: string;
    description?: string;
}

export interface ExtendedMediaPlayerProps extends MediaPlayerProps {
    streams?: Stream[];
    currentStreamIndex?: number;
    onStreamChange?: (index: number) => void;
    torrentBufferProgress?: number;
    torrentBufferText?: string;
    torrentBufferSubText?: string;
    torrentPeers?: number;
    torrentSpeed?: number;
    isTorrent?: boolean;
}

// ==================== HOOKS ====================

export const usePlayerState = () => {
    const [isPlaying, setIsPlaying] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const [isBuffering, setIsBuffering] = useState(true);
    const [isReady, setIsReady] = useState(false);
    const [isDragging, setIsDragging] = useState(false);
    const [dragPosition, setDragPosition] = useState(0);

    return {
        isPlaying, setIsPlaying,
        currentTime, setCurrentTime,
        duration, setDuration,
        isBuffering, setIsBuffering,
        isReady, setIsReady,
        isDragging, setIsDragging,
        dragPosition, setDragPosition
    };
};

export const useUIState = () => {
    const [showControls, setShowControls] = useState(true);
    const [preventAutoHide, setPreventAutoHide] = useState(false);

    return {
        showControls, setShowControls,
        preventAutoHide, setPreventAutoHide
    };
};

export const usePlayerSettings = () => {
    const [isMuted, setIsMuted] = useState(false);
    const [playbackSpeed, setPlaybackSpeed] = useState(1.0);
    const [selectedSubtitle, setSelectedSubtitle] = useState(-1);
    const [selectedAudioTrack, setSelectedAudioTrack] = useState(-1);

    return {
        isMuted, setIsMuted,
        playbackSpeed, setPlaybackSpeed,
        selectedSubtitle, setSelectedSubtitle,
        selectedAudioTrack, setSelectedAudioTrack
    };
};

export const useEnhancedPlayerSettings = () => {
    const baseSettings = usePlayerSettings();
    const [subtitleDelay, setSubtitleDelay] = useState(0);
    const [subtitlePosition, setSubtitlePosition] = useState<number>(0);

    return {
        ...baseSettings,
        subtitleDelay,
        setSubtitleDelay,
        subtitlePosition,
        setSubtitlePosition
    };
};

export const useTimers = () => {
    const timersRef = useRef<{
        hideControls: ReturnType<typeof setTimeout> | null;
        buffering: ReturnType<typeof setTimeout> | null;
        contentFitLabel: ReturnType<typeof setTimeout> | null;
        progressDebounce: ReturnType<typeof setTimeout> | null;
        seekDebounce: ReturnType<typeof setTimeout> | null;
        bufferingTimeout: ReturnType<typeof setTimeout> | null;
        doubleTap: ReturnType<typeof setTimeout> | null;
    }>({
        hideControls: null,
        buffering: null,
        contentFitLabel: null,
        progressDebounce: null,
        seekDebounce: null,
        bufferingTimeout: null,
        doubleTap: null
    });

    const clearTimer = useCallback((timerName: keyof typeof timersRef.current) => {
        if (timersRef.current[timerName]) {
            clearTimeout(timersRef.current[timerName]!);
            timersRef.current[timerName] = null;
        }
    }, []);

    const setTimer = useCallback((
        timerName: keyof typeof timersRef.current,
        callback: () => void,
        delay: number
    ) => {
        clearTimer(timerName);
        timersRef.current[timerName] = setTimeout(callback, delay);
    }, [clearTimer]);

    const clearAllTimers = useCallback(() => {
        Object.keys(timersRef.current).forEach(key => {
            clearTimer(key as keyof typeof timersRef.current);
        });
    }, [clearTimer]);

    return { clearTimer, setTimer, clearAllTimers };
};

export const usePlayerAnimations = () => {
    const controlsOpacity = useRef(new Animated.Value(1)).current;
    const bufferOpacity = useRef(new Animated.Value(1)).current;
    const contentFitLabelOpacity = useRef(new Animated.Value(0)).current;

    return { controlsOpacity, bufferOpacity, contentFitLabelOpacity };
};

// ==================== UTILITIES ====================

export const hideControls = (
    setShowControls: (show: boolean) => void,
    controlsOpacity: Animated.Value
) => {
    Animated.timing(controlsOpacity, {
        toValue: 0,
        duration: 300,
        useNativeDriver: true
    }).start(() => setShowControls(false));
};

export const calculateSliderValues = (
    isDragging: boolean,
    dragPosition: number,
    currentTime: number,
    duration: number
) => {
    const displayTime = isDragging ? dragPosition * duration : currentTime;
    const sliderValue = isDragging ? dragPosition : (duration > 0 ? currentTime / duration : 0);
    return { displayTime, sliderValue };
};

export const performSeek = (seconds: number, duration: number): number => {
    if (duration <= 0) return 0;
    return Math.max(0, Math.min(duration, seconds));
};

export const calculateProgress = (currentTime: number, duration: number): number => {
    if (duration <= 0) return 0;
    return Math.min((currentTime / duration) * 100, 100);
};

export const handlePlaybackError = (error: any, message: string = "Unable to load the video") => {
    console.error('Playback error:', error);
};

// ==================== MENU ACTION BUILDERS ====================

export const buildSettingsActions = (
    currentSpeed: number,
    streams?: Stream[],
    currentStreamIndex: number = 0
): MenuAction[] => {
    const actions: MenuAction[] = [];


    // Playback Speed submenu
    const speedActions = CONSTANTS.PLAYBACK_SPEEDS.map(speed => ({
        id: `speed-${speed}`,
        title: `${speed}x`,
        state: currentSpeed === speed ? ('on' as const) : undefined,
        titleColor: currentSpeed === speed ? '#007AFF' : '#FFFFFF',
    }));

    actions.push({
        id: 'settings-playback-speed',
        title: 'Playback Speed',
        image: Platform.select({ ios: 'speedometer', default: undefined }),
        imageColor: '#ffffff',
        subactions: speedActions,
    });

    return actions;
};

export const buildSubtitlePositionActions = (currentPosition: SubtitlePosition): MenuAction[] => {
    const positions = [0, 1, 2, 3, 4, 5];
    return positions.map(pos => ({
        id: `position-${pos}`,
        title: pos === 0 ? 'Default' : `+${pos}`,
        state: currentPosition === pos ? ('on' as const) : undefined,
        titleColor: currentPosition === pos ? '#007AFF' : '#FFFFFF',
    }));
};

export const buildSubtitleDelayActions = (currentDelay: number): MenuAction[] => {
    const delays = [-10000, -9000, -8000, -7000, -6000, -5000, -4000, -3000, -2000, -1500, -1000, -750, -500, -250, -100, 0, 100, 250, 500, 750, 1000, 1500, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000];
    return delays.map(delayMs => {
        const delaySec = delayMs / 1000;
        const isDefault = delayMs === 0;
        const prefix = delayMs > 0 ? '+' : '';
        return {
            id: `delay_${delayMs}`,
            title: isDefault ? 'Default' : `${prefix}${delaySec.toFixed(Math.abs(delaySec) < 1 ? 2 : 1)}s`,
            state: currentDelay === delayMs ? ('on' as const) : undefined,
            titleColor: currentDelay === delayMs ? '#007AFF' : '#FFFFFF',
        };
    });
};

export const buildSubtitleActions = (
    _subtitles: any[],
    selectedIndex: number,
    _useCustomSubtitles: boolean,
    availableTextTracks: any[],
    subtitlePosition: SubtitlePosition,
    subtitleDelay: number,
    selectedTextTrackId: number = -1
): MenuAction[] => {
    const offAction: MenuAction = {
        id: 'subtitle-track-off',
        title: 'Off',
        state: selectedIndex === -1 ? ('on' as const) : undefined,
        titleColor: selectedIndex === -1 ? '#007AFF' : '#FFFFFF',
    };

    const embeddedTrackActions: MenuAction[] = availableTextTracks.map((track, i) => ({
        id: `subtitle-track-${i}`,
        title: track.label || track.name || `Track ${i + 1}`,
        subtitle: track.language ? track.language.toUpperCase() : undefined,
        state: selectedTextTrackId === i ? ('on' as const) : undefined,
        titleColor: selectedTextTrackId === i ? '#007AFF' : '#FFFFFF',
    }));

    const trackActions: MenuAction[] = [offAction, ...embeddedTrackActions];
    const positionActions = buildSubtitlePositionActions(subtitlePosition);
    const delayActions = buildSubtitleDelayActions(subtitleDelay);

    return [
        {
            id: 'subtitle-tracks',
            title: 'Tracks',
            image: Platform.select({ ios: 'text.bubble', default: undefined }),
            imageColor: '#ffffff',
            subactions: trackActions,
        },
        {
            id: 'subtitle-position',
            title: 'Position',
            image: Platform.select({ ios: 'arrow.up.and.down', default: undefined }),
            imageColor: '#ffffff',
            subactions: positionActions,
        },
        {
            id: 'subtitle-delay',
            title: 'Delay',
            image: Platform.select({ ios: 'clock', default: undefined }),
            imageColor: '#ffffff',
            subactions: delayActions,
        }
    ];
};

const LANGUAGE_NAMES: Record<string, string> = {
    en: 'English', eng: 'English',
    ta: 'Tamil', tam: 'Tamil',
    hi: 'Hindi', hin: 'Hindi',
    te: 'Telugu', tel: 'Telugu',
    ml: 'Malayalam', mal: 'Malayalam',
    kn: 'Kannada', kan: 'Kannada',
    ja: 'Japanese', jpn: 'Japanese',
    ko: 'Korean', kor: 'Korean',
    es: 'Spanish', spa: 'Spanish',
    fr: 'French', fre: 'French', fra: 'French',
    de: 'German', ger: 'German', deu: 'German',
    it: 'Italian', ita: 'Italian',
    pt: 'Portuguese', por: 'Portuguese',
    ru: 'Russian', rus: 'Russian',
    zh: 'Chinese', chi: 'Chinese', zho: 'Chinese',
    ar: 'Arabic', ara: 'Arabic',
    und: 'Default',
};

const formatStreamOption = (stream: Stream, index: number): { title: string; subtitle?: string } => {
    const name = stream.name || '';
    const desc = stream.title || stream.description || '';
    const quality = extractQuality(name, desc);
    const size = extractSize(desc);
    const hdr = extractHDR(desc);
    const audioCodec = extractAudioCodec(desc);
    const videoCodec = extractVideoCodec(desc);

    const titleParts: string[] = [];
    if (quality) titleParts.push(quality);
    if (hdr) titleParts.push(hdr);
    if (size) titleParts.push(size);

    const subtitleParts: string[] = [];
    if (videoCodec) subtitleParts.push(videoCodec);
    if (audioCodec) subtitleParts.push(audioCodec);

    return {
        title: titleParts.length > 0 ? titleParts.join(' ? ') : `Quality ${index + 1}`,
        subtitle: subtitleParts.length > 0 ? subtitleParts.join(' ? ') : undefined,
    };
};

export const formatAudioTrackName = (track: any, index: number): string => {
    const langRaw = (track.language || '').trim().toLowerCase();
    if (langRaw && LANGUAGE_NAMES[langRaw]) {
        return LANGUAGE_NAMES[langRaw];
    }
    const raw = (track.label || track.name || track.title || '')
        .replace(/\[[^\]]*\]/g, '')
        .replace(/\([^)]*\)/g, '')
        .replace(/\b(aac|ac3|eac3|ddp?|dts(?:-hd)?|truehd|atmos|flac|mp3|opus|5\.1|7\.1|2\.0)\b/gi, '')
        .replace(/[._-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (!raw) {
        return langRaw ? langRaw.toUpperCase() : `Audio ${index + 1}`;
    }
    const lower = raw.toLowerCase();
    if (LANGUAGE_NAMES[lower]) return LANGUAGE_NAMES[lower];
    return raw.length > 18 ? `${raw.slice(0, 18).trim()}?` : raw;
};

export const buildStreamActions = (streams: Stream[], currentIndex: number): MenuAction[] => {
    return streams.map((stream, index) => {
        const { title, subtitle } = formatStreamOption(stream, index);
        return {
            id: `stream-${index}`,
            title,
            subtitle,
            titleColor: '#ffffff',
            image: Platform.select({ ios: 'play.circle', default: undefined }),
            imageColor: '#ffffff',
            state: index === currentIndex ? ('on' as const) : 'off',
            attributes: { disabled: false },
        };
    });
};

export const buildAudioActions = (audioTracks: any[], selectedTrackId: number) => {
    return audioTracks.map((track, index) => ({
        id: `audio-${track.id}`,
        title: formatAudioTrackName(track, index),
        state: selectedTrackId === track.id ? ('on' as const) : undefined,
        titleColor: selectedTrackId === track.id ? '#007AFF' : '#FFFFFF',
    }));
};

export const getResolutionLabel = (streams: Stream[], currentIndex: number): string => {
    const active = streams[currentIndex];
    if (!active) return 'Quality';
    const quality = extractQuality(active.name || '', active.title || active.description || '');
    return quality || 'Quality';
};

export const findPreferredAudioTrackIndex = (audioTracks: any[], preferred: string = 'tamil'): number => {
    if (!audioTracks || audioTracks.length === 0) return -1;
    const match = audioTracks.find((t) => {
        const lang = (t.language || '').trim().toLowerCase();
        const title = (t.title || t.label || t.name || '').trim().toLowerCase();
        if (preferred === 'tamil') {
            return lang === 'ta' || lang === 'tam' || lang === 'tamil' || title.includes('tamil');
        }
        return lang === preferred || title.includes(preferred);
    });
    if (match) return match.index ?? match.id ?? audioTracks.indexOf(match);
    return audioTracks[0].index ?? audioTracks[0].id ?? 0;
};

export const getAudioTrackLabel = (audioTracks: any[], selectedTrackId: number): string => {
    const idx = audioTracks.findIndex((t) => t.id === selectedTrackId || t.index === selectedTrackId);
    const active = idx >= 0 ? audioTracks[idx] : audioTracks[0];
    if (!active) return 'Audio';
    const clean = formatAudioTrackName(active, idx >= 0 ? idx : 0);
    if (clean.length <= 7) return clean;
    const lang = (active.language || '').trim();
    return lang ? lang.toUpperCase().slice(0, 3) : clean.slice(0, 6);
};

// ==================== COMPONENTS ====================

export const WaitingLobby: React.FC<{
    hasStartedPlaying: boolean;
    opacity: Animated.Value;
    error?: boolean;
    bufferProgress?: number;
    bufferText?: string;
    bufferSubText?: string;
    isBuffering?: boolean;
}> = ({ hasStartedPlaying, opacity, error, bufferProgress, bufferText, bufferSubText, isBuffering }) => {
    const { theme } = useTheme();
    if (error) return null;
    if (!isBuffering && hasStartedPlaying) return null;
    if (bufferProgress !== undefined && bufferProgress >= 100 && hasStartedPlaying) return null;

    const pct = bufferProgress !== undefined && bufferProgress >= 0 && bufferProgress <= 100
        ? Math.min(Math.max(Math.round(bufferProgress), 0), 100)
        : null;

    const displayText = bufferText || (
        pct !== null && !hasStartedPlaying
            ? `Buffering: ${pct}%`
            : (hasStartedPlaying ? "Buffering..." : (pct !== null ? `Buffering: ${pct}%` : "Connecting to stream..."))
    );

    return (
        <Animated.View style={[styles.bufferingContainer, { opacity }]} pointerEvents="none">
            <ThemeSpinner size={60} color={theme.primary} text={displayText} />
        </Animated.View>
    );
};

export const ArtworkBackground: React.FC<{
    artwork?: string;
    isBuffering: boolean;
    hasStartedPlaying?: boolean;
    error?: boolean;
    bufferProgress?: number;
    bufferText?: string;
    bufferSubText?: string;
}> = ({ artwork, isBuffering, hasStartedPlaying = true, error, bufferProgress, bufferText, bufferSubText }) => {
    const { theme } = useTheme();
    if (!artwork || hasStartedPlaying || error) return null;
    const pct = bufferProgress !== undefined && bufferProgress >= 0 && bufferProgress <= 100
        ? Math.min(Math.max(Math.round(bufferProgress), 0), 100)
        : null;
    const displayText = bufferText || (
        pct !== null && !hasStartedPlaying
            ? `Buffering: ${pct}%`
            : (hasStartedPlaying ? "Buffering..." : (pct !== null ? `Buffering: ${pct}%` : "Connecting to stream..."))
    );
    return (
        <View style={styles.artworkContainer}>
            <Image source={{ uri: artwork }} style={styles.artworkImage} resizeMode="cover" />
            <View style={styles.artworkOverlay} />
            {isBuffering && (
                <View style={styles.artworkLoadingOverlay}>
                    <ThemeSpinner size={60} color={theme.primary} text={displayText} />
                </View>
            )}
        </View>
    );
};

export const SubtitleDisplay: React.FC<{
    subtitle: string;
    position?: SubtitlePosition;
    error?: boolean;
}> = ({ subtitle, position = 0, error }) => {
    if (!subtitle || error) return null;

    const getPositionStyle = (): any => {
        const baseBottom = 25;
        const offsetPerLevel = 5;
        return { top: undefined, bottom: baseBottom + (position * offsetPerLevel) };
    };

    return (
        <View style={[styles.subtitleContainer, getPositionStyle()]} pointerEvents="none">
            <View style={styles.subtitleBackground}>
                <BlurView intensity={60} tint="light" style={styles.blurView}>
                    <LinearGradient
                        colors={['rgba(0,0,0,0.6)', 'rgba(0,0,0,0.6)']}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 1 }}
                        style={styles.gradientOverlay}
                    >
                        <Text style={styles.subtitleText}>{subtitle}</Text>
                    </LinearGradient>
                </BlurView>
            </View>
        </View>
    );
};

export const CenterControls: React.FC<{
    isPlaying: boolean;
    isReady: boolean;
    isBuffering: boolean;
    onPlayPause: () => void;
    onSkipBackward: () => void;
    onSkipForward: () => void;
}> = ({ isPlaying, isReady, isBuffering, onPlayPause, onSkipBackward, onSkipForward }) => {
    if (!isReady) return null;

    return (
        <View style={styles.centerControls} pointerEvents="box-none">
            <TouchableOpacity style={[styles.skipButton]} onPress={onSkipBackward}>
                <View style={styles.glassIcon}>
                    <MaterialIcons name="replay-10" size={36} color={"#ffffff"} />
                </View>
            </TouchableOpacity>

            {isBuffering ? (
                <View style={styles.glassIcon}>
                    <View style={styles.bufferingButton}>
                        <ThemeSpinner size={36} color="#ffffff" />
                    </View>
                </View>
            ) : (
                <View style={styles.glassIcon}>
                    <TouchableOpacity style={styles.playButton} onPress={onPlayPause}>
                        <Ionicons name={isPlaying ? "pause" : "play"} size={60} color="#ffffff" />
                    </TouchableOpacity>
                </View>
            )}

            <TouchableOpacity style={[styles.skipButton]} onPress={onSkipForward}>
                <View style={styles.glassIcon}>
                    <MaterialIcons name="forward-30" size={36} color={"#ffffff"} />
                </View>
            </TouchableOpacity>
        </View>
    );
};

export const ProgressBar: React.FC<{
    currentTime: number;
    duration: number;
    sliderValue: number;
    isReady: boolean;
    onValueChange: (value: number) => void;
    onSlidingStart: () => void;
    onSlidingComplete: (value: number) => void;
    showSpeed?: boolean;
    playbackSpeed?: number;
}> = ({ currentTime, duration, sliderValue, isReady, onValueChange, onSlidingStart, onSlidingComplete }) => {
    return (
        <View style={styles.bottomControls}>
            <View style={styles.progressContainerWithMargin}>
                <View style={styles.glassContainer}>
                    <View style={styles.sliderRow}>
                        <Text style={styles.timeText}>{formatTime(currentTime)}</Text>
                        <Slider
                            style={styles.progressSlider}
                            minimumValue={0}
                            maximumValue={1}
                            value={sliderValue}
                            onValueChange={onValueChange}
                            onSlidingStart={onSlidingStart}
                            onSlidingComplete={onSlidingComplete}
                            minimumTrackTintColor="rgba(83, 90, 255, 0.9)"
                            maximumTrackTintColor="rgba(255, 255, 255, 0.3)"
                            thumbTintColor="#fff"
                            thumbSize={20}
                            trackHeight={5}
                            enabled={isReady}
                        />
                        <Text style={styles.timeText}>{formatTime(duration)}</Text>
                    </View>
                </View>
            </View>
        </View>
    );
};

export const ContentFitLabel: React.FC<{
    show: boolean;
    contentFit: string;
    opacity: Animated.Value;
}> = ({ show, contentFit, opacity }) => {
    if (!show) return null;
    const getLabel = () => {
        const val = (contentFit || '').toLowerCase();
        if (val === 'contain') return 'Fit to Screen (Original)';
        if (val === 'cover') return 'Zoom to Fill (Crop)';
        if (val === 'stretch') return 'Stretch to Screen';
        return contentFit.toUpperCase();
    };
    const getIcon = () => {
        const val = (contentFit || '').toLowerCase();
        if (val === 'contain') return 'fit-screen';
        if (val === 'cover') return 'crop';
        return 'fullscreen';
    };
    return (
        <Animated.View style={[styles.contentFitLabelContainer, { opacity }]} pointerEvents="none">
            <MaterialIcons name={getIcon() as any} size={20} color="#00e5ff" style={{ marginRight: 8 }} />
            <Text style={styles.contentFitLabelText}>{getLabel()}</Text>
        </Animated.View>
    );
};

export const ErrorDisplay: React.FC<{
    error: string | null;
    onBack: () => void;
    onRetry?: () => void;
}> = ({ error, onBack, onRetry }) => {
    if (!error) return null;
    return (
        <View style={styles.errorContainer}>
            <TouchableOpacity style={styles.errorBackButton} onPress={onBack}>
                <Ionicons name="arrow-back" size={28} color="#ffffff" />
            </TouchableOpacity>
            <MaterialIcons name="error-outline" size={64} color="#ff6b6b" />
            <Text style={styles.errorTitle}>Playback Error</Text>
            <Text style={styles.errorText}>{error}</Text>
        </View>
    );
};
export { MxPlayerGestures } from './MxPlayerGestures';
