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
  Platform,
  Modal,
  TouchableWithoutFeedback,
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
import { LinearGradient } from 'expo-linear-gradient';
import { addonService, InstalledAddon, POPULAR_ADDONS } from '@/services/AddonService';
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

  const hasCatalogs = addonService.hasResource(addon, 'catalog');
  const hasStreams = addonService.hasResource(addon, 'stream');
  const hasMeta = addonService.hasResource(addon, 'meta');
  const hasSubtitles = addonService.hasResource(addon, 'subtitles');
  const types = (addon.manifest.types || []).map((t) => t.toLowerCase());

  const badges: SpecialtyBadge[] = [];

  if (combined.includes('tamil') || combined.includes('telugu') || combined.includes('hindi') || combined.includes('indian') || combined.includes('mediafusion')) {
    badges.push({ label: 'Indian & Regional', icon: 'sparkles', color: '#FF9F0A' });
  }
  if (combined.includes('cinemeta')) {
    badges.push({ label: 'Official Metadata', icon: 'checkmark-circle', color: '#0A84FF' });
  }
  if (combined.includes('cyberflix')) {
    badges.push({ label: 'OTT Catalogs', icon: 'tv-outline', color: '#BF5AF2' });
  }
  if (hasStreams) {
    badges.push({ label: 'Torrent Streams', icon: 'flash', color: '#FFD60A' });
  }
  if (hasCatalogs && !combined.includes('cyberflix')) {
    badges.push({ label: 'Movie Catalogs', icon: 'film-outline', color: '#64D2FF' });
  }
  if (hasSubtitles) {
    badges.push({ label: 'Subtitles', icon: 'chatbubble-ellipses-outline', color: '#30D158' });
  }
  if (hasMeta && !combined.includes('cinemeta')) {
    badges.push({ label: 'Meta', icon: 'information-circle-outline', color: '#8E8E93' });
  }
  if (types.includes('series') || types.includes('tv')) {
    badges.push({ label: 'TV Series', icon: 'albums-outline', color: '#AC8E68' });
  }
  if (types.includes('anime')) {
    badges.push({ label: 'Anime', icon: 'planet-outline', color: '#FF375F' });
  }

  return badges;
}

