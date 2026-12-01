import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  ScrollView,
  Switch,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { isHapticsSupported, showAlert, confirmAction } from '@/utils/platform';
import * as Haptics from 'expo-haptics';
import * as Clipboard from 'expo-clipboard';
import BottomSpacing from '@/components/BottomSpacing';
import { useTheme } from '@/contexts/ThemeContext';
import { router } from 'expo-router';
import BlurGradientBackground from '@/components/BlurGradientBackground';
import { StatusBar } from '@/components/Themed';
import {
  addonService,
  InstalledAddon,
  POPULAR_ADDONS,
} from '@/services/AddonService';
import { pingEmbeddedServer } from '@/utils/StremioServerManager';

export default function AddonSettingsScreen() {
  const { theme } = useTheme();
  const [manifestUrl, setManifestUrl] = useState('');
  const [isInstalling, setIsInstalling] = useState(false);
  const [installedAddons, setInstalledAddons] = useState<InstalledAddon[]>([]);
  const [isServerOnline, setIsServerOnline] = useState<boolean | null>(null);

  const loadData = useCallback(() => {
    const raw = addonService.getInstalledAddons();
    const deduped = addonService.deduplicateAddons(raw);
    setInstalledAddons(deduped);
  }, []);

  useEffect(() => {
    loadData();
    const unsub = addonService.subscribe(loadData);
    pingEmbeddedServer().then((online) => setIsServerOnline(online));
    return unsub;
  }, [loadData]);

  const handlePaste = async () => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    try {
      const text = await Clipboard.getStringAsync();
      if (text) {
        setManifestUrl(text.trim());
      }
    } catch {}
  };

  const handleInstallCustom = async (urlToInstall?: string) => {
    const targetUrl = (urlToInstall || manifestUrl).trim();
    if (!targetUrl) {
      showAlert('Error', 'Please enter or paste a valid Stremio addon manifest URL.');
      return;
    }

    if (await isHapticsSupported()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    }

    setIsInstalling(true);
    try {
      const installed = await addonService.installAddon(targetUrl);
      setManifestUrl('');
      showAlert(
        'Addon Installed',
        `Successfully installed "${installed.manifest.name}" (v${installed.manifest.version || '1.0.0'}).`
      );
    } catch (err: any) {
      showAlert(
        'Installation Failed',
        err.message || 'Could not fetch or validate the addon manifest. Please check the URL and internet connection.'
      );
    } finally {
      setIsInstalling(false);
    }
  };

  const handleToggle = async (addon: InstalledAddon, val: boolean) => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    addonService.toggleAddon(addon.transportUrl, val);
  };

  const handleDelete = async (addon: InstalledAddon) => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    }
    const confirmed = await confirmAction(
      'Uninstall Addon',
      `Are you sure you want to remove "${addon.manifest.name}"?`,
      'Uninstall'
    );
    if (confirmed) {
      addonService.removeAddon(addon.transportUrl);
    }
  };

  const isAddonInstalled = (url: string, presetId?: string) => {
    const clean = addonService.cleanManifestUrl(url);
    return installedAddons.some(
      (a) => a.transportUrl === clean || (presetId && a.manifest.id === presetId)
    );
  };

  const cardBorder = theme.cardBorder || 'rgba(255, 255, 255, 0.07)';

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar />
      <BlurGradientBackground />

      {/* Top Bar */}
      <View style={styles.topBar}>
        <TouchableOpacity
          style={[styles.backButton, { borderColor: cardBorder }]}
          onPress={() => router.back()}
          hitSlop={8}
          activeOpacity={0.75}
        >
          <Ionicons name="chevron-back" size={22} color="#ffffff" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Stremio Addons</Text>
        <View style={styles.topBarSpacer} />
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* Engine Status Strip */}
        <View style={[styles.statusCard, { borderColor: cardBorder }]}>
          <View style={styles.statusLeft}>
            <View
              style={[
                styles.statusIconWrap,
                { backgroundColor: isServerOnline ? 'rgba(48, 209, 88, 0.14)' : theme.iconBg },
              ]}
            >
              <Ionicons
                name="server-outline"
                size={18}
                color={isServerOnline ? '#30d158' : theme.primary}
              />
            </View>
            <View style={styles.statusTextWrap}>
              <Text style={styles.statusTitle}>Streaming Engine</Text>
              <Text style={styles.statusSubtitle}>
                {isServerOnline
                  ? 'Local server active on port 11470'
                  : 'Starts automatically on playback'}
              </Text>
            </View>
          </View>
          <View
            style={[
              styles.statusPill,
              {
                backgroundColor: isServerOnline
                  ? 'rgba(48, 209, 88, 0.14)'
                  : 'rgba(255, 214, 10, 0.14)',
              },
            ]}
          >
            <View
              style={[
                styles.statusDot,
                { backgroundColor: isServerOnline ? '#30d158' : '#ffd60a' },
              ]}
            />
            <Text
              style={[
                styles.statusPillText,
                { color: isServerOnline ? '#30d158' : '#ffd60a' },
              ]}
            >
              {isServerOnline ? 'Online' : 'Standby'}
            </Text>
          </View>
        </View>

        {/* Custom Addon Installer */}
        <Text style={styles.groupLabel}>INSTALL CUSTOM ADDON</Text>
        <View style={[styles.groupCard, { borderColor: cardBorder }]}>
          <View style={styles.installerHeader}>
            <View style={[styles.installerIconBox, { backgroundColor: theme.iconBg }]}>
              <Ionicons name="link-outline" size={18} color={theme.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.installerTitle}>Manifest URL</Text>
              <Text style={styles.installerDesc}>
                Paste an HTTPS or stremio:// manifest link
              </Text>
            </View>
          </View>

          <View style={[styles.inputRow, { borderColor: theme.indicator || cardBorder }]}>
            <TextInput
              style={styles.input}
              placeholder="https://.../manifest.json"
              placeholderTextColor="#6E6E73"
              value={manifestUrl}
              onChangeText={setManifestUrl}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <TouchableOpacity
              style={[styles.pasteButton, { backgroundColor: theme.iconBg }]}
              onPress={handlePaste}
              hitSlop={6}
              activeOpacity={0.75}
            >
              <Ionicons name="clipboard-outline" size={15} color={theme.primary} />
              <Text style={[styles.pasteButtonText, { color: theme.primary }]}>Paste</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={[
              styles.installButton,
              { backgroundColor: theme.primary },
              isInstalling && { opacity: 0.75 },
            ]}
            onPress={() => handleInstallCustom()}
            disabled={isInstalling}
            activeOpacity={0.85}
          >
            {isInstalling ? (
              <ActivityIndicator size="small" color="#ffffff" style={{ marginRight: 8 }} />
            ) : (
              <Ionicons name="download-outline" size={18} color="#ffffff" style={{ marginRight: 7 }} />
            )}
            <Text style={styles.installButtonText}>
              {isInstalling ? 'Validating Manifest…' : 'Install Addon'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Installed Addons */}
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.groupLabel}>INSTALLED ADDONS</Text>
          <View style={[styles.countBadge, { backgroundColor: theme.iconBg }]}>
            <Text style={[styles.countBadgeText, { color: theme.primaryLight || theme.primary }]}>
              {installedAddons.length}
            </Text>
          </View>
        </View>

        {installedAddons.length === 0 ? (
          <View style={[styles.emptyCard, { borderColor: cardBorder }]}>
            <View style={[styles.emptyIconBox, { backgroundColor: theme.iconBg }]}>
              <Ionicons name="cube-outline" size={28} color={theme.primary} />
            </View>
            <Text style={styles.emptyTitle}>No Addons Installed</Text>
            <Text style={styles.emptySubtitle}>
              Install Cinemeta or Torrentio below to unlock catalogs and torrent streams.
            </Text>
          </View>
        ) : (
          <View style={[styles.groupCard, styles.listGroupCard, { borderColor: cardBorder }]}>
            {installedAddons.map((addon, idx) => {
              const hasCatalogs = addonService.hasResource(addon, 'catalog');
              const hasStreams = addonService.hasResource(addon, 'stream');
              const hasMeta = addonService.hasResource(addon, 'meta');
              const hasSubtitles = addonService.hasResource(addon, 'subtitles');
              const isLast = idx === installedAddons.length - 1;

              return (
                <View
                  key={`${addon.manifest.id || addon.transportUrl}`}
                  style={[
                    styles.addonRow,
                    !isLast && styles.rowDivider,
                    !addon.enabled && { opacity: 0.55 },
                  ]}
                >
                  <View style={styles.addonRowTop}>
                    <View
                      style={[
                        styles.addonIconBox,
                        { backgroundColor: hasStreams ? 'rgba(255, 214, 10, 0.12)' : theme.iconBg },
                      ]}
                    >
                      <Ionicons
                        name={hasStreams ? 'flash' : hasCatalogs ? 'film' : 'extension-puzzle'}
                        size={19}
                        color={hasStreams ? '#ffd60a' : theme.primary}
                      />
                    </View>

                    <View style={styles.addonInfo}>
                      <View style={styles.addonTitleRow}>
                        <Text style={styles.addonTitle} numberOfLines={1}>
                          {addon.manifest.name}
                        </Text>
                        <View
                          style={[
                            styles.activeTag,
                            {
                              backgroundColor: addon.enabled
                                ? 'rgba(48, 209, 88, 0.14)'
                                : 'rgba(142, 142, 147, 0.14)',
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.activeTagText,
                              { color: addon.enabled ? '#30d158' : '#8E8E93' },
                            ]}
                          >
                            {addon.enabled ? 'Active' : 'Off'}
                          </Text>
                        </View>
                      </View>
                      <Text style={styles.addonMeta} numberOfLines={1}>
                        v{addon.manifest.version || '1.0.0'} • {addon.manifest.id || 'stremio-addon'}
                      </Text>
                    </View>

                    <View style={styles.addonActions}>
                      <Switch
                        value={addon.enabled}
                        onValueChange={(val) => handleToggle(addon, val)}
                        trackColor={{ false: '#2C2C34', true: theme.primary }}
                        thumbColor="#ffffff"
                        style={{ transform: [{ scaleX: 0.82 }, { scaleY: 0.82 }] }}
                      />
                      <TouchableOpacity
                        onPress={() => handleDelete(addon)}
                        style={styles.deleteButton}
                        hitSlop={8}
                        accessibilityLabel="Delete Addon"
                      >
                        <Ionicons name="trash-outline" size={16} color="#ff453a" />
                      </TouchableOpacity>
                    </View>
                  </View>

                  {addon.manifest.description ? (
                    <Text style={styles.addonDesc} numberOfLines={2}>
                      {addon.manifest.description}
                    </Text>
                  ) : null}

                  <View style={styles.badgesRow}>
                    {hasCatalogs && (
                      <View style={[styles.capChip, { borderColor: theme.cardBorder, backgroundColor: theme.iconBg }]}>
                        <Ionicons name="film-outline" size={11} color={theme.primaryLight || theme.primary} />
                        <Text style={[styles.capChipText, { color: theme.primaryLight || theme.primary }]}>Catalogs</Text>
                      </View>
                    )}
                    {hasStreams && (
                      <View style={[styles.capChip, { borderColor: 'rgba(255, 214, 10, 0.25)', backgroundColor: 'rgba(255, 214, 10, 0.1)' }]}>
                        <Ionicons name="flash-outline" size={11} color="#ffd60a" />
                        <Text style={[styles.capChipText, { color: '#ffd60a' }]}>Streams</Text>
                      </View>
                    )}
                    {hasMeta && (
                      <View style={[styles.capChip, { borderColor: 'rgba(191, 90, 242, 0.25)', backgroundColor: 'rgba(191, 90, 242, 0.1)' }]}>
                        <Ionicons name="information-circle-outline" size={11} color="#bf5af2" />
                        <Text style={[styles.capChipText, { color: '#bf5af2' }]}>Metadata</Text>
                      </View>
                    )}
                    {hasSubtitles && (
                      <View style={[styles.capChip, { borderColor: 'rgba(255, 55, 95, 0.25)', backgroundColor: 'rgba(255, 55, 95, 0.1)' }]}>
                        <Ionicons name="chatbubble-ellipses-outline" size={11} color="#ff375f" />
                        <Text style={[styles.capChipText, { color: '#ff375f' }]}>Subtitles</Text>
                      </View>
                    )}
                  </View>
                </View>
              );
            })}
          </View>
        )}

        {/* Featured Presets */}
        <Text style={[styles.groupLabel, { marginTop: 8 }]}>FEATURED PRESETS</Text>
        <View style={[styles.groupCard, styles.listGroupCard, { borderColor: cardBorder }]}>
          {POPULAR_ADDONS.map((preset, idx) => {
            const installed = isAddonInstalled(preset.manifestUrl, preset.id);
            const isLast = idx === POPULAR_ADDONS.length - 1;
            return (
              <View
                key={preset.id}
                style={[styles.presetRow, !isLast && styles.rowDivider]}
              >
                <View style={[styles.presetIconBox, { backgroundColor: theme.iconBg }]}>
                  <Ionicons name={preset.icon as any} size={19} color={theme.primary} />
                </View>

                <View style={styles.presetInfo}>
                  <View style={styles.presetTitleRow}>
                    <Text style={styles.presetTitle}>{preset.name}</Text>
                    <View style={[styles.presetBadge, { backgroundColor: theme.iconBg }]}>
                      <Text style={[styles.presetBadgeText, { color: theme.primaryLight || theme.primary }]}>
                        {preset.badge}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.presetDesc} numberOfLines={2}>
                    {preset.description}
                  </Text>
                </View>

                <TouchableOpacity
                  style={[
                    styles.presetBtn,
                    installed
                      ? { backgroundColor: 'rgba(48, 209, 88, 0.14)', borderColor: 'rgba(48, 209, 88, 0.35)' }
                      : { backgroundColor: theme.primary, borderColor: theme.primary },
                  ]}
                  onPress={() => {
                    if (!installed) {
                      handleInstallCustom(preset.manifestUrl);
                    }
                  }}
                  disabled={installed}
                  activeOpacity={0.8}
                >
                  <Ionicons
                    name={installed ? 'checkmark' : 'add'}
                    size={15}
                    color={installed ? '#30d158' : '#ffffff'}
                  />
                  <Text
                    style={[
                      styles.presetBtnText,
                      { color: installed ? '#30d158' : '#ffffff' },
                    ]}
                  >
                    {installed ? 'Added' : 'Install'}
                  </Text>
                </TouchableOpacity>
              </View>
            );
          })}
        </View>

        <BottomSpacing space={60} />
      </ScrollView>
    </SafeAreaView>
  );
}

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
  backButton: {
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
  topBarSpacer: {
    width: 42,
    height: 42,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 4,
    maxWidth: 780,
    width: '100%',
    alignSelf: 'center',
  },
  statusCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#13131A',
    borderWidth: 1,
    borderRadius: 18,
    padding: 14,
    marginBottom: 20,
  },
  statusLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 10,
  },
  statusIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  statusTextWrap: {
    flex: 1,
  },
  statusTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  statusSubtitle: {
    fontSize: 12,
    color: '#8E8E93',
    marginTop: 2,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    gap: 5,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  statusPillText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  groupLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#8E8E93',
    letterSpacing: 0.8,
    marginBottom: 8,
    marginLeft: 4,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  countBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    marginBottom: 8,
  },
  countBadgeText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  groupCard: {
    backgroundColor: '#13131A',
    borderWidth: 1,
    borderRadius: 22,
    padding: 16,
    marginBottom: 20,
  },
  listGroupCard: {
    padding: 0,
    overflow: 'hidden',
  },
  rowDivider: {
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.06)',
  },
  installerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
  },
  installerIconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  installerTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  installerDesc: {
    fontSize: 12,
    color: '#8E8E93',
    marginTop: 2,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    paddingLeft: 12,
    paddingRight: 6,
    marginBottom: 12,
  },
  input: {
    flex: 1,
    height: 44,
    color: '#FFFFFF',
    fontSize: 13.5,
  },
  pasteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 10,
    gap: 4,
  },
  pasteButtonText: {
    fontSize: 12,
    fontWeight: '700',
  },
  installButton: {
    flexDirection: 'row',
    height: 44,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  installButtonText: {
    fontSize: 14.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  emptyCard: {
    backgroundColor: '#13131A',
    borderWidth: 1,
    borderRadius: 22,
    padding: 28,
    alignItems: 'center',
    marginBottom: 20,
  },
  emptyIconBox: {
    width: 56,
    height: 56,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  emptySubtitle: {
    fontSize: 12.5,
    color: '#8E8E93',
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 18,
    maxWidth: 280,
  },
  addonRow: {
    padding: 16,
  },
  addonRowTop: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  addonIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  addonInfo: {
    flex: 1,
    marginRight: 8,
  },
  addonTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  addonTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#FFFFFF',
    flexShrink: 1,
  },
  activeTag: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
  },
  activeTagText: {
    fontSize: 10,
    fontWeight: '700',
  },
  addonMeta: {
    fontSize: 11.5,
    color: '#8E8E93',
    marginTop: 2,
  },
  addonActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  deleteButton: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 69, 58, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  addonDesc: {
    fontSize: 12.5,
    color: 'rgba(255, 255, 255, 0.62)',
    lineHeight: 17,
    marginTop: 10,
  },
  badgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 10,
  },
  capChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1,
    gap: 4,
  },
  capChipText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  presetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
  },
  presetIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  presetInfo: {
    flex: 1,
    marginRight: 10,
  },
  presetTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  presetTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  presetBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 7,
  },
  presetBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  presetDesc: {
    fontSize: 12,
    color: '#8E8E93',
    lineHeight: 16,
    marginTop: 3,
  },
  presetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    height: 34,
    borderRadius: 11,
    borderWidth: 1,
    gap: 4,
  },
  presetBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
});
