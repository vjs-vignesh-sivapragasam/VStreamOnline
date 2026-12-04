import React, { useRef, useState } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, WebViewNavigation } from 'react-native-webview';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/contexts/ThemeContext';
import { isHapticsSupported, showAlert } from '@/utils/platform';
import { normalizeTamilMvUrl, setTamilMVBaseUrl } from '@/hooks/useTamilMv';

const RNWebView: any = WebView;
const GOOGLE_TAMILMV_URL = 'https://www.google.com/search?q=1TamilMV';

interface ManualDomainBrowserModalProps {
  visible: boolean;
  onClose: () => void;
  onDomainSelected: (normalizedUrl: string) => void | Promise<void>;
}

/**
 * Full-screen browser popup starting on Google's "1TamilMV" search results
 * so the user can manually browse to a working mirror and confirm it.
 */
export const ManualDomainBrowserModal: React.FC<ManualDomainBrowserModalProps> = ({
  visible,
  onClose,
  onDomainSelected,
}) => {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const webViewRef = useRef<any>(null);
  const [browserUrl, setBrowserUrl] = useState<string>(GOOGLE_TAMILMV_URL);
  const [canGoBack, setCanGoBack] = useState<boolean>(false);
  const [canGoForward, setCanGoForward] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);

  const cardBorder = theme.cardBorder || 'rgba(255, 255, 255, 0.08)';

  const handleManualSetDomain = async () => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    }
    try {
      const parsed = new URL(browserUrl);
      if (parsed.hostname.includes('google.')) {
        showAlert(
          'Navigate to 1TamilMV First',
          'Open a working 1TamilMV result from Google first, then tap "Manually Set Domain".'
        );
        return;
      }
      const normalized = normalizeTamilMvUrl(parsed.origin);
      await setTamilMVBaseUrl(normalized);
      onClose();
      await onDomainSelected(normalized);
    } catch {
      showAlert('Invalid URL', 'Could not extract a valid domain from the current page.');
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <View style={[styles.container, { paddingTop: Math.max(insets.top, 10) }]}>
        {/* Top Navigation Bar */}
        <View style={[styles.topBar, { borderBottomColor: cardBorder }]}>
          <View style={styles.navControls}>
            <TouchableOpacity
              style={[styles.navBtn, !canGoBack && { opacity: 0.35 }]}
              onPress={() => webViewRef.current?.goBack?.()}
              disabled={!canGoBack}
              hitSlop={6}
            >
              <Ionicons name="chevron-back" size={20} color="#ffffff" />
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.navBtn, !canGoForward && { opacity: 0.35 }]}
              onPress={() => webViewRef.current?.goForward?.()}
              disabled={!canGoForward}
              hitSlop={6}
            >
              <Ionicons name="chevron-forward" size={20} color="#ffffff" />
            </TouchableOpacity>
          </View>

          <View style={[styles.urlPill, { borderColor: cardBorder }]}>
            {isLoading ? (
              <ActivityIndicator size="small" color={theme.primary} style={{ marginRight: 6 }} />
            ) : (
              <Ionicons name="lock-closed" size={12} color="#30d158" style={{ marginRight: 6 }} />
            )}
            <Text style={styles.urlText} numberOfLines={1}>
              {browserUrl.replace(/^https?:\/\//, '')}
            </Text>
          </View>

          <View style={styles.navControls}>
            <TouchableOpacity
              style={styles.navBtn}
              onPress={() => webViewRef.current?.reload?.()}
              hitSlop={6}
            >
              <Ionicons name="refresh" size={18} color="#ffffff" />
            </TouchableOpacity>
            <TouchableOpacity style={styles.navBtn} onPress={onClose} hitSlop={6}>
              <Ionicons name="close" size={20} color="#ffffff" />
            </TouchableOpacity>
          </View>
        </View>

        {/* WebView */}
        <View style={{ flex: 1, backgroundColor: '#000000' }}>
          {Platform.OS === 'web' ? (
            <View style={styles.webFallbackBox}>
              <Ionicons name="globe-outline" size={44} color={theme.primary} />
              <Text style={styles.webFallbackText}>
                Embedded WebView is available on iOS & Android devices.
              </Text>
            </View>
          ) : (
            <RNWebView
              ref={webViewRef}
              source={{ uri: GOOGLE_TAMILMV_URL }}
              style={{ flex: 1 }}
              javaScriptEnabled
              domStorageEnabled
              sharedCookiesEnabled
              onLoadStart={() => setIsLoading(true)}
              onLoadEnd={() => setIsLoading(false)}
              onNavigationStateChange={(navState: WebViewNavigation) => {
                if (navState.url) setBrowserUrl(navState.url);
                setCanGoBack(Boolean(navState.canGoBack));
                setCanGoForward(Boolean(navState.canGoForward));
              }}
            />
          )}
        </View>

        {/* Bottom Action Bar */}
        <View
          style={[
            styles.bottomBar,
            { borderTopColor: cardBorder, paddingBottom: Math.max(insets.bottom, 14) },
          ]}
        >
          <TouchableOpacity
            style={[styles.confirmBtn, { backgroundColor: theme.primary }]}
            onPress={handleManualSetDomain}
            activeOpacity={0.85}
          >
            <Ionicons name="checkmark-circle" size={18} color="#ffffff" />
            <Text style={styles.confirmBtnText}>Manually Set Domain</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0C0C10',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  navControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  navBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  urlPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    height: 36,
    borderRadius: 11,
    borderWidth: 1,
    backgroundColor: '#13131A',
    paddingHorizontal: 10,
  },
  urlText: {
    flex: 1,
    color: '#E5E5EA',
    fontSize: 12.5,
    fontWeight: '500',
  },
  webFallbackBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 12,
  },
  webFallbackText: {
    color: '#8E8E93',
    fontSize: 14,
    textAlign: 'center',
  },
  bottomBar: {
    paddingHorizontal: 16,
    paddingTop: 12,
    backgroundColor: '#0C0C10',
    borderTopWidth: 1,
  },
  confirmBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 48,
    borderRadius: 15,
    gap: 8,
  },
  confirmBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
});

export default ManualDomainBrowserModal;