export default function AddonSettingsScreen() {
  const { theme } = useTheme();
  const tamilmvEnabled = useTamilMVEnabled();
  const [manifestUrl, setManifestUrl] = useState('');
  const [isInstalling, setIsInstalling] = useState(false);
  const [installedAddons, setInstalledAddons] = useState<InstalledAddon[]>([]);
  const [, setIsServerOnline] = useState<boolean | null>(null);
  const [viewingManifestAddon, setViewingManifestAddon] = useState<InstalledAddon | null>(null);
  const [copiedKey, setCopiedKey] = useState<'url' | 'json' | null>(null);
  const [installingPresetUrl, setInstallingPresetUrl] = useState<string | null>(null);
  const [copiedItemKey, setCopiedItemKey] = useState<string | null>(null);
  const [copyingPresetId, setCopyingPresetId] = useState<string | null>(null);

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
      showAlert('Error', 'Please enter or paste a valid Stremio addon manifest URL or JSON.');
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
        err.message || 'Could not fetch or validate the addon manifest. Please check the URL or JSON and try again.'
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

  const activeCount = installedAddons.filter((a) => a.enabled).length;

  const isPresetInstalled = (presetUrl: string, presetId: string) => {
    const clean = addonService.cleanManifestUrl(presetUrl).toLowerCase();
    return installedAddons.some(
      (a) =>
        addonService.cleanManifestUrl(a.transportUrl).toLowerCase() === clean ||
        (a.manifest?.id || '').toLowerCase() === presetId.toLowerCase()
    );
  };

  const handleInstallPreset = async (presetUrl: string) => {
    setInstallingPresetUrl(presetUrl);
    try {
      await handleInstallCustom(presetUrl);
    } finally {
      setInstallingPresetUrl(null);
    }
  };

  const markCopiedItem = useCallback(async (key: string) => {
    if (await isHapticsSupported()) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }
    setCopiedItemKey(key);
    setTimeout(() => setCopiedItemKey((prev) => (prev === key ? null : prev)), 2000);
  }, []);

  const handleCopyInstalledAddon = useCallback(
    async (addon: InstalledAddon) => {
      const addonName = addon.manifest.name || addon.manifest.id || 'Unnamed Addon';
      const payload = `${addonName}\n${JSON.stringify(addon.manifest, null, 2)}`;
      await Clipboard.setStringAsync(payload);
      await markCopiedItem(`installed:${addon.transportUrl}`);
    },
    [markCopiedItem]
  );

  const handleCopyPresetAddon = useCallback(
    async (preset: (typeof POPULAR_ADDONS)[number]) => {
      const clean = addonService.cleanManifestUrl(preset.manifestUrl).toLowerCase();
      const existing = installedAddons.find(
        (a) =>
          addonService.cleanManifestUrl(a.transportUrl).toLowerCase() === clean ||
          (a.manifest?.id || '').toLowerCase() === preset.id.toLowerCase()
      );
      if (existing) {
        const payload = `${existing.manifest.name || preset.name}\n${JSON.stringify(existing.manifest, null, 2)}`;
        await Clipboard.setStringAsync(payload);
        await markCopiedItem(`preset:${preset.id}`);
        return;
      }

      setCopyingPresetId(preset.id);
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        let manifestObj: any = null;
        try {
          const res = await fetch(preset.manifestUrl, {
            signal: controller.signal,
            headers: { Accept: 'application/json' },
          });
          if (res.ok) {
            manifestObj = await res.json();
          }
        } catch {
          // fallback to preset metadata below
        } finally {
          clearTimeout(timer);
        }

        const jsonBody = manifestObj || {
          id: preset.id,
          name: preset.name,
          manifestUrl: preset.manifestUrl,
          description: preset.description,
          badge: preset.badge,
        };
        const payload = `${manifestObj?.name || preset.name}\n${JSON.stringify(jsonBody, null, 2)}`;
        await Clipboard.setStringAsync(payload);
        await markCopiedItem(`preset:${preset.id}`);
      } finally {
        setCopyingPresetId((prev) => (prev === preset.id ? null : prev));
      }
    },
    [installedAddons, markCopiedItem]
  );

  return (
    <SafeAreaView style={styles.container}>
      <BlurGradientBackground />
      <LinearGradient
        colors={[`${theme.primary || '#FFB800'}24`, `${theme.primary || '#FFB800'}08`, 'transparent']}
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
          <Ionicons name="chevron-back" size={22} color="#ffffff" />
        </TouchableOpacity>
        <View style={styles.headerTitles}>
          <Text style={styles.headerTitle}>Addons</Text>
          <Text style={styles.headerSubtitle}>
            Catalogs, torrent streams & community extensions
          </Text>
        </View>
        <View style={[styles.headerCountPill, { borderColor: `${theme.primary}44`, backgroundColor: `${theme.primary}18` }]}>
          <View style={[styles.statusDotSmall, { backgroundColor: theme.primary }]} />
          <Text style={[styles.headerCountText, { color: theme.primary }]}>
            {activeCount} Active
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
        <View style={[styles.installerCard, { borderColor: theme.cardBorder || 'rgba(255,255,255,0.12)' }]}>
          <View style={styles.cardHeader}>
            <View style={[styles.installerIconWrap, { backgroundColor: `${theme.primary}1A` }]}>
              <Ionicons name="link-outline" size={18} color={theme.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>Install Custom Addon</Text>
              <Text style={styles.cardSubtitle}>Manifest URL or raw JSON</Text>
            </View>
          </View>
          <Text style={styles.cardDescription}>
            Paste any HTTPS / stremio:// manifest URL or raw manifest JSON to add a community extension.
          </Text>

          <View style={[styles.inputRow, { borderColor: theme.indicator || theme.cardBorder || 'rgba(255,255,255,0.12)' }]}>
            <TextInput
              style={styles.input}
              placeholder="https://.../manifest.json or { ... }"
              placeholderTextColor="#6E6E73"
              value={manifestUrl}
              onChangeText={setManifestUrl}
              autoCapitalize="none"
              autoCorrect={false}
              multiline
              textAlignVertical="center"
            />
            {manifestUrl.length > 0 ? (
              <TouchableOpacity
                style={styles.clearInputBtn}
                onPress={() => setManifestUrl('')}
                hitSlop={6}
              >
                <Ionicons name="close-circle" size={18} color="#8E8E93" />
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity style={[styles.pasteButton, { backgroundColor: `${theme.primary}18` }]} onPress={handlePaste} hitSlop={6}>
              <Ionicons name="clipboard-outline" size={15} color={theme.primary} />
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
          <Text style={styles.sectionSubtitle}>Primary regional torrent feed</Text>
        </View>

        <View style={[styles.addonCard, !tamilmvEnabled && styles.addonCardDisabled]}>
          <View style={styles.addonCardTopRow}>
            <View style={[styles.addonIconBadge, { backgroundColor: 'rgba(255, 184, 0, 0.14)' }]}>
              <Ionicons name="film" size={22} color="#FFB800" />
            </View>
            <View style={styles.addonTitleCol}>
              <Text style={styles.addonFullTitle}>Tamil Rockers</Text>
              <Text style={styles.addonMetaText}>Built-in • Tamil, English & Regional Torrents</Text>
            </View>
            <View
              style={[
                styles.statusChip,
                { backgroundColor: tamilmvEnabled ? 'rgba(48, 209, 88, 0.15)' : 'rgba(142, 142, 147, 0.15)' },
              ]}
            >
              <View style={[styles.statusDotSmall, { backgroundColor: tamilmvEnabled ? '#30d158' : '#8E8E93' }]} />
              <Text style={[styles.statusChipText, { color: tamilmvEnabled ? '#30d158' : '#8E8E93' }]}>
                {tamilmvEnabled ? 'Active' : 'Disabled'}
              </Text>
            </View>
          </View>

          <View style={styles.addonCardFooter}>
            <View style={styles.footerBadgesWrap}>
              <View style={[styles.capabilityBadge, { borderColor: 'rgba(255, 159, 10, 0.35)', backgroundColor: 'rgba(255, 159, 10, 0.12)' }]}>
                <Ionicons name="sparkles" size={11} color="#FF9F0A" style={{ marginRight: 4 }} />
                <Text style={[styles.capabilityText, { color: '#FF9F0A' }]}>Indian & Regional</Text>
              </View>
            </View>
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
              style={{ transform: [{ scaleX: 0.85 }, { scaleY: 0.85 }] }}
            />
          </View>
        </View>

        {/* Recommended Addons (Quick Install) */}
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>Recommended Addons</Text>
          <Text style={styles.sectionSubtitle}>One-tap install for Hollywood & regional catalogs</Text>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.presetsScrollContent}
        >
          {POPULAR_ADDONS.map((preset) => {
            const installed = isPresetInstalled(preset.manifestUrl, preset.id);
            const busy = installingPresetUrl === preset.manifestUrl;
            return (
              <View key={preset.id} style={styles.presetCard}>
                <View style={styles.presetTopRow}>
                  <View style={[styles.presetIconWrap, { backgroundColor: `${theme.primary}1A` }]}>
                    <Ionicons name={preset.icon as any} size={18} color={theme.primary} />
                  </View>
                  <View style={styles.presetBadge}>
                    <Text style={[styles.presetBadgeText, { color: theme.primary }]}>{preset.badge}</Text>
                  </View>
                </View>
                <Text style={styles.presetTitle}>{preset.name}</Text>
                <Text style={styles.presetDesc} numberOfLines={2}>
                  {preset.description}
                </Text>
                <View style={styles.presetActionsRow}>
                  <TouchableOpacity
                    style={[
                      styles.presetActionBtn,
                      { flex: 1 },
                      installed
                        ? { backgroundColor: 'rgba(48, 209, 88, 0.14)', borderColor: 'rgba(48, 209, 88, 0.35)' }
                        : { backgroundColor: `${theme.primary}1F`, borderColor: `${theme.primary}55` },
                    ]}
                    onPress={() => !installed && handleInstallPreset(preset.manifestUrl)}
                    disabled={installed || busy}
                    activeOpacity={0.8}
                  >
                    {busy ? (
                      <ActivityIndicator size="small" color={theme.primary} />
                    ) : (
                      <>
                        <Ionicons
                          name={installed ? 'checkmark-circle' : 'add-circle-outline'}
                          size={15}
                          color={installed ? '#30D158' : theme.primary}
                          style={{ marginRight: 5 }}
                        />
                        <Text style={[styles.presetActionBtnText, { color: installed ? '#30D158' : theme.primary }]}>
                          {installed ? 'Installed' : 'Install'}
                        </Text>
                      </>
                    )}
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.presetCopyBtn,
                      copiedItemKey === `preset:${preset.id}` && {
                        backgroundColor: 'rgba(48, 209, 88, 0.14)',
                        borderColor: 'rgba(48, 209, 88, 0.35)',
                      },
                    ]}
                    onPress={() => handleCopyPresetAddon(preset)}
                    disabled={copyingPresetId === preset.id}
                    activeOpacity={0.75}
                    accessibilityLabel={`Copy ${preset.name} name and JSON`}
                  >
                    {copyingPresetId === preset.id ? (
                      <ActivityIndicator size="small" color={theme.primary} />
                    ) : (
                      <Ionicons
                        name={copiedItemKey === `preset:${preset.id}` ? 'checkmark' : 'copy-outline'}
                        size={15}
                        color={copiedItemKey === `preset:${preset.id}` ? '#30D158' : theme.primary}
                      />
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            );
          })}
        </ScrollView>

        {/* Installed Addons List */}
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>
            Installed Addons ({installedAddons.length})
          </Text>
          <Text style={styles.sectionSubtitle}>Manage active catalogs, metadata & streams</Text>
        </View>

        {installedAddons.length === 0 ? (
          <View style={[styles.emptyCard, { borderColor: theme.cardBorder || 'rgba(255,255,255,0.1)' }]}>
            <Ionicons name="cube-outline" size={40} color="#6E6E73" />
            <Text style={styles.emptyTitle}>No Addons Installed</Text>
            <Text style={styles.emptySubtitle}>
              Paste a Stremio manifest URL or JSON above to install catalogs and stream providers.
            </Text>
          </View>
        ) : (
          installedAddons.map((addon) => {
            const hasCatalogs = addonService.hasResource(addon, 'catalog');
            const hasStreams = addonService.hasResource(addon, 'stream');
            const badges = getAddonSpecialtyBadges(addon);

            return (
              <View
                key={`${addon.manifest.id || addon.transportUrl}`}
                style={[styles.addonCard, !addon.enabled && styles.addonCardDisabled]}
              >
                {/* Top Row: Icon + Full Addon Name (no ellipsis truncation) + Active/Disabled Pill */}
                <View style={styles.addonCardTopRow}>
                  <View
                    style={[
                      styles.addonIconBadge,
                      { backgroundColor: hasStreams ? 'rgba(255, 214, 10, 0.14)' : 'rgba(83, 90, 255, 0.16)' },
                    ]}
                  >
                    <Ionicons
                      name={hasStreams ? 'flash' : hasCatalogs ? 'film' : 'extension-puzzle'}
                      size={21}
                      color={hasStreams ? '#ffd60a' : theme.primary}
                    />
                  </View>

                  <View style={styles.addonTitleCol}>
                    <Text style={styles.addonFullTitle}>
                      {addon.manifest.name || addon.manifest.id || 'Unnamed Addon'}
                    </Text>
                    <Text style={styles.addonMetaText}>
                      v{addon.manifest.version || '1.0.0'} • {addon.manifest.id || 'stremio-addon'}
                    </Text>
                  </View>

                  <View
                    style={[
                      styles.statusChip,
                      { backgroundColor: addon.enabled ? 'rgba(48, 209, 88, 0.15)' : 'rgba(142, 142, 147, 0.15)' },
                    ]}
                  >
                    <View style={[styles.statusDotSmall, { backgroundColor: addon.enabled ? '#30d158' : '#8E8E93' }]} />
                    <Text style={[styles.statusChipText, { color: addon.enabled ? '#30d158' : '#8E8E93' }]}>
                      {addon.enabled ? 'Active' : 'Disabled'}
                    </Text>
                  </View>
                </View>

                {/* Description */}
                {addon.manifest.description ? (
                  <Text style={styles.addonItemDesc} numberOfLines={3}>
                    {addon.manifest.description}
                  </Text>
                ) : null}

                {/* Specialty Badges */}
                {badges.length > 0 ? (
                  <View style={styles.addonBadgesRow}>
                    {badges.map((b) => (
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
                ) : null}

                {/* Dedicated Action Footer */}
                <View style={styles.addonCardFooter}>
                  <View style={styles.footerActionsLeft}>
                    <TouchableOpacity
                      onPress={() => {
                        setCopiedKey(null);
                        setViewingManifestAddon(addon);
                      }}
                      style={styles.footerActionPill}
                      activeOpacity={0.75}
                      accessibilityLabel="View Manifest JSON"
                    >
                      <Ionicons name="code-slash-outline" size={14} color={theme.primary} />
                      <Text style={[styles.footerActionText, { color: theme.primary }]}>Manifest</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => handleCopyInstalledAddon(addon)}
                      style={[
                        styles.footerActionPill,
                        copiedItemKey === `installed:${addon.transportUrl}` && {
                          backgroundColor: 'rgba(48, 209, 88, 0.14)',
                          borderColor: 'rgba(48, 209, 88, 0.35)',
                        },
                      ]}
                      activeOpacity={0.75}
                      accessibilityLabel="Copy Addon Name and JSON"
                    >
                      <Ionicons
                        name={copiedItemKey === `installed:${addon.transportUrl}` ? 'checkmark' : 'copy-outline'}
                        size={14}
                        color={copiedItemKey === `installed:${addon.transportUrl}` ? '#30D158' : '#E5E7EB'}
                      />
                      <Text
                        style={[
                          styles.footerActionText,
                          { color: copiedItemKey === `installed:${addon.transportUrl}` ? '#30D158' : '#E5E7EB' },
                        ]}
                      >
                        {copiedItemKey === `installed:${addon.transportUrl}` ? 'Copied' : 'Copy'}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => handleDelete(addon)}
                      style={[styles.footerActionPill, styles.footerDeletePill]}
                      activeOpacity={0.75}
                      accessibilityLabel="Delete Addon"
                    >
                      <Ionicons name="trash-outline" size={14} color="#ff453a" />
                      <Text style={[styles.footerActionText, { color: '#ff453a' }]}>Remove</Text>
                    </TouchableOpacity>
                  </View>

                  <Switch
                    value={addon.enabled}
                    onValueChange={(val) => handleToggle(addon, val)}
                    trackColor={{ false: '#39393d', true: theme.primary }}
                    thumbColor="#ffffff"
                    style={{ transform: [{ scaleX: 0.85 }, { scaleY: 0.85 }] }}
                  />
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
                    <Text style={styles.jsonModalTitle}>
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
    backgroundColor: '#07070B',
  },
  ambientGlow: {
    position: 'absolute',
    top: -60,
    right: -70,
    width: 260,
    height: 260,
    borderRadius: 130,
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
    fontWeight: '800',
    color: '#ffffff',
    letterSpacing: 0.2,
  },
  headerSubtitle: {
    fontSize: 12,
    color: '#8E8E93',
    marginTop: 2,
  },
  headerCountPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  headerCountText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
  },
  installerCard: {
    borderWidth: 1,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    padding: 16,
    marginBottom: 22,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 8,
  },
  installerIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 11,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#ffffff',
  },
  cardSubtitle: {
    fontSize: 11.5,
    color: '#8E8E93',
    marginTop: 1,
  },
  cardDescription: {
    fontSize: 12.5,
    color: '#9CA3AF',
    marginBottom: 14,
    lineHeight: 18,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 13,
    backgroundColor: 'rgba(0, 0, 0, 0.28)',
    paddingHorizontal: 12,
    marginBottom: 12,
    gap: 6,
  },
  input: {
    flex: 1,
    minHeight: 46,
    maxHeight: 110,
    paddingVertical: 10,
    color: '#ffffff',
    fontSize: 13.5,
  },
  clearInputBtn: {
    padding: 2,
  },
  pasteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 9,
    gap: 4,
  },
  pasteButtonText: {
    fontSize: 12,
    fontWeight: '700',
  },
  installButtonWrap: {
    borderRadius: 14,
    overflow: 'hidden',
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
    marginTop: 2,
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
  presetsScrollContent: {
    paddingBottom: 18,
    gap: 10,
  },
  presetCard: {
    width: 210,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.09)',
    backgroundColor: 'rgba(24, 24, 28, 0.85)',
    borderRadius: 16,
    padding: 13,
  },
  presetTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  presetIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  presetBadge: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
  },
  presetBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  presetTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: '#ffffff',
    marginBottom: 4,
  },
  presetDesc: {
    fontSize: 11.5,
    color: '#8E8E93',
    lineHeight: 16,
    marginBottom: 10,
    minHeight: 32,
  },
  presetActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  presetCopyBtn: {
    width: 36,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  presetActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
  },
  presetActionBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  emptyCard: {
    borderWidth: 1,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    padding: 30,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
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
  addonCard: {
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.09)',
    backgroundColor: 'rgba(24, 24, 28, 0.85)',
    borderRadius: 18,
    padding: 16,
    marginBottom: 14,
  },
  addonCardDisabled: {
    opacity: 0.62,
  },
  addonCardTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  addonIconBadge: {
    width: 44,
    height: 44,
    borderRadius: 13,
    justifyContent: 'center',
    alignItems: 'center',
  },
  addonTitleCol: {
    flex: 1,
    justifyContent: 'center',
  },
  addonFullTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#ffffff',
    lineHeight: 21,
    letterSpacing: -0.2,
  },
  addonMetaText: {
    fontSize: 11.5,
    color: '#8E8E93',
    marginTop: 3,
  },
  statusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    gap: 5,
    alignSelf: 'flex-start',
  },
  statusDotSmall: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusChipText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  addonItemDesc: {
    fontSize: 12.5,
    color: 'rgba(255, 255, 255, 0.68)',
    lineHeight: 18,
    marginTop: 11,
  },
  addonBadgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 11,
    gap: 6,
  },
  capabilityBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: 8,
  },
  capabilityText: {
    fontSize: 11,
    fontWeight: '600',
  },
  addonCardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.07)',
  },
  footerBadgesWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    flex: 1,
  },
  footerActionsLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  footerActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  footerDeletePill: {
    backgroundColor: 'rgba(255, 69, 58, 0.1)',
    borderColor: 'rgba(255, 69, 58, 0.22)',
  },
  footerActionText: {
    fontSize: 12,
    fontWeight: '600',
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
});
