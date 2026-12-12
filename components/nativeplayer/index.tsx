import React, { useEffect, useRef, useState, useCallback, useMemo } from "react";
import { TouchableOpacity, Modal, Animated, Platform, Dimensions, UIManager, useWindowDimensions, AppState, ScrollView, StyleSheet } from "react-native";
import Video, { OnLoadData, OnProgressData, VideoRef, OnBufferData, ResizeMode, SelectedTrack } from "react-native-video";
import { Ionicons, MaterialIcons } from "@expo/vector-icons";
import { MenuComponentRef, MenuView } from '@react-native-menu/menu';
import { WebMenu } from "@/components/WebMenuView";
import { styles } from "../coreplayer/styles";
import {
    usePlayerState,
    useUIState,
    useEnhancedPlayerSettings,
    useTimers,
    usePlayerAnimations,
    hideControls,
    CONSTANTS,
    calculateProgress,
    performSeek,
    buildSettingsActions,
    buildSubtitleActions,
    buildAudioActions,
    buildStreamActions,
    calculateSliderValues,
    ArtworkBackground,
    WaitingLobby,
    SubtitleDisplay,
    CenterControls,
    ProgressBar,
    ContentFitLabel,
    MxPlayerGestures,
    SubtitlePosition,
    ErrorDisplay,
    ExtendedMediaPlayerProps,
    getResolutionLabel,
    getAudioTrackLabel,
    findPreferredAudioTrackIndex
} from "../coreplayer";
import { PlayerGesturesOverlay } from "../coreplayer/PlayerGesturesOverlay";
import { ResolutionPickerModal } from "../coreplayer/ResolutionPickerModal";
import { AudioPickerModal } from "../coreplayer/AudioPickerModal";
import { SubtitlePickerModal } from "../coreplayer/SubtitlePickerModal";
import { useTheme } from '@/contexts/ThemeContext';
import { View, Text } from "../Themed";
import * as ScreenOrientation from 'expo-screen-orientation';

// Menu wrapper component - uses WebMenu on web, MenuView on native
const MenuWrapper: React.FC<any> = (props) => {
    if (Platform.OS === 'web') {
        return <WebMenu {...props} />;
    }
    return <MenuView {...props} />;
};

export const isRCTVideoAvailable = (): boolean => {
    try {
        return Boolean(
            UIManager.getViewManagerConfig &&
            (UIManager.getViewManagerConfig('RCTVideo') || UIManager.getViewManagerConfig('VideoManager'))
        );
    } catch {
        return false;
    }
};

