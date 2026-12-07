import React, { useState, useCallback } from 'react';
import {
  StyleSheet,
  Pressable,
  View,
  ScrollView,
  Modal,
  TouchableOpacity,
  Platform,
} from 'react-native';
import { Ionicons, MaterialIcons } from '@expo/vector-icons';
import { StatusBar, Text } from '@/components/Themed';
import { useRouter, useFocusEffect } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { isHapticsSupported } from '@/utils/platform';
import { SafeAreaView } from 'react-native-safe-area-context';
import BottomSpacing from '@/components/BottomSpacing';
import Constants from 'expo-constants';
import BlurGradientBackground from '@/components/BlurGradientBackground';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '@/contexts/ThemeContext';
import { ThemeSelector } from '@/components/settings/ThemeSelector';
import { StorageCleanupCard } from '@/components/settings/StorageCleanupCard';
import { dataConsumptionService, DataConsumptionStats } from '@/services/DataConsumptionService';
import { tamilMVNotificationService } from '@/services/TamilMVNotificationService';
import { isScreenKeepAwakeEnabled } from '@/utils/StremioKeepAliveManager';
import { addonService } from '@/services/AddonService';

const PopupSheet: React.FC<{ children: React.ReactNode; style: any }> = ({ children, style }) => {
  if (Platform.OS === 'ios') {
    return (
      <BlurView intensity={45} tint="dark" style={style}>
        {children}
      </BlurView>
    );
  }
  return <View style={style}>{children}</View>;
};

interface SettingItemProps {
  title: string;
  icon: keyof typeof Ionicons.glyphMap;
  iconColor?: string;
  valueText?: string;
  valueColor?: string;
  chevronColor?: string;
  onPress: () => void;
}

const SettingItem: React.FC<SettingItemProps> = ({
  title,
  icon,
  iconColor,
  valueText,
  valueColor,
  chevronColor,
  onPress,
}) => {
  const [isPressed, setIsPressed] = useState(false);

  return (
    <Pressable
      style={[
        styles.settingItem,
        {
          backgroundColor: isPressed ? 'rgba(255, 255, 255, 0.05)' : 'transparent',
        },
      ]}
      onPress={onPress}
      onPressIn={() => setIsPressed(true)}
      onPressOut={() => setIsPressed(false)}
    >
      <View style={styles.leftContent}>
        <Ionicons
          name={icon}
          size={21}
          color={iconColor || 'rgba(255, 255, 255, 0.72)'}
          style={styles.itemIcon}
        />
        <Text style={styles.settingText} numberOfLines={1}>
          {title}
        </Text>
      </View>
      <View style={styles.rightContent}>
        {valueText ? (
          <Text
            style={[
              styles.valueText,
              { color: valueColor || 'rgba(255, 255, 255, 0.45)' },
            ]}
            numberOfLines={1}
          >
            {valueText}
          </Text>
        ) : null}
        <MaterialIcons
          name="chevron-right"
          size={20}
          color={chevronColor || 'rgba(255, 255, 255, 0.35)'}
        />
      </View>
    </Pressable>
  );
};

