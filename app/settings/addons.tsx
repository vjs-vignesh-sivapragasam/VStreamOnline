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
  Alert,
  Platform,
  Modal,
  TouchableWithoutFeedback,
} from 'react-native';
import { Ionicons, MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { isHapticsSupported, showAlert, confirmAction } from '@/utils/platform';
import * as Haptics from 'expo-haptics';
import * as Clipboard from 'expo-clipboard';
import BottomSpacing from '@/components/BottomSpacing';
import { useTheme } from '@/contexts/ThemeContext';
import { router } from 'expo-router';
import BlurGradientBackground from '@/components/BlurGradientBackground';
import { LinearGradient } from 'expo-linear-gradient';
import {
  addonService,
  InstalledAddon,
  POPULAR_ADDONS,
} from '@/services/AddonService';
import { pingEmbeddedServer } from '@/utils/StremioServerManager';
import { useTamilMVEnabled, setTamilMVEnabled } from '@/hooks/useTamilMv';

interface SpecialtyBadge {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
}

function getAddonSpecialtyBadges(addon: InstalledAddon): SpecialtyBadge[] {
  const id = (addon.manifest.id || '').toLowerCase();
  const name = (addon.manifest.name || '').toLowerCase();
  const url = (addon.transportUrl || '').toLowerCase();
  const desc = (addon.manifest.description || '').toLowerCase();
  const combined = `${id} ${name} ${url} ${desc}`;
  const badges: SpecialtyBadge[] = [];

  if (combined.includes('mediafusion')) {
    badges.push({ label: 'Tamil & Indian Movies', icon: 'sparkles-outline', color: '#FFB800' });
    badges.push({ label: 'Hollywood & Global', icon: 'globe-outline', color: '#38BDF8' });
    badges.push({ label: 'Video Streams', icon: 'flash-outline', color: '#30d158' });
    return badges;
  }
  if (combined.includes('torrentio')) {
    badges.push({ label: 'Hollywood & Global', icon: 'globe-outline', color: '#38BDF8' });
    badges.push({ label: '4K & HD Streams', icon: 'flash-outline', color: '#FFB800' });
    return badges;
  }
  if (combined.includes('comet')) {
    badges.push({ label: 'Hollywood & Global', icon: 'globe-outline', color: '#38BDF8' });
    badges.push({ label: 'Fast Scraper', icon: 'rocket-outline', color: '#30d158' });
    return badges;
  }
  if (combined.includes('piratebay') || combined.includes('tpb')) {
    badges.push({ label: 'Hollywood & Popular', icon: 'compass-outline', color: '#38BDF8' });
    badges.push({ label: 'Backup Streams', icon: 'flash-outline', color: '#FF9F0A' });
    return badges;
  }
  if (combined.includes('cinemeta')) {
    badges.push({ label: 'Movie & Series Info', icon: 'film-outline', color: '#A78BFA' });
    badges.push({ label: 'Posters, Cast & Ratings', icon: 'star-outline', color: '#64d2ff' });
    return badges;
  }
  if (combined.includes('opensubtitles') || (addonService.hasResource(addon, 'subtitles') && !addonService.hasResource(addon, 'stream'))) {
    badges.push({ label: 'Subtitles (Tamil, English & More)', icon: 'chatbubble-ellipses-outline', color: '#ff375f' });
    return badges;
  }

  if (combined.includes('tamil') || combined.includes('indian') || combined.includes('hindi')) {
    badges.push({ label: 'Tamil & Regional', icon: 'sparkles-outline', color: '#FFB800' });
  }
  if (addonService.hasResource(addon, 'stream')) {
    badges.push({ label: 'Video Streams', icon: 'flash-outline', color: '#30d158' });
  }
  if (addonService.hasResource(addon, 'catalog') || addonService.hasResource(addon, 'meta')) {
    badges.push({ label: 'Movie Lists & Info', icon: 'film-outline', color: '#64d2ff' });
  }
  if (addonService.hasResource(addon, 'subtitles')) {
    badges.push({ label: 'Subtitles', icon: 'chatbubble-ellipses-outline', color: '#ff375f' });
  }
  return badges;
}

export default function AddonSettingsScreen() {
  const { theme } = useTheme();
  const tamilmvEnabled = useTamilMVEnabled();
  const [manifestUrl, setManifestUrl] = useState('');
  const [isInstalling, setIsInstalling] = useState(false);
  const [installedAddons, setInstalledAddons] = useState<InstalledAddon[]>([]);
  const [isServerOnline, setIsServerOnline] = useState<boolean | null>(null);
  const [viewingManifestAddon, setViewingManifestAddon] = useState<InstalledAddon | null>(null);
  const [copiedKey, setCopiedKey] = useState<'url' | 'json' | null>(null);

  const handleCopyText = useCallback(async (text: string, key: 'url' | 'json') => {
    await Clipboard.setStringAsync(text);
    if (await isHapticsSupported()) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
  }, []);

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

  const isAddonInstalled = (manifestUrl: string, presetId?: string) => {
    const clean = addonService.cleanManifestUrl(manifestUrl);
    return installedAddons.some(
      (a) => a.transportUrl === clean || (presetId && a.manifest.id === presetId)
    );
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: '#07070B' }]}>
      <BlurGradientBackground />
      <LinearGradient
        colors={[`${theme.primary || '#FFB800'}26`, `${theme.primary || '#FFB800'}08`, 'transparent']}
        style={styles.ambientGlow}
        pointerEvents="none"
      />

      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          style={[styles.backButton, { backgroundColor: theme.iconBg }]}
          onPress={() => router.back()}
          hitSlop={8}
        >
          <Ionicons name="chevron-back" size={24} color="#ffffff" />
        </TouchableOpacity>
        <View style={styles.headerTitles}>
          <Text style={styles.headerTitle}>Addons</Text>
          <Text style={styles.headerSubtitle}>
            Catalogs, torrent streams & community extensions
          </Text>
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >

        {/* Custom Addon Installer */}
        <View style={[styles.card, { backgroundColor: 'rgba(255, 255, 255, 0.04)', borderColor: theme.cardBorder }]}>
          <View style={styles.cardHeader}>
            <Ionicons name="link-outline" size={20} color={theme.primary} />
            <Text style={styles.cardTitle}>Install Custom Addon</Text>
          </View>
          <Text style={styles.cardDescription}>
            Enter or paste any HTTPS or stremio:// manifest URL to install a community addon.
          </Text>

          <View style={[styles.inputRow, { borderColor: theme.indicator || theme.cardBorder }]}>
            <TextInput
              style={styles.input}
              placeholder="https://.../manifest.json"
              placeholderTextColor="#6E6E73"
              value={manifestUrl}
              onChangeText={setManifestUrl}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <TouchableOpacity style={styles.pasteButton} onPress={handlePaste} hitSlop={6}>
              <Ionicons name="clipboard-outline" size={18} color={theme.primary} />
              <Text style={[styles.pasteButtonText, { color: theme.primary }]}>Paste</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={[styles.installButtonWrap, isInstalling && { opacity: 0.8 }]}
            onPress={() => handleInstallCustom()}
            disabled={isInstalling}
            activeOpacity={0.85}
          >
            <LinearGradient
              colors={[theme.primary || '#FFB800', '#FF8A00']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.installButton}
            >
              {isInstalling ? (
                <ActivityIndicator size="small" color="#09090B" style={{ marginRight: 8 }} />
              ) : (
                <Ionicons name="rocket-outline" size={18} color="#09090B" style={{ marginRight: 6 }} />
              )}
              <Text style={styles.installButtonText}>
                {isInstalling ? 'Validating Addon...' : 'Install Addon'}
              </Text>
            </LinearGradient>
          </TouchableOpacity>
        </View>

        {/* Built-in Source */}
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>Built-in Source</Text>
          <Text style={styles.sectionSubtitle}>Toggle primary Tamil Rockers feed</Text>
        </View>
        <View style={[styles.addonItemCard, !tamilmvEnabled && { opacity: 0.6 }]}>
          <View style={styles.addonItemHeader}>
            <View style={styles.addonItemLeft}>
              <View style={[styles.addonIconBadge, { backgroundColor: 'rgba(255, 184, 0, 0.14)' }]}>
                <Ionicons name="film" size={22} color="#FFB800" />
              </View>
              <View style={styles.addonItemTitleWrap}>
                <View style={styles.addonNameRow}>
                  <Text style={styles.addonItemTitle} numberOfLines={1}>Tamil Rockers</Text>
                  <View style={[styles.statusChip, { backgroundColor: tamilmvEnabled ? 'rgba(48, 209, 88, 0.15)' : 'rgba(142, 142, 147, 0.15)' }]}>
                    <View style={[styles.statusDotSmall, { backgroundColor: tamilmvEnabled ? '#30d158' : '#8E8E93' }]} />
                    <Text style={[styles.statusChipText, { color: tamilmvEnabled ? '#30d158' : '#8E8E93' }]}>
                      {tamilmvEnabled ? 'Active' : 'Disabled'}
                    </Text>
                  </View>
                </View>
                <Text style={styles.addonItemVersion}>
                  Built-in • Tamil, English & Regional Torrents
                </Text>
              </View>
            </View>
            <View style={styles.addonItemActions}>
              <Switch
                value={tamilmvEnabled}
                onValueChange={async (val) => {
                  if (await isHapticsSupported()) {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  }
                  setTamilMVEnabled(val);
                }}
                trackColor={{ false: '#39393d', true: theme.primary }}
                thumbColor="#ffffff"
                style={{ transform: [{ scaleX: 0.8 }, { scaleY: 0.8 }] }}
              />
            </View>
          </View>
        </View>

        {/* Installed Addons List */}
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>
            Installed Addons ({installedAddons.length})
          </Text>
          <Text style={styles.sectionSubtitle}>Manage active catalogs & streams</Text>
        </View>

        {installedAddons.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: 'rgba(255, 255, 255, 0.04)', borderColor: theme.cardBorder }]}>
            <Ionicons name="cube-outline" size={40} color="#6E6E73" />
            <Text style={styles.emptyTitle}>No Addons Installed</Text>
            <Text style={styles.emptySubtitle}>
              Install Cinemeta or Torrentio above to browse movie catalogs and streams.
            </Text>
          </View>
        ) : (
          installedAddons.map((addon) => {
            const hasCatalogs = addonService.hasResource(addon, 'catalog');
            const hasStreams = addonService.hasResource(addon, 'stream');
            const hasMeta = addonService.hasResource(addon, 'meta');
            const hasSubtitles = addonService.hasResource(addon, 'subtitles');

            return (
              <View
                key={`${addon.manifest.id || addon.transportUrl}`}
                style={[
                  styles.addonItemCard,
                  !addon.enabled && { opacity: 0.6 },
                ]}
              >
                <View style={styles.addonItemHeader}>
                  <View style={styles.addonItemLeft}>
                    <View style={[styles.addonIconBadge, { backgroundColor: hasStreams ? 'rgba(255, 214, 10, 0.12)' : 'rgba(83, 90, 255, 0.15)' }]}>
                      <Ionicons
                        name={hasStreams ? 'flash' : hasCatalogs ? 'film' : 'extension-puzzle'}
                        size={22}
                        color={hasStreams ? '#ffd60a' : theme.primary}
                      />
                    </View>
                    <View style={styles.addonItemTitleWrap}>
                      <View style={styles.addonNameRow}>
                        <Text style={styles.addonItemTitle} numberOfLines={1}>{addon.manifest.name}</Text>
                        <View style={[styles.statusChip, { backgroundColor: addon.enabled ? 'rgba(48, 209, 88, 0.15)' : 'rgba(142, 142, 147, 0.15)' }]}>
                          <View style={[styles.statusDotSmall, { backgroundColor: addon.enabled ? '#30d158' : '#8E8E93' }]} />
                          <Text style={[styles.statusChipText, { color: addon.enabled ? '#30d158' : '#8E8E93' }]}>
                            {addon.enabled ? 'Active' : 'Disabled'}
                          </Text>
                        </View>
                      </View>
                      <Text style={styles.addonItemVersion}>
                        v{addon.manifest.version || '1.0.0'} • {addon.manifest.id || 'stremio-addon'}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.addonItemActions}>
                    <TouchableOpacity
                      onPress={() => {
                        setCopiedKey(null);
                        setViewingManifestAddon(addon);
                      }}
                      style={styles.jsonViewButton}
                      hitSlop={8}
                      accessibilityLabel="View Manifest JSON"
                    >
                      <Ionicons name="code-slash-outline" size={16} color={theme.primary} />
                    </TouchableOpacity>
                    <Switch
                      value={addon.enabled}
                      onValueChange={(val) => handleToggle(addon, val)}
                      trackColor={{ false: '#39393d', true: theme.primary }}
                      thumbColor="#ffffff"
                      style={{ transform: [{ scaleX: 0.8 }, { scaleY: 0.8 }] }}
                    />
                    <TouchableOpacity
                      onPress={() => handleDelete(addon)}
                      style={styles.deleteButton}
                      hitSlop={8}
                      accessibilityLabel="Delete Addon"
                    >
                      <Ionicons name="trash-outline" size={17} color="#ff453a" />
                    </TouchableOpacity>
                  </View>
                </View>

                {addon.manifest.description ? (
                  <Text style={styles.addonItemDesc} numberOfLines={2}>
                    {addon.manifest.description}
                  </Text>
                ) : null}

                {/* Specialty Badges */}
                <View style={styles.addonBadgesRow}>
                  {getAddonSpecialtyBadges(addon).map((b) => (
                    <View
                      key={b.label}
                      style={[
                        styles.capabilityBadge,
                        { borderColor: `${b.color}4D`, backgroundColor: `${b.color}1A` },
                      ]}
                    >
                      <Ionicons name={b.icon} size={11} color={b.color} style={{ marginRight: 4 }} />
                      <Text style={[styles.capabilityText, { color: b.color }]}>{b.label}</Text>
                    </View>
                  ))}
                </View>
              </View>
            );
          })
        )}

        <BottomSpacing space={60} />
      </ScrollView>

      <Modal
        visible={Boolean(viewingManifestAddon)}
        transparent
        animationType="fade"
        onRequestClose={() => setViewingManifestAddon(null)}
      >
        <TouchableWithoutFeedback onPress={() => setViewingManifestAddon(null)}>
          <View style={styles.jsonModalBackdrop}>
            <TouchableWithoutFeedback>
              <View style={styles.jsonModalSheet}>
                <View style={styles.jsonModalHeader}>
                  <View style={{ flex: 1, marginRight: 10 }}>
                    <Text style={styles.jsonModalTitle} numberOfLines={1}>
                      {viewingManifestAddon?.manifest.name || 'Addon'}
                    </Text>
                    <Text style={styles.jsonModalSub}>manifest.json</Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => setViewingManifestAddon(null)}
                    style={styles.jsonModalCloseBtn}
                  >
                    <Ionicons name="close" size={20} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>

                {viewingManifestAddon ? (
                  <>
                    <View style={styles.jsonUrlBox}>
                      <Text style={styles.jsonUrlText} numberOfLines={2}>
                        {viewingManifestAddon.transportUrl}
                      </Text>
                      <TouchableOpacity
                        onPress={() => handleCopyText(viewingManifestAddon.transportUrl, 'url')}
                        style={styles.jsonCopyUrlBtn}
                      >
                        <Ionicons
                          name={copiedKey === 'url' ? 'checkmark' : 'copy-outline'}
                          size={15}
                          color={copiedKey === 'url' ? '#30d158' : theme.primary}
                        />
                        <Text style={[styles.jsonCopyUrlText, { color: copiedKey === 'url' ? '#30d158' : theme.primary }]}>
                          {copiedKey === 'url' ? 'Copied' : 'URL'}
                        </Text>
                      </TouchableOpacity>
                    </View>

                    <ScrollView style={styles.jsonCodeScroll} showsVerticalScrollIndicator={true}>
                      <Text selectable style={styles.jsonCodeText}>
                        {JSON.stringify(viewingManifestAddon.manifest, null, 2)}
                      </Text>
                    </ScrollView>

                    <TouchableOpacity
                      style={styles.installButtonWrap}
                      activeOpacity={0.85}
                      onPress={() => handleCopyText(JSON.stringify(viewingManifestAddon.manifest, null, 2), 'json')}
                    >
                      <LinearGradient
                        colors={copiedKey === 'json' ? ['#30d158', '#22c55e'] : [theme.primary || '#FFB800', '#FF8A00']}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 0 }}
                        style={styles.installButton}
                      >
                        <Ionicons
                          name={copiedKey === 'json' ? 'checkmark-circle' : 'copy-outline'}
                          size={18}
                          color="#09090B"
                          style={{ marginRight: 6 }}
                        />
                        <Text style={styles.installButtonText}>
                          {copiedKey === 'json' ? 'Copied JSON!' : 'Copy Manifest JSON'}
                        </Text>
                      </LinearGradient>
                    </TouchableOpacity>
                  </>
                ) : null}
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  headerTitles: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#ffffff',
    letterSpacing: 0.3,
  },
  headerSubtitle: {
    fontSize: 12,
    color: '#8E8E93',
    marginTop: 2,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
  },
  statusBanner: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    marginBottom: 16,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 8,
  },
  statusTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#ffffff',
  },
  statusDescription: {
    fontSize: 12,
    color: '#8E8E93',
    lineHeight: 17,
  },
  card: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    marginBottom: 20,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#ffffff',
    marginLeft: 8,
  },
  cardDescription: {
    fontSize: 13,
    color: '#8E8E93',
    marginBottom: 14,
    lineHeight: 18,
  },
  ambientGlow: {
    position: 'absolute',
    top: -60,
    right: -70,
    width: 260,
    height: 260,
    borderRadius: 130,
  },
  installButtonWrap: {
    borderRadius: 14,
    overflow: 'hidden',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    paddingHorizontal: 12,
    marginBottom: 12,
  },
  input: {
    flex: 1,
    height: 44,
    color: '#ffffff',
    fontSize: 14,
  },
  pasteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  pasteButtonText: {
    fontSize: 12,
    fontWeight: '600',
    marginLeft: 4,
  },
  installButton: {
    flexDirection: 'row',
    height: 46,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  installButtonText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#09090B',
  },
  sectionHeaderRow: {
    marginBottom: 12,
    marginTop: 4,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#ffffff',
    letterSpacing: 0.2,
  },
  sectionSubtitle: {
    fontSize: 12,
    color: '#8E8E93',
    marginTop: 2,
  },
  suggestedDropdownHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 18,
    borderWidth: 1,
    marginBottom: 14,
  },
  suggestedDropdownLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  popularGrid: {
    marginBottom: 20,
  },
  presetCard: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
  },
  presetTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  presetIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    justifyContent: 'center',
    alignItems: 'center',
  },
  presetBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
  },
  presetBadgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  presetTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: '#ffffff',
    marginBottom: 4,
  },
  presetDesc: {
    fontSize: 12,
    color: '#8E8E93',
    lineHeight: 16,
    marginBottom: 12,
  },
  presetActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
  },
  presetActionBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  emptyCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 30,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#ffffff',
    marginTop: 12,
  },
  emptySubtitle: {
    fontSize: 13,
    color: '#8E8E93',
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 18,
  },
  addonItemCard: {
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    backgroundColor: 'rgba(28, 28, 30, 0.75)',
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
  },
  addonItemHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  addonItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 10,
  },
  addonIconBadge: {
    width: 44,
    height: 44,
    borderRadius: 13,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  addonItemTitleWrap: {
    flex: 1,
  },
  addonNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  addonItemTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#ffffff',
    letterSpacing: -0.2,
  },
  statusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
    gap: 4,
  },
  statusDotSmall: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusChipText: {
    fontSize: 10,
    fontWeight: '700',
  },
  addonItemVersion: {
    fontSize: 11,
    color: '#8E8E93',
    marginTop: 3,
  },
  addonItemActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  jsonViewButton: {
    padding: 6,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    marginRight: 4,
  },
  jsonModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  jsonModalSheet: {
    width: '100%',
    maxWidth: 460,
    maxHeight: '84%',
    backgroundColor: '#121216',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    padding: 16,
  },
  jsonModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  jsonModalTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800',
  },
  jsonModalSub: {
    color: '#9CA3AF',
    fontSize: 12,
    marginTop: 2,
  },
  jsonModalCloseBtn: {
    padding: 6,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  jsonUrlBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 10,
  },
  jsonUrlText: {
    flex: 1,
    color: '#D1D5DB',
    fontSize: 11.5,
  },
  jsonCopyUrlBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  jsonCopyUrlText: {
    fontSize: 11,
    fontWeight: '700',
  },
  jsonCodeScroll: {
    maxHeight: 340,
    backgroundColor: '#07070B',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    padding: 12,
    marginBottom: 14,
  },
  jsonCodeText: {
    color: '#E5E7EB',
    fontSize: 11.5,
    lineHeight: 17,
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }),
  },
  deleteButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 69, 58, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  addonItemDesc: {
    fontSize: 12.5,
    color: 'rgba(255, 255, 255, 0.65)',
    lineHeight: 18,
    marginTop: 10,
  },
  addonBadgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 12,
    gap: 6,
  },
  capabilityBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  capabilityText: {
    fontSize: 11,
    fontWeight: '600',
  },
});