export const MediaPlayer: React.FC<ExtendedMediaPlayerProps> = ({
    videoUrl,
    isTorrent,
    title,
    back: onBack,
    progress,
    artwork,
    updateProgress,
    onPlaybackError,
    streams = [],
    currentStreamIndex = 0,
    onStreamChange,
    torrentBufferProgress,
    torrentBufferText,
    torrentBufferSubText,
    torrentPeers,
    torrentSpeed,
}) => {
    const videoRef = useRef<VideoRef>(null);
    const shouldAutoHideControls = useRef(true);
    const isSeeking = useRef(false);
    const isHideControlsScheduled = useRef(false);
    const wasPlayingBeforeSeek = useRef(false);
    const lastKnownTimeRef = useRef<number>(0);
    const hasReportedErrorRef = useRef(false);
    const seekTimeoutRef = useRef<any>(null);
    const progressUpdateTimerRef = useRef<any>(null);

    // Use common hooks
    const playerState = usePlayerState();
    const uiState = useUIState();
    const { theme } = useTheme();
    const settings = useEnhancedPlayerSettings();
    const [showResolutionModal, setShowResolutionModal] = useState(false);
    const [showAudioModal, setShowAudioModal] = useState(false);
    const [showSubtitleModal, setShowSubtitleModal] = useState(false);
    const timers = useTimers();
    const animations = usePlayerAnimations();

    // Extract stable references from hooks to avoid dependency issues
    const setShowControls = uiState.setShowControls;
    const controlsOpacity = animations.controlsOpacity;
    const bufferOpacity = animations.bufferOpacity;
    const contentFitLabelOpacity = animations.contentFitLabelOpacity;
    const clearTimer = timers.clearTimer;
    const setTimer = timers.setTimer;
    const clearAllTimers = timers.clearAllTimers;

    const audioMenuRef = useRef<MenuComponentRef>(null);
    const subtitleMenuRef = useRef<MenuComponentRef>(null);
    const settingsMenuRef = useRef<MenuComponentRef>(null);
    const streamMenuRef = useRef<MenuComponentRef>(null);

    // Local state
    const [contentFit, setContentFit] = useState<ResizeMode>(ResizeMode.CONTAIN);
    const [volume, setVolume] = useState<number>(1.0);
    const [brightness, setBrightness] = useState<number>(1.0);
    const [showContentFitLabel, setShowContentFitLabel] = useState(false);
    const [isPaused, setIsPaused] = useState(false);
    const [videoError, setVideoError] = useState<string | null>(null);
    const [availableAudioTracks, setAvailableAudioTracks] = useState<any[]>([]);
    const [availableTextTracks, setAvailableTextTracks] = useState<any[]>([]);
    const isLocalFile = videoUrl ? (
        videoUrl.startsWith('file:') ||
        videoUrl.startsWith('content:') ||
        (!videoUrl.startsWith('http://') && !videoUrl.startsWith('https://'))
    ) : false;
    const effectiveBufferPct = isLocalFile ? undefined : (isTorrent ? torrentBufferProgress : undefined);
    const effectiveBufferText = isLocalFile ? undefined : (isTorrent ? torrentBufferText : undefined);
    const [selectedAudioTrack, setSelectedAudioTrack] = useState<number>(-1);
    const [selectedTextTrack, setSelectedTextTrack] = useState<number>(-1);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const hasAutoPresentedFullscreenRef = useRef(false);
    const hasHandledBackRef = useRef(false);
    const [hasRenderedVideo, setHasRenderedVideo] = useState(false);
    const { width: windowWidth, height: windowHeight } = useWindowDimensions();
    const [availableVideoTracks, setAvailableVideoTracks] = useState<any[]>([]);
    const [selectedVideoTrack, setSelectedVideoTrack] = useState<'auto' | number>('auto');
    const [activePickerModal, setActivePickerModal] = useState<'audio' | 'resolution' | 'fit' | null>(null);
    const [videoTrackChecked, setVideoTrackChecked] = useState(false);
    const [playerRemountKey, setPlayerRemountKey] = useState(0);
    const [containerDimensions, setContainerDimensions] = useState<{ width: number; height: number }>(() => {
        const win = Dimensions.get('window');
        const screen = Dimensions.get('screen');
        const w = Math.max(win.width, win.height, screen.width, screen.height);
        const h = Math.min(win.width, win.height, screen.width, screen.height);
        return { width: w, height: h };
    });

    const handleContainerLayout = useCallback((e: any) => {
        const { width, height } = e.nativeEvent.layout;
        if (width > 0 && height > 0) {
            setContainerDimensions(prev => {
                if (prev.width !== width || prev.height !== height) {
                    return { width, height };
                }
                return prev;
            });
        }
    }, []);

    const handlePictureInPictureStatusChanged = useCallback((data: { isActive: boolean }) => {
        if (!data.isActive) {
            setPlayerRemountKey(k => k + 1);
        }
    }, []);

    useEffect(() => {
        const sub = AppState.addEventListener('change', (nextState) => {
            if (nextState === 'active') {
                setPlayerRemountKey(k => k + 1);
            }
        });
        return () => sub.remove();
    }, []);

    const computedVideoStyle = useMemo(() => {
        const w = containerDimensions.width > 0 ? containerDimensions.width : Math.max(windowWidth, windowHeight);
        const h = containerDimensions.height > 0 ? containerDimensions.height : Math.min(windowWidth, windowHeight);
        const baseStyle = {
            position: 'absolute' as const,
            top: 0,
            left: 0,
            width: w,
            height: h,
        };
        if (Platform.OS === 'web') {
            const objectFit =
                contentFit === ResizeMode.COVER
                    ? 'cover'
                    : contentFit === ResizeMode.STRETCH
                    ? 'fill'
                    : 'contain';
            return {
                ...baseStyle,
                objectFit,
            } as any;
        }
        return baseStyle;
    }, [containerDimensions, windowWidth, windowHeight, contentFit]);

    useEffect(() => {
        hasAutoPresentedFullscreenRef.current = false;
    }, [videoUrl]);

    // Restore progress
    useEffect(() => {
        if (playerState.isReady && progress && progress > 0 && playerState.duration > 0) {
            const currentTime = (progress / 100) * playerState.duration;
            isSeeking.current = true;
            wasPlayingBeforeSeek.current = false;

            if (videoRef.current) {
                videoRef.current.seek(currentTime);
            }
            playerState.setCurrentTime(currentTime);

            const timeoutId = setTimeout(() => {
                isSeeking.current = false;
            }, 300);
            return () => clearTimeout(timeoutId);
        }
    }, [playerState.isReady, playerState.duration, progress]);

    const showControlsTemporarily = useCallback(() => {
        setShowControls(true);
        Animated.timing(controlsOpacity, { toValue: 1, duration: 200, useNativeDriver: true }).start();

        clearTimer('hideControls');
        isHideControlsScheduled.current = false;

        if (shouldAutoHideControls.current) {
            isHideControlsScheduled.current = true;
            setTimer('hideControls', () => {
                hideControls(setShowControls, controlsOpacity);
                isHideControlsScheduled.current = false;
            }, CONSTANTS.CONTROLS_AUTO_HIDE_DELAY);
        }
    }, [controlsOpacity, clearTimer, setTimer, setShowControls]);

    useEffect(() => {
        lastKnownTimeRef.current = playerState.currentTime;
    }, [playerState.currentTime]);

    // Cleanup
    useEffect(() => {
        return () => {
            if (updateProgress) {
        const progressValue = calculateProgress(lastKnownTimeRef.current || playerState.currentTime || 0, playerState.duration);
                updateProgress({ progress: progressValue });
            }
            clearAllTimers();
            if (seekTimeoutRef.current) clearTimeout(seekTimeoutRef.current);
            if (progressUpdateTimerRef.current) clearInterval(progressUpdateTimerRef.current);
        };
    }, [clearAllTimers, updateProgress, playerState.duration]);

    // Progress update interval
    useEffect(() => {
        if (!updateProgress || !playerState.isReady || playerState.duration <= 0) return;

        progressUpdateTimerRef.current = setInterval(() => {
            if (playerState.currentTime !== undefined && playerState.duration > 0) {
                const progressValue = calculateProgress(playerState.currentTime, playerState.duration);
                updateProgress({ progress: progressValue });
            }
        }, 1 * 60 * 1000);

        return () => {
            if (progressUpdateTimerRef.current) clearInterval(progressUpdateTimerRef.current);
        };
    }, [playerState.isReady, playerState.duration, updateProgress]);

    // Auto-hide controls when playback starts
    useEffect(() => {
        if (!isPaused && uiState.showControls && shouldAutoHideControls.current && !isHideControlsScheduled.current) {
            showControlsTemporarily();
        }
    }, [isPaused, uiState.showControls, showControlsTemporarily]);

    const showContentFitLabelTemporarily = useCallback(() => {
        setShowContentFitLabel(true);
        Animated.timing(contentFitLabelOpacity, { toValue: 1, duration: 200, useNativeDriver: true }).start();

        clearTimer('contentFitLabel');
        setTimer('contentFitLabel', () => {
            Animated.timing(contentFitLabelOpacity, { toValue: 0, duration: 300, useNativeDriver: true })
                .start(() => setShowContentFitLabel(false));
        }, CONSTANTS.CONTENT_FIT_LABEL_DELAY);
    }, [contentFitLabelOpacity, clearTimer, setTimer]);

    // Video event handlers
    const handleLoad = useCallback((data: OnLoadData) => {
        playerState.setIsReady(true);
        playerState.setDuration(data.duration);
        playerState.setIsBuffering(false);
        setVideoError(null);
        hasReportedErrorRef.current = false;
        if (data.naturalSize && data.naturalSize.width > 0 && data.naturalSize.height > 0) {
            if (data.videoTracks && data.videoTracks.length > 0) {
                setAvailableVideoTracks(data.videoTracks);
                setVideoTrackChecked(true);
                setHasRenderedVideo(true);
            }
        }

        Animated.timing(bufferOpacity, { toValue: 0, duration: 200, useNativeDriver: true }).start();

        // Restore playback position seamlessly when switching qualities or reloading stream
        if (lastKnownTimeRef.current > 1 && videoRef.current) {
            videoRef.current.seek(lastKnownTimeRef.current);
            playerState.setCurrentTime(lastKnownTimeRef.current);
        }

        if (data.audioTracks && Array.isArray(data.audioTracks) && data.audioTracks.length > 0) {
            setAvailableAudioTracks(data.audioTracks);
            if (selectedAudioTrack === -1) {
                const preferredIdx = findPreferredAudioTrackIndex(data.audioTracks, 'tamil');
                setSelectedAudioTrack(preferredIdx);
                settings.setSelectedAudioTrack(preferredIdx);
            }
        }

        if (data.textTracks && Array.isArray(data.textTracks) && data.textTracks.length > 0) {
            setAvailableTextTracks(data.textTracks);
        }
    }, [bufferOpacity, playerState, selectedAudioTrack, settings]);

    const handleVideoTracks = useCallback((data: { videoTracks: any[] }) => {
        const tracks = data.videoTracks || [];
        setAvailableVideoTracks(tracks);
        setVideoTrackChecked(true);
        if (tracks.length > 0) {
            setHasRenderedVideo(true);
        }
    }, []);

    const handleAudioTracks = useCallback((data: { audioTracks: any[] }) => {
        if (data.audioTracks && Array.isArray(data.audioTracks) && data.audioTracks.length > 0) {
            setAvailableAudioTracks(data.audioTracks);
            if (selectedAudioTrack === -1) {
                const preferredIdx = findPreferredAudioTrackIndex(data.audioTracks, 'tamil');
                setSelectedAudioTrack(preferredIdx);
                settings.setSelectedAudioTrack(preferredIdx);
            }
        }
    }, [selectedAudioTrack, settings]);

    const handleTextTracks = useCallback((data: { textTracks: any[] }) => {
        if (data.textTracks && Array.isArray(data.textTracks) && data.textTracks.length > 0) {
            setAvailableTextTracks(data.textTracks);
        }
    }, []);

        const autoPresentFullscreen = useCallback(() => {
        // Disabled: Custom glass in-app player with MX Player gestures is used directly
    }, []);

    const handleProgress = useCallback((data: OnProgressData) => {
        lastKnownTimeRef.current = data.currentTime;
        if (!playerState.isReady && data.currentTime > 0) {
            playerState.setIsReady(true);
            playerState.setIsBuffering(false);
        }
        if (!playerState.isDragging && !isSeeking.current) {
            playerState.setCurrentTime(data.currentTime);
        }
        if (data.currentTime > 0) {
            if (playerState.isBuffering) {
                playerState.setIsBuffering(false);
                Animated.timing(bufferOpacity, { toValue: 0, duration: 150, useNativeDriver: true }).start();
            }
            if (!playerState.isReady) {
                playerState.setIsReady(true);
            }
            autoPresentFullscreen();
        }
    }, [bufferOpacity, playerState, autoPresentFullscreen]);

    const handleReadyForDisplay = useCallback(() => {
        playerState.setIsReady(true);
        playerState.setIsBuffering(false);
        setHasRenderedVideo(true);
        Animated.timing(bufferOpacity, { toValue: 0, duration: 150, useNativeDriver: true }).start();
        autoPresentFullscreen();
    }, [bufferOpacity, playerState, autoPresentFullscreen]);

    const handlePlaybackStateChanged = useCallback((e: { isPlaying: boolean; isSeeking: boolean }) => {
        if (e.isPlaying) {
            playerState.setIsPlaying(true);
            playerState.setIsBuffering(false);
            Animated.timing(bufferOpacity, { toValue: 0, duration: 150, useNativeDriver: true }).start();
        }
    }, [bufferOpacity, playerState]);

    const handleBuffer = useCallback((data: OnBufferData) => {
        if (!isSeeking.current && !playerState.isDragging) {
            if ((isLocalFile || isTorrent || playerState.currentTime > 0) && playerState.isReady && data.isBuffering) {
                return;
            }
            playerState.setIsBuffering(data.isBuffering);
            Animated.timing(bufferOpacity, {
                toValue: data.isBuffering ? 1 : 0,
                duration: 200,
                useNativeDriver: true
            }).start();
        }
    }, [bufferOpacity, isLocalFile, isTorrent, playerState]);

    const handleError = useCallback((error: any) => {
        playerState.setIsBuffering(false);
        playerState.setIsReady(false);

        if (onPlaybackError && !hasReportedErrorRef.current) {
            hasReportedErrorRef.current = true;
            const errorMessage = error?.error?.message || error?.message || 'Unable to load video';
            onPlaybackError({ error: errorMessage });
            setIsPaused(true);
        } else if (!onPlaybackError) {
            const errorMessage = error?.error?.message || error?.message || 'Unable to load video. The file may be corrupted or in an unsupported format.';
            setVideoError(errorMessage);
            setIsPaused(true);
        }
    }, [onPlaybackError, playerState]);

    const handleLoadStart = useCallback(() => {
        if (!isSeeking.current && !playerState.isReady) {
            playerState.setIsBuffering(true);
            Animated.timing(bufferOpacity, { toValue: 1, duration: 200, useNativeDriver: true }).start();
        }
    }, [bufferOpacity, playerState]);

    const handleEnd = useCallback(() => {
        setIsPaused(true);
        playerState.setIsPlaying(false);
    }, [playerState]);

    // Control actions
    const togglePlayPause = useCallback(() => {
        if (!playerState.isReady) return;
        setIsPaused(!isPaused);
        playerState.setIsPlaying(isPaused);
        showControlsTemporarily();
    }, [isPaused, playerState, showControlsTemporarily]);

    const seekTo = useCallback((seconds: number) => {
        if (!playerState.isReady || playerState.duration <= 0 || !videoRef.current) return;

        if (seekTimeoutRef.current) clearTimeout(seekTimeoutRef.current);

        const clampedTime = performSeek(seconds, playerState.duration);
        wasPlayingBeforeSeek.current = !isPaused;

        if (!isPaused) setIsPaused(true);

        playerState.setIsBuffering(true);
        Animated.timing(bufferOpacity, { toValue: 1, duration: 150, useNativeDriver: true }).start();
        isSeeking.current = true;

        videoRef.current.seek(clampedTime);
        playerState.setCurrentTime(clampedTime);

        seekTimeoutRef.current = setTimeout(() => {
            isSeeking.current = false;
            playerState.setIsBuffering(false);
            Animated.timing(bufferOpacity, { toValue: 0, duration: 200, useNativeDriver: true }).start();
            if (wasPlayingBeforeSeek.current) setIsPaused(false);
        }, 300);

        showControlsTemporarily();
    }, [playerState, isPaused, showControlsTemporarily, bufferOpacity]);

    const skipTime = useCallback((seconds: number) => {
        if (!playerState.isReady) return;
        seekTo(playerState.currentTime + seconds);
    }, [playerState.currentTime, seekTo, playerState.isReady]);

    const cycleContentFit = useCallback(() => {
        const modes = [ResizeMode.CONTAIN, ResizeMode.COVER, ResizeMode.STRETCH];
        const currentIndex = modes.indexOf(contentFit);
        const nextMode = modes[(currentIndex + 1) % modes.length];
        setContentFit(nextMode);
        showContentFitLabelTemporarily();
        showControlsTemporarily();
    }, [contentFit, showControlsTemporarily, showContentFitLabelTemporarily]);

    const handleOverlayPress = useCallback(() => {
        if (uiState.showControls) {
            clearTimer('hideControls');
            isHideControlsScheduled.current = false;
            hideControls(setShowControls, controlsOpacity);
        } else {
            showControlsTemporarily();
        }
    }, [uiState.showControls, showControlsTemporarily, controlsOpacity, setShowControls, clearTimer]);

    const handleSliderChange = useCallback((value: number) => {
        if (!playerState.isReady || playerState.duration <= 0) return;
        playerState.setIsDragging(true);
        playerState.setDragPosition(value);
    }, [playerState]);

    const handleSliderComplete = useCallback((value: number) => {
        if (playerState.isReady && playerState.duration > 0 && videoRef.current) {
            if (seekTimeoutRef.current) clearTimeout(seekTimeoutRef.current);

            const newTime = value * playerState.duration;
            wasPlayingBeforeSeek.current = !isPaused;
            if (!isPaused) setIsPaused(true);

            playerState.setIsBuffering(true);
            Animated.timing(bufferOpacity, { toValue: 1, duration: 150, useNativeDriver: true }).start();
            isSeeking.current = true;

            videoRef.current.seek(newTime);
            playerState.setCurrentTime(newTime);

            seekTimeoutRef.current = setTimeout(() => {
                isSeeking.current = false;
                if (wasPlayingBeforeSeek.current) {
                    setIsPaused(false);
                } else {
                    playerState.setIsBuffering(false);
                    Animated.timing(bufferOpacity, { toValue: 0, duration: 200, useNativeDriver: true }).start();
                }
            }, 150);
        }
        playerState.setIsDragging(false);
    }, [playerState, isPaused, bufferOpacity]);

    const handlePlaybackSpeedSelect = useCallback((speed: number) => {
        settings.setPlaybackSpeed(speed);
        showControlsTemporarily();
    }, [showControlsTemporarily, settings]);

    const handleTextTrackSelect = useCallback((index: number) => {
        setSelectedTextTrack(index);
    }, []);

    const handleSubtitlePositionSelect = useCallback((position: SubtitlePosition) => {
        settings.setSubtitlePosition(position);
        showControlsTemporarily();
    }, [settings, showControlsTemporarily]);

    const handleSubtitleDelaySelect = useCallback((delayMs: number) => {
        settings.setSubtitleDelay(delayMs);
        showControlsTemporarily();
    }, [settings, showControlsTemporarily]);

    const handleAudioSelect = useCallback((index: number) => {
        settings.setSelectedAudioTrack(index);
        setSelectedAudioTrack(index);
    }, [settings]);

    const handleStreamSelect = useCallback((index: number) => {
        if (onStreamChange) onStreamChange(index);
        showControlsTemporarily();
    }, [onStreamChange, showControlsTemporarily]);

    const getContentFitIcon = useCallback((): "fit-screen" | "crop" | "fullscreen" => {
        switch (contentFit) {
            case ResizeMode.CONTAIN: return 'fit-screen';
            case ResizeMode.COVER: return 'crop';
            case ResizeMode.STRETCH: return 'fullscreen';
            default: return 'crop';
        }
    }, [contentFit]);

    const adaptTracks = useCallback((tracks: any[]): any[] => {
        if (!tracks || !Array.isArray(tracks)) return [];
        return tracks.map((track, index) => ({
            id: track.index ?? index,
            label: track.title || track.language || `Track ${index + 1}`,
            language: track.language,
            name: track.title || track.language || `Track ${index + 1}`
        }));
    }, []);

    // Memoize menu actions
    const settingsActions = useMemo(() => buildSettingsActions(settings.playbackSpeed, streams, currentStreamIndex), [settings.playbackSpeed, streams, currentStreamIndex]);

    const subtitleActions = useMemo(() => {
        const adaptedTracks = adaptTracks(availableTextTracks);
        return buildSubtitleActions(
            [],
            selectedTextTrack >= 0 ? selectedTextTrack : -1,
            false,
            adaptedTracks,
            settings.subtitlePosition,
            settings.subtitleDelay,
            selectedTextTrack
        );
    }, [availableTextTracks, selectedTextTrack, settings.subtitlePosition, settings.subtitleDelay, adaptTracks]);

    const audioActions = useMemo(() =>
        buildAudioActions(adaptTracks(availableAudioTracks), selectedAudioTrack),
        [availableAudioTracks, selectedAudioTrack, adaptTracks]
    );

    const streamActions = useMemo(() => buildStreamActions(streams, currentStreamIndex), [streams, currentStreamIndex]);

    const { displayTime, sliderValue } = useMemo(() => calculateSliderValues(
        playerState.isDragging,
        playerState.dragPosition,
        playerState.currentTime,
        playerState.duration
    ), [playerState.isDragging, playerState.dragPosition, playerState.currentTime, playerState.duration]);

    const handleBack = useCallback(() => {
        setIsPaused(true);
        const progressValue = calculateProgress(lastKnownTimeRef.current || playerState.currentTime || 0, playerState.duration);
        onBack({ message: '', progress: progressValue, player: "native" });
    }, [playerState.duration, onBack]);

    const handleRetry = useCallback(() => {
        setVideoError(null);
        hasReportedErrorRef.current = false;
        setHasRenderedVideo(false);
        setVideoTrackChecked(false);
        hasAutoPresentedFullscreenRef.current = false;
        playerState.setIsReady(false);
        playerState.setIsBuffering(true);
        if (videoRef.current) videoRef.current.seek(0);
        setIsPaused(false);
    }, [playerState]);

    // Unified menu action handler
    const handleMenuAction = useCallback((id: string) => {
        if (id.startsWith('speed-')) {
            const speed = parseFloat(id.split('-')[1]);
            if (!isNaN(speed)) handlePlaybackSpeedSelect(speed);
        } else if (id === 'subtitle-track-off') {
            handleTextTrackSelect(-1);
        } else if (id.startsWith('subtitle-track-')) {
            const index = parseInt(id.split('subtitle-track-')[1]);
            if (!isNaN(index)) handleTextTrackSelect(index);
        } else if (id.startsWith('position-')) {
            const position = parseInt(id.split('-')[1]);
            if (!isNaN(position)) handleSubtitlePositionSelect(position);
        } else if (id.startsWith('delay_')) {
            const delayMs = parseInt(id.replace('delay_', ''));
            if (!isNaN(delayMs)) handleSubtitleDelaySelect(delayMs);
        } else if (id.startsWith('audio-')) {
            const index = parseInt(id.split('-')[1]);
            if (!isNaN(index)) handleAudioSelect(index);
        } else if (id.startsWith('stream-')) {
            const index = parseInt(id.split('-')[1]);
            if (!isNaN(index)) handleStreamSelect(index);
        }
    }, [handlePlaybackSpeedSelect, handleTextTrackSelect, handleSubtitlePositionSelect, handleSubtitleDelaySelect, handleAudioSelect, handleStreamSelect]);

    const handleWebAction = useCallback((id: string) => handleMenuAction(id), [handleMenuAction]);
    const handleNativeAction = useCallback(({ nativeEvent }: any) => handleMenuAction(nativeEvent.event), [handleMenuAction]);

    const handleMenuOpen = useCallback(() => {
        shouldAutoHideControls.current = false;
        clearTimer('hideControls');
    }, [clearTimer]);

    const handleMenuClose = useCallback(() => {
        shouldAutoHideControls.current = true;
        showControlsTemporarily();
    }, [showControlsTemporarily]);

    const handleMuteToggle = useCallback(() => {
        if (settings.isMuted || volume === 0) {
            settings.setIsMuted(false);
            if (volume === 0) setVolume(0.8);
        } else {
            settings.setIsMuted(true);
        }
        showControlsTemporarily();
    }, [settings, volume, showControlsTemporarily]);

    const handleSliderStart = useCallback(() => {
        playerState.setIsDragging(true);
        showControlsTemporarily();
    }, [showControlsTemporarily, playerState]);

    const handleSkipBackward = useCallback(() => skipTime(-10), [skipTime]);
    const handleSkipForward = useCallback(() => skipTime(30), [skipTime]);

    const toggleFullscreen = useCallback(async () => {
        if (Platform.OS !== 'web') {
            try {
                const currentOrientation = await ScreenOrientation.getOrientationAsync();
                const isLandscape =
                    currentOrientation === ScreenOrientation.Orientation.LANDSCAPE_LEFT ||
                    currentOrientation === ScreenOrientation.Orientation.LANDSCAPE_RIGHT;
                if (isLandscape) {
                    await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP);
                    setIsFullscreen(false);
                } else {
                    await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE);
                    setIsFullscreen(true);
                }
            } catch {
                cycleContentFit();
            }
        } else {
            cycleContentFit();
        }
        showControlsTemporarily();
    }, [showControlsTemporarily, cycleContentFit]);

    // Prepare selectedTextTrack for Video component
    const videoSelectedTextTrack: SelectedTrack | undefined = useMemo(() => {
        if (selectedTextTrack >= 0) {
            return { type: 'index', value: selectedTextTrack } as SelectedTrack;
        }
        return { type: 'disabled' } as SelectedTrack;
    }, [selectedTextTrack]);

    if (!isRCTVideoAvailable()) {
        return (
            <ErrorDisplay
                error="Native video player (react-native-video) is not supported in Expo Go. Please run a Development Build (npx expo run:ios or npx expo run:android)."
                onBack={handleBack}
                onRetry={handleRetry}
            />
        );
    }

        const videoSource = useMemo(() => {
        if (!videoUrl) return undefined;
        if (videoUrl.includes('googlevideo.com')) {
            return {
                uri: videoUrl,
                headers: {
                    'User-Agent': Platform.OS === 'ios'
                        ? 'com.google.ios.youtube/19.29.1 (iPhone16,2; U; CPU iOS 17_5_1 like Mac OS X; en_US)'
                        : 'com.google.android.youtube/19.29.37 (Linux; U; Android 14; en_US)',
                    'Accept': '*/*',
                },
            };
        }
        const lowerUrl = videoUrl.toLowerCase();
        const lowerTitle = (title || '').toLowerCase();
        const isMp4 = lowerUrl.includes('.mp4') || lowerTitle.includes('.mp4');
        const isMkv = lowerUrl.includes('.mkv') || lowerTitle.includes('.mkv') || isLocalFile || isTorrent;
        const streamType = isMp4 ? 'mp4' : (isMkv ? 'mkv' : undefined);

        return {
            uri: videoUrl,
            type: streamType,
        };
    }, [videoUrl, title, isLocalFile, isTorrent]);
        const nativeControlsStyles = useMemo(() => ({
        seekIncrementMS: 10000,
        hideNext: true,
        hidePrevious: true,
        hideSeekBar: false,
        hidePlayPause: false,
        hideForward: false,
        hideRewind: false,
    }), []);

    const renderControlsOverlay = () => {
        const onBackPress = () => {
            handleBack();
        };

        return (
            <View collapsable={false} style={[StyleSheet.absoluteFill, { zIndex: 50, elevation: 20 }]} pointerEvents="box-none">
                <PlayerGesturesOverlay
                    onSingleTap={handleOverlayPress}
                    onDoubleTapSeek={skipTime}
                    brightness={brightness}
                    onBrightnessChange={setBrightness}
                    volume={settings.isMuted ? 0 : volume}
                    onVolumeChange={(next) => {
                        setVolume(next);
                        settings.setIsMuted(next <= 0.02);
                    }}
                />

                {uiState.showControls && (
                    <Animated.View style={[styles.controlsOverlay, { opacity: controlsOpacity, elevation: 25 }]} pointerEvents="box-none">
                        <View style={styles.topControls} pointerEvents="box-none">
                            <TouchableOpacity style={styles.backButton} onPress={onBackPress} hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }}>
                                <Ionicons name="chevron-back" size={28} color="white" />
                            </TouchableOpacity>

                            <View style={styles.titleContainer}>
                                <Text style={styles.titleText} numberOfLines={1}>{title}</Text>
                            </View>

                            <View style={styles.topRightControls}>
                                {streams.length > 0 && (
                                    <TouchableOpacity
                                        style={styles.topControlPill}
                                        onPress={() => {
                                            handleMenuOpen();
                                            setShowResolutionModal(true);
                                        }}
                                    >
                                        <MaterialIcons name="hd" size={18} color={theme.primary} />
                                        <Text style={styles.topControlPillText} numberOfLines={1}>
                                            {getResolutionLabel(streams, currentStreamIndex)}
                                        </Text>
                                    </TouchableOpacity>
                                )}

                                <TouchableOpacity style={styles.controlButton} onPress={handleMuteToggle}>
                                    <Ionicons
                                        name={
                                            settings.isMuted || volume === 0
                                                ? "volume-mute"
                                                : volume < 0.4
                                                ? "volume-low"
                                                : volume < 0.8
                                                ? "volume-medium"
                                                : "volume-high"
                                        }
                                        size={24}
                                        color={settings.isMuted || volume === 0 ? "#ff4444" : "white"}
                                    />
                                </TouchableOpacity>
                                <TouchableOpacity
                                    style={styles.controlButton}
                                    onPress={() => {
                                        showControlsTemporarily();
                                        setActivePickerModal('fit');
                                    }}
                                >
                                    <MaterialIcons name={getContentFitIcon()} size={24} color="white" />
                                </TouchableOpacity>

                                {Platform.OS !== 'web' && (
                                    <TouchableOpacity
                                        style={styles.controlButton}
                                        onPress={toggleFullscreen}
                                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                    >
                                        <MaterialIcons
                                            name={isFullscreen ? "fullscreen-exit" : "fullscreen"}
                                            size={24}
                                            color="white"
                                        />
                                    </TouchableOpacity>
                                )}

                                {availableAudioTracks.length > 0 && (
                                    <TouchableOpacity
                                        style={styles.topControlPill}
                                        onPress={() => {
                                            handleMenuOpen();
                                            setShowAudioModal(true);
                                        }}
                                    >
                                        <MaterialIcons name="multitrack-audio" size={18} color={theme.primary} />
                                        <Text style={styles.topControlPillText} numberOfLines={1}>
                                            {getAudioTrackLabel(availableAudioTracks, selectedAudioTrack)}
                                        </Text>
                                    </TouchableOpacity>
                                )}

                                {availableTextTracks.length > 0 && (
                                    <TouchableOpacity
                                        style={styles.controlButton}
                                        onPress={() => {
                                            handleMenuOpen();
                                            setShowSubtitleModal(true);
                                        }}
                                    >
                                        <MaterialIcons name="closed-caption" size={24} color="white" />
                                    </TouchableOpacity>
                                )}

                                <MenuWrapper
                                    style={{ zIndex: 1000 }}
                                    title="Settings"
                                    ref={settingsMenuRef}
                                    onPressAction={Platform.OS === 'web' ? handleWebAction : handleNativeAction}
                                    actions={settingsActions}
                                    shouldOpenOnLongPress={false}
                                    themeVariant="dark"
                                    onOpenMenu={handleMenuOpen}
                                    onCloseMenu={handleMenuClose}
                                >
                                    <TouchableOpacity style={styles.controlButton} onPress={() => {
                                        if (Platform.OS === 'android') settingsMenuRef.current?.show();
                                    }}>
                                        <MaterialIcons name="settings" size={24} color="white" />
                                    </TouchableOpacity>
                                </MenuWrapper>
                            </View>
                        </View>

                        <CenterControls
                            isPlaying={!isPaused}
                            isReady={playerState.isReady}
                            isBuffering={playerState.isBuffering}
                            onPlayPause={togglePlayPause}
                            onSkipBackward={handleSkipBackward}
                            onSkipForward={handleSkipForward}
                        />

                        <View style={styles.bottomControls} pointerEvents="box-none">
                            <ProgressBar
                                currentTime={displayTime}
                                duration={playerState.duration}
                                sliderValue={sliderValue}
                                isReady={playerState.isReady}
                                onValueChange={handleSliderChange}
                                onSlidingStart={handleSliderStart}
                                onSlidingComplete={handleSliderComplete}
                                showSpeed={settings.playbackSpeed !== 1.0}
                                playbackSpeed={settings.playbackSpeed}
                            />
                        </View>
                    </Animated.View>
                )}

                {!uiState.showControls && !playerState.isReady && (
                    <TouchableOpacity
                        style={[
                            styles.backButton,
                            {
                                position: 'absolute',
                                top: 20,
                                left: '3%',
                                zIndex: 120,
                                backgroundColor: 'rgba(0, 0, 0, 0.5)',
                                borderRadius: 21,
                            },
                        ]}
                        onPress={handleBack}
                        hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                    >
                        <Ionicons name="chevron-back" size={28} color="white" />
                    </TouchableOpacity>
                )}

                <ResolutionPickerModal
                    visible={showResolutionModal}
                    streams={streams}
                    currentStreamIndex={currentStreamIndex}
                    onSelectStream={handleStreamSelect}
                    onClose={() => {
                        setShowResolutionModal(false);
                        handleMenuClose();
                    }}
                />

                <AudioPickerModal
                    visible={showAudioModal}
                    audioTracks={availableAudioTracks}
                    selectedTrackId={selectedAudioTrack}
                    onSelectTrack={handleAudioSelect}
                    onClose={() => {
                        setShowAudioModal(false);
                        handleMenuClose();
                    }}
                />

                <SubtitlePickerModal
                    visible={showSubtitleModal}
                    textTracks={availableTextTracks}
                    selectedTrackId={selectedTextTrack}
                    onSelectTrack={handleTextTrackSelect}
                    showPositionAndDelay={false}
                    onClose={() => {
                        setShowSubtitleModal(false);
                        handleMenuClose();
                    }}
                />

                <ContentFitLabel
                    show={showContentFitLabel}
                    contentFit={contentFit}
                    opacity={contentFitLabelOpacity}
                />
            </View>
        );
    };


    if (videoError) {
        return <ErrorDisplay error={videoError} onBack={handleBack} onRetry={handleRetry} />;
    }

    return (
        <View style={styles.container} onLayout={handleContainerLayout}>
            <Video
                key={`native-video-${playerRemountKey}`}
                ref={videoRef}
                source={videoSource}
                style={computedVideoStyle}
                paused={isPaused}
                volume={settings.isMuted ? 0 : volume}
                muted={settings.isMuted}
                rate={settings.playbackSpeed}
                resizeMode={contentFit}
                ignoreSilentSwitch="ignore"
                useTextureView={Platform.OS === 'android'}
                hideShutterView={true}
                shutterColor="transparent"
                onReadyForDisplay={handleReadyForDisplay}
                onPictureInPictureStatusChanged={handlePictureInPictureStatusChanged}
                onLoad={handleLoad}
                onProgress={handleProgress}
                onBuffer={handleBuffer}
                onError={handleError}
                onLoadStart={handleLoadStart}
                onPlaybackStateChanged={handlePlaybackStateChanged}
                onEnd={handleEnd}
                onAudioTracks={handleAudioTracks}
                onTextTracks={handleTextTracks}
                onVideoTracks={handleVideoTracks}
                progressUpdateInterval={250}
                selectedAudioTrack={selectedAudioTrack >= 0 ? { type: 'index', value: selectedAudioTrack } as SelectedTrack : undefined}
                selectedVideoTrack={selectedVideoTrack === 'auto' ? undefined : ({ type: 'index', value: selectedVideoTrack } as any)}
                selectedTextTrack={videoSelectedTextTrack}
                controls={isFullscreen}
                controlsStyles={nativeControlsStyles}
                fullscreen={isFullscreen}
                enterPictureInPictureOnLeave={true}
                playInBackground={true}
                playWhenInactive={true}
                preventsDisplaySleepDuringVideoPlayback={true}
                allowsExternalPlayback={true}
                onFullscreenPlayerWillPresent={() => setIsFullscreen(true)}
                onFullscreenPlayerDidPresent={() => setIsFullscreen(true)}
                onFullscreenPlayerWillDismiss={() => {
                    setIsFullscreen(false);
                    setIsPaused(true);
                }}
                onFullscreenPlayerDidDismiss={() => {
                    setIsFullscreen(false);
                    handleBack();
                }}
            />

            {/* Visual Brightness Dimming Overlay controlled by right-side swipe gesture */}

            <ArtworkBackground
                artwork={artwork}
                isBuffering={playerState.isBuffering}
                hasStartedPlaying={playerState.isReady || playerState.currentTime > 0 || hasRenderedVideo}
                bufferProgress={effectiveBufferPct}
                bufferText={effectiveBufferText}
            />

            <WaitingLobby
                hasStartedPlaying={playerState.isReady || playerState.currentTime > 0 || hasRenderedVideo}
                isBuffering={playerState.isBuffering && playerState.currentTime === 0}
                opacity={bufferOpacity}
                bufferProgress={effectiveBufferPct}
                bufferText={effectiveBufferText}
            />
            {/* In-app controls overlay */}
            {renderControlsOverlay()}

            {/* Enhanced Audio / Resolution / Screen Fit Modal */}
            {activePickerModal !== null && (
            <Modal
                visible={true}
                transparent
                animationType="fade"
                onRequestClose={() => setActivePickerModal(null)}
            >
                <TouchableOpacity
                    style={pickerStyles.backdrop}
                    activeOpacity={1}
                    onPress={() => setActivePickerModal(null)}
                >
                    <TouchableOpacity activeOpacity={1} style={pickerStyles.sheet}>
                        <View style={pickerStyles.header}>
                            <Text style={pickerStyles.title}>
                                {activePickerModal === 'audio'
                                    ? 'Audio Track'
                                    : activePickerModal === 'resolution'
                                    ? 'Video Resolution'
                                    : 'Screen Fit'}
                            </Text>
                            <TouchableOpacity onPress={() => setActivePickerModal(null)} hitSlop={8}>
                                <Ionicons name="close" size={22} color="#ffffff" />
                            </TouchableOpacity>
                        </View>

                        <ScrollView style={pickerStyles.list} showsVerticalScrollIndicator={false}>
                            {activePickerModal === 'audio' && (
                                <>
                                    <TouchableOpacity
                                        style={[pickerStyles.option, selectedAudioTrack === -1 && pickerStyles.optionActive]}
                                        onPress={() => {
                                            handleAudioSelect(-1);
                                            setActivePickerModal(null);
                                        }}
                                    >
                                        <View style={pickerStyles.optionLeft}>
                                            <Text style={pickerStyles.optionTitle}>Auto / Default</Text>
                                            <Text style={pickerStyles.optionSub}>Let player choose default audio</Text>
                                        </View>
                                        {selectedAudioTrack === -1 && (
                                            <Ionicons name="checkmark-circle" size={20} color="#30D158" />
                                        )}
                                    </TouchableOpacity>

                                    {availableAudioTracks.length === 0 ? (
                                        <Text style={pickerStyles.emptyText}>
                                            Only default audio track detected in this video.
                                        </Text>
                                    ) : (
                                        availableAudioTracks.map((track, idx) => {
                                            const trackIdx = track.index ?? idx;
                                            const isSelected = selectedAudioTrack === trackIdx;
                                            const lang = track.language ? String(track.language).toUpperCase() : '';
                                            const label = track.title || track.name || (lang ? `Audio ${idx + 1} (${lang})` : `Audio Track ${idx + 1}`);
                                            const meta = [lang, track.type, track.channels ? `${track.channels}ch` : '']
                                                .filter(Boolean)
                                                .join(' ? ');
                                            return (
                                                <TouchableOpacity
                                                    key={`audio-${trackIdx}-${idx}`}
                                                    style={[pickerStyles.option, isSelected && pickerStyles.optionActive]}
                                                    onPress={() => {
                                                        handleAudioSelect(trackIdx);
                                                        setActivePickerModal(null);
                                                    }}
                                                >
                                                    <View style={pickerStyles.optionLeft}>
                                                        <Text style={pickerStyles.optionTitle}>{label}</Text>
                                                        {meta ? <Text style={pickerStyles.optionSub}>{meta}</Text> : null}
                                                    </View>
                                                    {isSelected && (
                                                        <Ionicons name="checkmark-circle" size={20} color="#30D158" />
                                                    )}
                                                </TouchableOpacity>
                                            );
                                        })
                                    )}
                                </>
                            )}

                            {activePickerModal === 'resolution' && (
                                <>
                                    <TouchableOpacity
                                        style={[pickerStyles.option, selectedVideoTrack === 'auto' && pickerStyles.optionActive]}
                                        onPress={() => {
                                            setSelectedVideoTrack('auto');
                                            setActivePickerModal(null);
                                        }}
                                    >
                                        <View style={pickerStyles.optionLeft}>
                                            <Text style={pickerStyles.optionTitle}>Auto (Best Available)</Text>
                                            <Text style={pickerStyles.optionSub}>Adaptive quality based on video source</Text>
                                        </View>
                                        {selectedVideoTrack === 'auto' && (
                                            <Ionicons name="checkmark-circle" size={20} color="#30D158" />
                                        )}
                                    </TouchableOpacity>

                                    {[...availableVideoTracks]
                                        .map((vt, idx) => ({ ...vt, _idx: vt.index ?? idx }))
                                        .sort((a, b) => (b.height || 0) - (a.height || 0))
                                        .map((vt) => {
                                            const isSelected = selectedVideoTrack === vt._idx;
                                            const resLabel = vt.height
                                                ? `${vt.height}p${vt.height >= 2160 ? ' (4K)' : vt.height >= 1080 ? ' (FHD)' : vt.height >= 720 ? ' (HD)' : ''}`
                                                : `Track ${vt._idx + 1}`;
                                            const bitrate = vt.bitrate ? `${(vt.bitrate / 1000000).toFixed(1)} Mbps` : '';
                                            const dims = vt.width && vt.height ? `${vt.width}?${vt.height}` : '';
                                            const sub = [dims, bitrate, vt.codecs].filter(Boolean).join(' ? ');
                                            return (
                                                <TouchableOpacity
                                                    key={`res-${vt._idx}`}
                                                    style={[pickerStyles.option, isSelected && pickerStyles.optionActive]}
                                                    onPress={() => {
                                                        setSelectedVideoTrack(vt._idx);
                                                        setActivePickerModal(null);
                                                    }}
                                                >
                                                    <View style={pickerStyles.optionLeft}>
                                                        <Text style={pickerStyles.optionTitle}>{resLabel}</Text>
                                                        {sub ? <Text style={pickerStyles.optionSub}>{sub}</Text> : null}
                                                    </View>
                                                    {isSelected && (
                                                        <Ionicons name="checkmark-circle" size={20} color="#30D158" />
                                                    )}
                                                </TouchableOpacity>
                                            );
                                        })}

                                    {streams && streams.length > 1 && (
                                        <>
                                            <Text style={pickerStyles.sectionDivider}>Available Stream Sources</Text>
                                            {streams.map((st: any, idx: number) => {
                                                const isCurr = idx === currentStreamIndex;
                                                return (
                                                    <TouchableOpacity
                                                        key={`stream-src-${idx}`}
                                                        style={[pickerStyles.option, isCurr && pickerStyles.optionActive]}
                                                        onPress={() => {
                                                            handleStreamSelect(idx);
                                                            setActivePickerModal(null);
                                                        }}
                                                    >
                                                        <View style={pickerStyles.optionLeft}>
                                                            <Text style={pickerStyles.optionTitle} numberOfLines={1}>
                                                                {st.name || st.title || `Stream ${idx + 1}`}
                                                            </Text>
                                                            {st.title && st.name ? (
                                                                <Text style={pickerStyles.optionSub} numberOfLines={1}>{st.title}</Text>
                                                            ) : null}
                                                        </View>
                                                        {isCurr && (
                                                            <Ionicons name="checkmark-circle" size={20} color="#30D158" />
                                                        )}
                                                    </TouchableOpacity>
                                                );
                                            })}
                                        </>
                                    )}
                                </>
                            )}

                            {activePickerModal === 'fit' && (
                                <>
                                    {(
                                        [
                                            { mode: ResizeMode.CONTAIN, label: 'Fit Screen (Original)', desc: 'Preserve original aspect ratio without cropping' },
                                            { mode: ResizeMode.COVER, label: 'Fill / Zoom Crop', desc: 'Fill the entire screen by cropping edges' },
                                            { mode: ResizeMode.STRETCH, label: 'Stretch to Screen', desc: 'Stretch video to match screen dimensions' },
                                        ] as const
                                    ).map((item) => {
                                        const isSelected = contentFit === item.mode;
                                        return (
                                            <TouchableOpacity
                                                key={item.mode}
                                                style={[pickerStyles.option, isSelected && pickerStyles.optionActive]}
                                                onPress={() => {
                                                    setContentFit(item.mode);
                                                    showContentFitLabelTemporarily();
                                                    setActivePickerModal(null);
                                                }}
                                            >
                                                <View style={pickerStyles.optionLeft}>
                                                    <Text style={pickerStyles.optionTitle}>{item.label}</Text>
                                                    <Text style={pickerStyles.optionSub}>{item.desc}</Text>
                                                </View>
                                                {isSelected && (
                                                    <Ionicons name="checkmark-circle" size={20} color="#30D158" />
                                                )}
                                            </TouchableOpacity>
                                        );
                                    })}
                                </>
                            )}
                        </ScrollView>
                    </TouchableOpacity>
                </TouchableOpacity>
            </Modal>
            )}
        </View>
    );
};