const SettingsScreen = () => {
  const router = useRouter();
  const appVersion = Constants.expoConfig?.version || '1.0.0';
  const { theme } = useTheme();

  // Modals for Theme Selection & Storage Cleanup
  const [themeModalVisible, setThemeModalVisible] = useState(false);
  const [storageModalVisible, setStorageModalVisible] = useState(false);
  const [dataStats, setDataStats] = useState<DataConsumptionStats | null>(null);
  const [notifEnabled, setNotifEnabled] = useState(false);
  const [screenKeepAwake, setScreenKeepAwake] = useState(true);
  const [addonsCount, setAddonsCount] = useState(() => addonService.getEnabledAddons().length);
  const [deviceSummary, setDeviceSummary] = useState<{
    total: number;
    subscribed: number;
    trial: number;
  } | null>(null);

  const loadDataStats = useCallback(async (force = false) => {
    try {
      const stats = await dataConsumptionService.getDataConsumptionStats();
      setDataStats(stats);
    } catch (err) {
      console.warn('[Settings] Failed to load data consumption stats:', err);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      // 1. Fast synchronous updates (immediate UI response)
      setNotifEnabled(tamilMVNotificationService.isNotificationsEnabled());
      setScreenKeepAwake(isScreenKeepAwakeEnabled());
      setAddonsCount(addonService.getEnabledAddons().length);

      // 2. Defer heavy I/O calculation until after tab transition completes
      const url = (process.env.EXPO_PUBLIC_SUPABASE_URL || '').trim().replace(/\/$/, '');
      const anonKey = (process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '').trim();
      if (url && anonKey) {
        fetch(`${url}/rest/v1/deviceDetails?select=device_id,is_subscribed,trial_ends_at`, {
          headers: {
            apikey: anonKey,
            Authorization: `Bearer ${anonKey}`,
            Accept: 'application/json',
          },
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((rows) => {
            if (Array.isArray(rows)) {
              const now = Date.now();
              let subscribed = 0;
              let trial = 0;
              for (const row of rows) {
                if (row?.is_subscribed) {
                  subscribed += 1;
                } else if (row?.trial_ends_at && new Date(row.trial_ends_at).getTime() > now) {
                  trial += 1;
                }
              }
              setDeviceSummary({ total: rows.length, subscribed, trial });
            }
          })
          .catch(() => {});
      }

      const timer = setTimeout(() => {
        loadDataStats();
      }, 100);

      return () => clearTimeout(timer);
    }, [loadDataStats])
  );

  const triggerHaptic = async () => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
  };

  const handleBackPress = async () => {
    await triggerHaptic();
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)');
    }
  };

  const onSettingsItemPress = async (route: string) => {
    await triggerHaptic();
    router.push({ pathname: route as any });
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar />
      <BlurGradientBackground />

      {/* Top Navigation Bar */}
      <View style={styles.topBar}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={handleBackPress}
          activeOpacity={0.75}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Ionicons name="chevron-back" size={20} color="#FFFFFF" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Settings</Text>
        <View style={styles.topBarSpacer} />
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollViewContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Subscribers Banner Card */}
        <TouchableOpacity
          activeOpacity={0.86}
          onPress={() => onSettingsItemPress('/settings/subscribers')}
          style={styles.deviceCardWrapper}
        >
          <LinearGradient
            colors={[theme.iconBg, theme.ripple, 'rgba(18, 20, 28, 0.96)']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[styles.deviceCardGradient, { borderColor: theme.cardBorder }]}
          >
            <View style={styles.deviceCardHeader}>
              <View style={styles.deviceCardTitleRow}>
                <LinearGradient
                  colors={[theme.iconBg, theme.ripple]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={[styles.deviceCardIconBadge, { borderWidth: 1, borderColor: theme.cardBorder }]}
                >
                  <Ionicons name="people" size={20} color={theme.primary} />
                </LinearGradient>
                <View style={styles.deviceCardTextCol}>
                  <Text style={styles.deviceCardTitle}>Subscribers</Text>
                  <Text style={styles.deviceCardSubtitle} numberOfLines={1}>
                    Devices & subscription passes
                  </Text>
                </View>
              </View>

              <View style={[styles.deviceViewAllPill, { backgroundColor: theme.iconBg, borderColor: theme.cardBorder }]}>
                <Text style={[styles.deviceViewAllText, { color: theme.primary }]}>
                  {deviceSummary ? `${deviceSummary.total} ${deviceSummary.total === 1 ? 'Device' : 'Devices'}` : 'Open'}
                </Text>
                <Ionicons name="chevron-forward" size={14} color={theme.primary} />
              </View>
            </View>

            <View style={styles.subStatusChipsRow}>
              <View style={[styles.subStatusChip, { borderColor: 'rgba(48, 209, 88, 0.28)', backgroundColor: 'rgba(48, 209, 88, 0.10)' }]}>
                <View style={[styles.subChipDot, { backgroundColor: '#30D158' }]} />
                <Text style={[styles.subChipText, { color: '#30D158' }]}>
                  {deviceSummary ? deviceSummary.subscribed : '--'} Paid
                </Text>
              </View>

              <View style={[styles.subStatusChip, { borderColor: 'rgba(10, 132, 255, 0.28)', backgroundColor: 'rgba(10, 132, 255, 0.10)' }]}>
                <View style={[styles.subChipDot, { backgroundColor: '#0A84FF' }]} />
                <Text style={[styles.subChipText, { color: '#0A84FF' }]}>
                  {deviceSummary ? deviceSummary.trial : '--'} Trial
                </Text>
              </View>

              <View style={[styles.subStatusChip, { borderColor: 'rgba(255, 69, 58, 0.28)', backgroundColor: 'rgba(255, 69, 58, 0.10)' }]}>
                <View style={[styles.subChipDot, { backgroundColor: '#FF453A' }]} />
                <Text style={[styles.subChipText, { color: '#FF453A' }]}>
                  {deviceSummary ? Math.max(0, deviceSummary.total - deviceSummary.subscribed - deviceSummary.trial) : '--'} Ended
                </Text>
              </View>
            </View>
          </LinearGradient>
        </TouchableOpacity>

        {/* Primary Settings Card */}
        <View style={styles.settingsGroup}>
          {Platform.OS === 'ios' && (
            <SettingItem
              title="App Configuration"
              icon="options-outline"
              iconColor={theme.primary}
              valueText="Admin"
              valueColor={theme.primary}
              chevronColor={theme.primary}
              onPress={() => onSettingsItemPress('/settings/appconfiguration')}
            />
          )}
          <SettingItem
            title="Theme Selection"
            icon="color-palette-outline"
            valueText={theme.displayName || theme.name}
            onPress={async () => {
              await triggerHaptic();
              setThemeModalVisible(true);
            }}
          />
          <SettingItem
            title="Storage & Data Saver"
            icon="pie-chart-outline"
            valueText={dataStats ? dataStats.todayFormatted : undefined}
            onPress={async () => {
              await triggerHaptic();
              setStorageModalVisible(true);
            }}
          />
          <SettingItem
            title="Connection & Alerts"
            icon="globe-outline"
            valueText={notifEnabled ? 'Alerts On' : undefined}
            valueColor="#30d158"
            onPress={() => onSettingsItemPress('/settings/tamilmv')}
          />
          <SettingItem
            title="Streaming Server"
            icon="server-outline"
            valueText={screenKeepAwake ? 'Active' : undefined}
            valueColor="#30d158"
            onPress={() => onSettingsItemPress('/settings/stremioserver')}
          />
          <SettingItem
            title="Stremio Addons"
            icon="extension-puzzle-outline"
            valueText={addonsCount > 0 ? `${addonsCount} Active` : undefined}
            onPress={() => onSettingsItemPress('/settings/addons')}
          />
          <SettingItem
            title="OpenSubtitles"
            icon="chatbox-ellipses-outline"
            onPress={() => onSettingsItemPress('/settings/opensubtitles')}
          />
          <SettingItem
            title="TMDB Metadata"
            icon="film-outline"
            onPress={() => onSettingsItemPress('/settings/tmdb')}
          />
        </View>

        {/* Support & About Group */}
        <View style={styles.settingsGroup}>
          <SettingItem
            title="Buy Me a Coffee"
            icon="cafe"
            iconColor="#FF9F0A"
            valueText="Support"
            valueColor="#FF9F0A"
            chevronColor="#FF9F0A"
            onPress={() => onSettingsItemPress('/settings/coffee')}
          />
          <SettingItem
            title="About Us"
            icon="information-circle-outline"
            valueText={`v${appVersion}`}
            onPress={() => onSettingsItemPress('/settings/about')}
          />
        </View>

        <BottomSpacing space={50} />
      </ScrollView>

      {/* Theme Selection Modal (Lazy Mounted) */}
      <Modal
        visible={themeModalVisible}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setThemeModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable style={styles.modalDismissArea} onPress={() => setThemeModalVisible(false)} />
          <PopupSheet style={styles.popupSheet}>
            <View style={styles.modalDragHandle} />
            <View style={styles.popupHeader}>
              <View style={styles.popupHeaderTitleGroup}>
                <View style={[styles.popupIconBox, { backgroundColor: theme.iconBg }]}>
                  <Ionicons name="color-palette" size={18} color={theme.primary} />
                </View>
                <Text style={styles.popupTitle}>Theme Selection</Text>
              </View>
              <TouchableOpacity
                onPress={() => setThemeModalVisible(false)}
                style={styles.popupCloseButton}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Ionicons name="close" size={18} color="#ffffff" />
              </TouchableOpacity>
            </View>
            <ScrollView
              style={styles.popupScroll}
              contentContainerStyle={styles.popupScrollContent}
              showsVerticalScrollIndicator={false}
            >
              {themeModalVisible && (
                <ThemeSelector showPreviewBar={false} showNavigationLink={true} />
              )}
            </ScrollView>
          </PopupSheet>
        </View>
      </Modal>

      {/* Storage & Data Cleanup Modal (Lazy Mounted) */}
      <Modal
        visible={storageModalVisible}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setStorageModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable style={styles.modalDismissArea} onPress={() => setStorageModalVisible(false)} />
          <PopupSheet style={styles.popupSheet}>
            <View style={styles.modalDragHandle} />
            <View style={styles.popupHeader}>
              <View style={styles.popupHeaderTitleGroup}>
                <View style={[styles.popupIconBox, { backgroundColor: theme.iconBg }]}>
                  <Ionicons name="server-outline" size={18} color={theme.primary} />
                </View>
                <Text style={styles.popupTitle}>Storage & Data Cleanup</Text>
              </View>
              <TouchableOpacity
                onPress={() => setStorageModalVisible(false)}
                style={styles.popupCloseButton}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Ionicons name="close" size={18} color="#ffffff" />
              </TouchableOpacity>
            </View>
            <ScrollView
              style={styles.popupScroll}
              contentContainerStyle={styles.popupScrollContent}
              showsVerticalScrollIndicator={false}
            >
              {storageModalVisible && (
                <StorageCleanupCard onStatsChange={() => loadDataStats()} />
              )}
            </ScrollView>
          </PopupSheet>
        </View>
      </Modal>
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
    paddingBottom: 16,
    maxWidth: 780,
    width: '100%',
    alignSelf: 'center',
  },
  backButton: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: '#13131A',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.06)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: -0.3,
  },
  topBarSpacer: {
    width: 42,
    height: 42,
  },
  scrollViewContent: {
    paddingTop: 4,
    paddingBottom: 40,
    maxWidth: 780,
    width: '100%',
    alignSelf: 'center',
  },

  /* Grouped Cards */
  settingsGroup: {
    marginHorizontal: 16,
    marginBottom: 16,
    backgroundColor: '#13131A',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.06)',
    paddingVertical: 6,
    overflow: 'hidden',
  },
  settingItem: {
    flexDirection: 'row',
    paddingVertical: 15,
    paddingHorizontal: 18,
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: 54,
  },
  leftContent: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  itemIcon: {
    marginRight: 14,
  },
  settingText: {
    fontSize: 15.5,
    fontWeight: '500',
    color: '#FFFFFF',
    letterSpacing: -0.2,
    flexShrink: 1,
  },
  rightContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginLeft: 12,
  },
  valueText: {
    fontSize: 14,
    fontWeight: '500',
    letterSpacing: -0.1,
  },

  /* Bottom sheet popup styles */
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
  },
  modalDismissArea: {
    flex: 1,
  },
  popupSheet: {
    backgroundColor: 'rgba(18, 18, 24, 0.96)',
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.12)',
    paddingTop: 10,
    paddingBottom: 36,
    maxHeight: '85%',
  },
  modalDragHandle: {
    width: 38,
    height: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 12,
  },
  popupHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    marginBottom: 14,
  },
  popupHeaderTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  popupIconBox: {
    width: 32,
    height: 32,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  popupTitle: {
    color: '#ffffff',
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  popupCloseButton: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  popupScroll: {
    paddingHorizontal: 16,
  },
  popupScrollContent: {
    paddingBottom: 24,
  },
  deviceCardWrapper: {
    marginBottom: 18,
    borderRadius: 20,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  deviceCardGradient: {
    padding: 16,
    position: 'relative',
    overflow: 'hidden',
  },
  deviceCardGlow: {
    position: 'absolute',
    top: -40,
    right: -30,
    width: 130,
    height: 130,
    borderRadius: 65,
  },
  deviceCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  deviceCardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 12,
  },
  deviceCardIconBadge: {
    width: 42,
    height: 42,
    borderRadius: 13,
    justifyContent: 'center',
    alignItems: 'center',
  },
  deviceCardTextCol: {
    flex: 1,
  },
  deviceCardTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  deviceCardTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  deviceLivePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: 'rgba(48, 209, 88, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(48, 209, 88, 0.35)',
  },
  deviceLiveDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: '#30D158',
  },
  deviceLiveText: {
    color: '#30D158',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  deviceCardSubtitle: {
    color: 'rgba(255, 255, 255, 0.58)',
    fontSize: 12,
    marginTop: 3,
  },
  deviceViewAllPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.09)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    marginLeft: 8,
  },
  deviceViewAllText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '600',
  },
  deviceRatioTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    flexDirection: 'row',
    overflow: 'hidden',
    marginBottom: 12,
    gap: 2,
  },
  deviceRatioSegment: {
    height: '100%',
    borderRadius: 2,
  },
  deviceStatsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  deviceStatTile: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.07)',
  },
  deviceStatIconCircle: {
    width: 28,
    height: 28,
    borderRadius: 9,
    justifyContent: 'center',
    alignItems: 'center',
  },
  deviceStatLabel: {
    color: '#A1A1AA',
    fontSize: 10.5,
    fontWeight: '600',
  },
  deviceStatValue: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
    lineHeight: 19,
  },
  subStatusChipsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  subStatusChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  subChipDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  subChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
});

export default SettingsScreen;
