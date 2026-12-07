import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Animated,
  Easing,
} from 'react-native';
import { Ionicons, MaterialIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from '@/components/Themed';
import BottomSpacing from '@/components/BottomSpacing';
import { useTheme } from '@/contexts/ThemeContext';
import BlurGradientBackground from '@/components/BlurGradientBackground';
import ServerConfiguration from '@/components/ServerConfig';
import ManualDomainBrowserModal from '@/components/ManualDomainBrowserModal';
import { isHapticsSupported, showAlert } from '@/utils/platform';
import * as Haptics from 'expo-haptics';
import * as Clipboard from 'expo-clipboard';
import {
  DEFAULT_TAMILMV_BASE_URL,
  getTamilMVBaseUrlAsync,
  setTamilMVBaseUrl,
  resetTamilMVBaseUrl,
  autoDetectTamilMVDomain,
  pingTamilMV,
  PingResult,
  normalizeTamilMvUrl,
} from '@/hooks/useTamilMv';

const TamilMvSettingsScreen: React.FC = () => {
  const router = useRouter();
  const { theme } = useTheme();
  const isAndroidMobile = Platform.OS === 'android' && !Platform.isTV;
  const [activeTab, setActiveTab] = useState<'domain' | 'server'>('domain');
  const [activeUrl, setActiveUrl] = useState<string>(DEFAULT_TAMILMV_BASE_URL);
  const [urlInput, setUrlInput] = useState<string>(DEFAULT_TAMILMV_BASE_URL);
  const [isPinging, setIsPinging] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isAutoDetecting, setIsAutoDetecting] = useState<boolean>(false);
  const [detectProgressText, setDetectProgressText] = useState<string>('');
  const [detectProgressRatio, setDetectProgressRatio] = useState<number>(0);
  const [pingResult, setPingResult] = useState<PingResult | null>(null);
  const [browserModalVisible, setBrowserModalVisible] = useState<boolean>(false);
  const [segmentedWidth, setSegmentedWidth] = useState<number>(0);

  // Animations
  const entranceFade = useRef(new Animated.Value(0)).current;
  const entranceSlide = useRef(new Animated.Value(18)).current;
  const pulseScale = useRef(new Animated.Value(1)).current;
  const pulseOpacity = useRef(new Animated.Value(0.65)).current;
  const tabAnim = useRef(new Animated.Value(0)).current;
  const shimmerAnim = useRef(new Animated.Value(0)).current;
  const widthAnim = useRef(new Animated.Value(0)).current;

  // Staggered entrance animation
  useEffect(() => {
    Animated.parallel([
      Animated.timing(entranceFade, {
        toValue: 1,
        duration: 380,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.spring(entranceSlide, {
        toValue: 0,
        tension: 65,
        friction: 11,
        useNativeDriver: true,
      }),
    ]).start();
  }, [entranceFade, entranceSlide]);

  // Pulsing radar ring animation
  useEffect(() => {
    const loop = Animated.loop(
      Animated.parallel([
        Animated.timing(pulseScale, {
          toValue: 1.55,
          duration: isAutoDetecting || isPinging ? 900 : 1800,
          easing: Easing.out(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulseOpacity, {
          toValue: 0,
          duration: isAutoDetecting || isPinging ? 900 : 1800,
          easing: Easing.out(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => {
      loop.stop();
      pulseScale.setValue(1);
      pulseOpacity.setValue(0.65);
    };
  }, [isAutoDetecting, isPinging, pulseScale, pulseOpacity]);

  // Segmented pill spring animation
  useEffect(() => {
    Animated.spring(tabAnim, {
      toValue: activeTab === 'domain' ? 0 : 1,
      tension: 80,
      friction: 11,
      useNativeDriver: true,
    }).start();
  }, [activeTab, tabAnim]);

  // Progress bar shimmer & width
  useEffect(() => {
    if (isAutoDetecting) {
      shimmerAnim.setValue(0);
      const loop = Animated.loop(
        Animated.timing(shimmerAnim, {
          toValue: 1,
          duration: 1100,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        })
      );
      loop.start();
      return () => loop.stop();
    }
  }, [isAutoDetecting, shimmerAnim]);

  useEffect(() => {
    Animated.timing(widthAnim, {
      toValue: isAutoDetecting ? Math.max(0.14, detectProgressRatio) : 0,
      duration: 340,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [isAutoDetecting, detectProgressRatio, widthAnim]);

  const triggerHaptic = useCallback(async (type: Haptics.ImpactFeedbackStyle = Haptics.ImpactFeedbackStyle.Light) => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(type);
    }
  }, []);

  const runPing = useCallback(async (targetUrl: string) => {
    setIsPinging(true);
    try {
      const result = await pingTamilMV(targetUrl);
      setPingResult(result);
      if (result.success && result.rssWorking) {
        triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
      }
    } catch (e: any) {
      setPingResult({
        success: false,
        latencyMs: 0,
        rssWorking: false,
        message: `Ping failed: ${e?.message || 'Unknown error'}`,
      });
    } finally {
      setIsPinging(false);
    }
  }, [triggerHaptic]);

  useEffect(() => {
    (async () => {
      const current = await getTamilMVBaseUrlAsync();
      setActiveUrl(current);
      setUrlInput(current);
      runPing(current);
    })();
  }, [runPing]);

  const handleAutoDetectDomain = async () => {
    await triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    setIsAutoDetecting(true);
    setDetectProgressRatio(0.18);
    setDetectProgressText('Checking known mirrors…');
    try {
      const working = await autoDetectTamilMVDomain((status) => {
        setDetectProgressText(status);
        if (status.includes('Searching')) setDetectProgressRatio(0.45);
        else if (status.includes('resolvers')) setDetectProgressRatio(0.68);
        else if (status.includes('Verifying')) setDetectProgressRatio(0.84);
        else if (status.includes('Configuring')) setDetectProgressRatio(1);
      });

      if (working) {
        setDetectProgressRatio(1);
        setActiveUrl(working);
        setUrlInput(working);
        showAlert('Mirror Connected', `Connected to live domain:\n\n${working}`);
        await runPing(working);
      } else {
        showAlert(
          'Auto-Detect Failed',
          'Could not find an active domain automatically. Try Browser Check or enter a URL manually.'
        );
      }
    } catch (e: any) {
      showAlert('Auto-Detect Error', e?.message || 'Failed to auto-detect working domain');
    } finally {
      setIsAutoDetecting(false);
      setDetectProgressText('');
      setDetectProgressRatio(0);
    }
  };

  const handleSaveAndTest = async () => {
    await triggerHaptic();
    const candidate = urlInput.trim();
    if (!candidate) {
      showAlert('Invalid URL', 'Please enter a valid website URL.');
      return;
    }
    const normalized = normalizeTamilMvUrl(candidate);
    setUrlInput(normalized);

    setIsSaving(true);
    try {
      await setTamilMVBaseUrl(normalized);
      setActiveUrl(normalized);
      await runPing(normalized);
    } catch (e: any) {
      showAlert('Error', `Failed to save URL: ${e?.message || 'Unknown error'}`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleReset = async () => {
    await triggerHaptic();
    await resetTamilMVBaseUrl();
    setActiveUrl(DEFAULT_TAMILMV_BASE_URL);
    setUrlInput(DEFAULT_TAMILMV_BASE_URL);
    await runPing(DEFAULT_TAMILMV_BASE_URL);
  };

  const handleCopyUrl = async () => {
    await triggerHaptic();
    await Clipboard.setStringAsync(activeUrl);
    showAlert('Copied', 'Domain URL copied to clipboard.');
  };

  const getStatusInfo = () => {
    if (isPinging) {
      return { label: 'Checking…', color: '#ffd60a', bg: 'rgba(255, 214, 10, 0.14)' };
    }
    if (!pingResult) {
      return { label: 'Untested', color: '#8E8E93', bg: 'rgba(142, 142, 147, 0.14)' };
    }
    if (pingResult.success && pingResult.rssWorking) {
      return { label: `Online • ${pingResult.latencyMs}ms`, color: '#30d158', bg: 'rgba(48, 209, 88, 0.14)' };
    }
    if (pingResult.isIspBlocked) {
      return { label: 'ISP Blocked', color: '#ff453a', bg: 'rgba(255, 69, 58, 0.16)' };
    }
    if (pingResult.success) {
      return { label: 'Feed Issue', color: '#ffd60a', bg: 'rgba(255, 214, 10, 0.14)' };
    }
    return { label: 'Offline', color: '#ff453a', bg: 'rgba(255, 69, 58, 0.16)' };
  };

  const statusInfo = getStatusInfo();
  const cardBorder = theme.cardBorder || 'rgba(255, 255, 255, 0.08)';
  const pillTranslateX = tabAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, Math.max(0, (segmentedWidth - 8) / 2)],
  });
  const progressBarWidth = widthAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  });
  const shimmerTranslate = shimmerAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [-120, 280],
  });

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar />
      <BlurGradientBackground />

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        {/* Single Clean Top Bar */}
        <View style={styles.topBar}>
          <TouchableOpacity
            style={[styles.topIconBtn, { borderColor: cardBorder }]}
            onPress={() => router.back()}
            hitSlop={8}
            activeOpacity={0.75}
          >
            <Ionicons name="chevron-back" size={22} color="#ffffff" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Connection & Server</Text>
          <TouchableOpacity
            style={[styles.topIconBtn, { borderColor: cardBorder }]}
            onPress={() => activeTab === 'domain' && runPing(activeUrl)}
            hitSlop={8}
            activeOpacity={0.75}
            disabled={activeTab !== 'domain' || isPinging}
          >
            {isPinging ? (
              <ActivityIndicator size="small" color={theme.primary} />
            ) : (
              <Ionicons
                name="refresh-outline"
                size={19}
                color={activeTab === 'domain' ? '#ffffff' : 'transparent'}
              />
            )}
          </TouchableOpacity>
        </View>

        {/* Animated Segmented Switcher (hidden on Android mobile) */}
        {!isAndroidMobile && (
        <View
          style={[styles.segmentedWrap, { borderColor: cardBorder }]}
          onLayout={(e) => setSegmentedWidth(e.nativeEvent.layout.width)}
        >
          {segmentedWidth > 0 && (
            <Animated.View
              style={[
                styles.segmentedIndicator,
                {
                  width: (segmentedWidth - 8) / 2,
                  backgroundColor: theme.primary,
                  transform: [{ translateX: pillTranslateX }],
                },
              ]}
            />
          )}

          <TouchableOpacity
            style={styles.segmentedBtn}
            onPress={() => {
              triggerHaptic();
              setActiveTab('domain');
            }}
            activeOpacity={0.85}
          >
            <Ionicons
              name="globe-outline"
              size={15}
              color={activeTab === 'domain' ? '#ffffff' : '#8E8E93'}
            />
            <Text style={[styles.segmentedText, activeTab === 'domain' && styles.segmentedTextActive]}>
              Domain
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.segmentedBtn}
            onPress={() => {
              triggerHaptic();
              setActiveTab('server');
            }}
            activeOpacity={0.85}
          >
            <Ionicons
              name="server-outline"
              size={15}
              color={activeTab === 'server' ? '#ffffff' : '#8E8E93'}
            />
            <Text style={[styles.segmentedText, activeTab === 'server' && styles.segmentedTextActive]}>
              Streaming Server
            </Text>
          </TouchableOpacity>
        </View>
        )}

        {!isAndroidMobile && activeTab === 'server' ? (
          <Animated.View
            style={[
              styles.serverContainer,
              { opacity: entranceFade, transform: [{ translateY: entranceSlide }] },
            ]}
          >
            <ServerConfiguration
              serverName="Server"
              serverType="stremio"
              defaultUrl="http://127.0.0.1:11470"
            />
          </Animated.View>
        ) : (
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            <Animated.View
              style={{
                opacity: entranceFade,
                transform: [{ translateY: entranceSlide }],
              }}
            >
              {/* Signal Hero Card */}
              <View style={[styles.heroCard, { borderColor: cardBorder }]}>
                <LinearGradient
                  colors={[theme.primary + '24', 'rgba(19, 19, 26, 0)']}
                  start={{ x: 0.5, y: 0 }}
                  end={{ x: 0.5, y: 1 }}
                  style={styles.heroGlow}
                />

                {/* Pulsing Signal Orb */}
                <View style={styles.orbWrapper}>
                  <Animated.View
                    style={[
                      styles.orbPulseRing,
                      {
                        borderColor: statusInfo.color,
                        opacity: pulseOpacity,
                        transform: [{ scale: pulseScale }],
                      },
                    ]}
                  />
                  <View style={[styles.orbCore, { backgroundColor: statusInfo.bg, borderColor: statusInfo.color + '55' }]}>
                    <Ionicons
                      name={isAutoDetecting ? 'radio-outline' : 'globe-outline'}
                      size={24}
                      color={statusInfo.color}
                    />
                  </View>
                </View>

                <View style={[styles.statusBadge, { backgroundColor: statusInfo.bg }]}>
                  <View style={[styles.statusDot, { backgroundColor: statusInfo.color }]} />
                  <Text style={[styles.statusBadgeText, { color: statusInfo.color }]}>
                    {statusInfo.label}
                  </Text>
                </View>

                <Text style={styles.heroDomain} numberOfLines={1}>
                  {activeUrl.replace(/^https?:\/\//, '')}
                </Text>

                <View style={styles.heroChipsRow}>
                  <View style={[styles.infoChip, { borderColor: cardBorder }]}>
                    <Text style={styles.infoChipLabel}>HTTP</Text>
                    <Text style={styles.infoChipValue}>
                      {pingResult?.httpStatus !== undefined ? `${pingResult.httpStatus}` : '—'}
                    </Text>
                  </View>
                  <View style={[styles.infoChip, { borderColor: cardBorder }]}>
                    <Text style={styles.infoChipLabel}>Feed</Text>
                    <Text
                      style={[
                        styles.infoChipValue,
                        { color: pingResult?.rssWorking ? '#30d158' : pingResult ? '#ffd60a' : '#8E8E93' },
                      ]}
                    >
                      {pingResult?.rssWorking ? 'Healthy' : pingResult ? 'Issues' : '—'}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={[styles.infoChip, { borderColor: cardBorder, backgroundColor: theme.iconBg }]}
                    onPress={handleCopyUrl}
                    activeOpacity={0.75}
                  >
                    <Ionicons name="copy-outline" size={12} color={theme.primary} />
                    <Text style={[styles.infoChipValue, { color: theme.primaryLight || theme.primary }]}>
                      Copy
                    </Text>
                  </TouchableOpacity>
                </View>

                {pingResult && !pingResult.success && pingResult.message ? (
                  <Text style={styles.pingErrorCaption} numberOfLines={2}>
                    {pingResult.message}
                  </Text>
                ) : null}
              </View>

              {/* Colorful Animated Progress Bar */}
              {isAutoDetecting && (
                <View style={[styles.progressCard, { borderColor: cardBorder }]}>
                  <View style={styles.progressHeaderRow}>
                    <Text style={styles.progressTitle}>Scanning Live Mirrors</Text>
                    <Text style={[styles.progressPercent, { color: theme.primaryLight || theme.primary }]}>
                      {Math.round(detectProgressRatio * 100)}%
                    </Text>
                  </View>

                  <View style={styles.progressTrack}>
                    <Animated.View style={[styles.progressFillWrap, { width: progressBarWidth }]}>
                      <LinearGradient
                        colors={[theme.primary, '#EC4899', '#F59E0B', '#10B981', '#06B6D4']}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 0 }}
                        style={styles.progressGradient}
                      />
                      <Animated.View
                        style={[
                          styles.progressShimmer,
                          { transform: [{ translateX: shimmerTranslate }] },
                        ]}
                      />
                    </Animated.View>
                  </View>

                  <Text style={styles.progressStatusText} numberOfLines={1}>
                    {detectProgressText || 'Searching…'}
                  </Text>
                </View>
              )}

              {/* Domain Controls Panel */}
              <View style={[styles.actionPanel, { borderColor: cardBorder }]}>
                <Text style={styles.panelLabel}>Domain URL</Text>

                <View style={styles.inputRow}>
                  <View style={[styles.inputWrap, { borderColor: theme.indicator || cardBorder }]}>
                    <Ionicons name="link-outline" size={17} color={theme.primary} style={{ marginRight: 9 }} />
                    <TextInput
                      style={styles.textInput}
                      value={urlInput}
                      onChangeText={setUrlInput}
                      placeholder="https://www.1tamilmv.fr"
                      placeholderTextColor="#6E6E73"
                      autoCapitalize="none"
                      autoCorrect={false}
                      keyboardType="url"
                    />
                    {urlInput.length > 0 && (
                      <TouchableOpacity
                        onPress={() => setUrlInput('')}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Ionicons name="close-circle" size={17} color="#6E6E73" />
                      </TouchableOpacity>
                    )}
                  </View>

                  <TouchableOpacity
                    style={[styles.resetBtn, { borderColor: cardBorder }]}
                    onPress={handleReset}
                    activeOpacity={0.75}
                    accessibilityLabel="Reset to default domain"
                  >
                    <MaterialIcons name="restore" size={19} color="#ff453a" />
                  </TouchableOpacity>
                </View>

                <TouchableOpacity
                  style={[
                    styles.primaryBtnWrap,
                    (isAutoDetecting || isPinging) && styles.buttonDisabled,
                  ]}
                  onPress={handleAutoDetectDomain}
                  disabled={isAutoDetecting || isPinging}
                  activeOpacity={0.85}
                >
                  <LinearGradient
                    colors={[theme.primary, theme.primaryDark || theme.primary]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={styles.primaryBtnGradient}
                  >
                    {isAutoDetecting ? (
                      <ActivityIndicator size="small" color="#ffffff" />
                    ) : (
                      <>
                        <Ionicons name="sparkles" size={16} color="#ffffff" />
                        <Text style={styles.primaryBtnText}>Auto-Detect Working Domain</Text>
                      </>
                    )}
                  </LinearGradient>
                </TouchableOpacity>

                <View style={styles.dualActionRow}>
                  <TouchableOpacity
                    style={[
                      styles.secondaryBtn,
                      { borderColor: cardBorder, backgroundColor: theme.iconBg },
                      (isSaving || isPinging || isAutoDetecting) && styles.buttonDisabled,
                    ]}
                    onPress={handleSaveAndTest}
                    disabled={isSaving || isPinging || isAutoDetecting}
                    activeOpacity={0.8}
                  >
                    {isSaving || isPinging ? (
                      <ActivityIndicator size="small" color={theme.primary} />
                    ) : (
                      <>
                        <Ionicons name="checkmark-circle-outline" size={16} color={theme.primaryLight || theme.primary} />
                        <Text style={[styles.secondaryBtnText, { color: theme.primaryLight || theme.primary }]}>
                          Save & Test
                        </Text>
                      </>
                    )}
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.secondaryBtn, { borderColor: cardBorder }]}
                    onPress={async () => {
                      await triggerHaptic();
                      setBrowserModalVisible(true);
                    }}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="browsers-outline" size={16} color="#ffffff" />
                    <Text style={[styles.secondaryBtnText, { color: '#ffffff' }]}>
                      Manual Browser
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            </Animated.View>

            <BottomSpacing space={50} />
          </ScrollView>
        )}
      </KeyboardAvoidingView>

      <ManualDomainBrowserModal
        visible={browserModalVisible}
        onClose={() => setBrowserModalVisible(false)}
        onDomainSelected={async (normalized) => {
          setActiveUrl(normalized);
          setUrlInput(normalized);
          showAlert('Domain Updated', `Manually set domain to:\n\n${normalized}`);
          await runPing(normalized);
        }}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 14,
    maxWidth: 780,
    width: '100%',
    alignSelf: 'center',
  },
  topIconBtn: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: '#13131A',
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: -0.3,
  },
  segmentedWrap: {
    flexDirection: 'row',
    backgroundColor: '#13131A',
    borderWidth: 1,
    borderRadius: 16,
    padding: 4,
    marginHorizontal: 16,
    marginBottom: 14,
    maxWidth: 748,
    width: '92%',
    alignSelf: 'center',
    position: 'relative',
  },
  segmentedIndicator: {
    position: 'absolute',
    top: 4,
    left: 4,
    bottom: 4,
    borderRadius: 12,
  },
  segmentedBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 38,
    borderRadius: 12,
    gap: 6,
    zIndex: 1,
  },
  segmentedText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: '#8E8E93',
  },
  segmentedTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  serverContainer: {
    flex: 1,
    maxWidth: 780,
    width: '100%',
    alignSelf: 'center',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 4,
    maxWidth: 780,
    width: '100%',
    alignSelf: 'center',
  },
  heroCard: {
    backgroundColor: '#13131A',
    borderWidth: 1,
    borderRadius: 24,
    paddingVertical: 22,
    paddingHorizontal: 18,
    alignItems: 'center',
    marginBottom: 16,
    overflow: 'hidden',
  },
  heroGlow: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 90,
  },
  orbWrapper: {
    width: 64,
    height: 64,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  orbPulseRing: {
    position: 'absolute',
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 2,
  },
  orbCore: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 14,
    gap: 6,
    marginBottom: 8,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  statusBadgeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  heroDomain: {
    fontSize: 20,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.4,
    marginBottom: 14,
  },
  heroChipsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  infoChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 12,
    gap: 5,
  },
  infoChipLabel: {
    fontSize: 11.5,
    color: '#8E8E93',
    fontWeight: '600',
  },
  infoChipValue: {
    fontSize: 12,
    color: '#FFFFFF',
    fontWeight: '700',
  },
  pingErrorCaption: {
    marginTop: 12,
    fontSize: 11.5,
    color: '#ff6961',
    textAlign: 'center',
    lineHeight: 16,
  },
  progressCard: {
    backgroundColor: '#13131A',
    borderWidth: 1,
    borderRadius: 20,
    padding: 16,
    marginBottom: 16,
  },
  progressHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  progressTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  progressPercent: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  progressTrack: {
    height: 10,
    borderRadius: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    overflow: 'hidden',
    marginBottom: 8,
  },
  progressFillWrap: {
    height: '100%',
    borderRadius: 5,
    overflow: 'hidden',
  },
  progressGradient: {
    flex: 1,
  },
  progressShimmer: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 60,
    backgroundColor: 'rgba(255, 255, 255, 0.3)',
    borderRadius: 5,
  },
  progressStatusText: {
    fontSize: 11.5,
    color: '#8E8E93',
    fontWeight: '500',
  },
  actionPanel: {
    backgroundColor: '#13131A',
    borderWidth: 1,
    borderRadius: 24,
    padding: 18,
  },
  panelLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#8E8E93',
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    marginBottom: 10,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 14,
  },
  inputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    paddingHorizontal: 12,
  },
  textInput: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 14,
  },
  resetBtn: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 69, 58, 0.1)',
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnWrap: {
    borderRadius: 15,
    overflow: 'hidden',
    marginBottom: 10,
  },
  primaryBtnGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 48,
    gap: 8,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '700',
  },
  dualActionRow: {
    flexDirection: 'row',
    gap: 10,
  },
  secondaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    gap: 6,
  },
  secondaryBtnText: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  buttonDisabled: {
    opacity: 0.55,
  },
});

export default TamilMvSettingsScreen;