const pickerStyles = StyleSheet.create({
    backdrop: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.72)',
        justifyContent: 'center',
        alignItems: 'center',
        padding: 20,
    },
    sheet: {
        width: '100%',
        maxWidth: 420,
        maxHeight: '75%',
        backgroundColor: '#14141C',
        borderRadius: 20,
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.12)',
        padding: 16,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 12,
        paddingBottom: 10,
        borderBottomWidth: 1,
        borderBottomColor: 'rgba(255, 255, 255, 0.08)',
    },
    title: {
        fontSize: 17,
        fontWeight: '800',
        color: '#ffffff',
    },
    list: {
        maxHeight: 340,
    },
    option: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 12,
        paddingHorizontal: 12,
        borderRadius: 12,
        marginBottom: 6,
        backgroundColor: 'rgba(255, 255, 255, 0.04)',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.06)',
    },
    optionActive: {
        backgroundColor: 'rgba(48, 209, 88, 0.12)',
        borderColor: 'rgba(48, 209, 88, 0.45)',
    },
    optionLeft: {
        flex: 1,
        paddingRight: 10,
    },
    optionTitle: {
        fontSize: 14,
        fontWeight: '700',
        color: '#ffffff',
    },
    optionSub: {
        fontSize: 11.5,
        color: '#8E8E93',
        marginTop: 2,
    },
    emptyText: {
        fontSize: 13,
        color: '#8E8E93',
        textAlign: 'center',
        paddingVertical: 16,
    },
    sectionDivider: {
        fontSize: 12,
        fontWeight: '700',
        color: '#8E8E93',
        marginTop: 10,
        marginBottom: 8,
        textTransform: 'uppercase',
        letterSpacing: 0.6,
    },
});
