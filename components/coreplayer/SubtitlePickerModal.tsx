import React, { useMemo } from 'react';
import {
  FlatList,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import { Ionicons, MaterialIcons } from '@expo/vector-icons';
import { useTheme } from '@/contexts/ThemeContext';
import type { SubtitlePosition } from './index';

export interface SubtitleTrackOption {
  id?: number;
  index?: number;
  title?: string;
  label?: string;
  name?: string;
  language?: string;
}

interface SubtitlePickerModalProps {
  visible: boolean;
  textTracks: SubtitleTrackOption[];
  selectedTrackId: number;
  onSelectTrack: (trackIndex: number) => void;
  subtitlePosition?: SubtitlePosition;
  onSelectPosition?: (position: SubtitlePosition) => void;
  subtitleDelay?: number;
  onSelectDelay?: (delayMs: number) => void;
  showPositionAndDelay?: boolean;
  onClose: () => void;
}

const POSITION_OPTIONS: SubtitlePosition[] = [0, 1, 2, 3, 4, 5];

export const SubtitlePickerModal: React.FC<SubtitlePickerModalProps> = ({
  visible,
  textTracks,
  selectedTrackId,
  onSelectTrack,
  subtitlePosition = 0,
  onSelectPosition,
  subtitleDelay = 0,
  onSelectDelay,
  showPositionAndDelay = true,
  onClose,
}) => {
  const { theme } = useTheme();
  const accentColor = theme.primary || '#FFB800';

  const items = useMemo(() => {
    const safeTracks = Array.isArray(textTracks) ? textTracks : [];
    return [
      {
        trackId: -1,
        displayName: 'Off',
        langCode: '',
      },
      ...safeTracks.map((track, idx) => {
        const trackId = track.index ?? track.id ?? idx;
        const displayName =
          track.title || track.label || track.name || `Track ${idx + 1}`;
        const langCode = (track.language || '').trim().toUpperCase();
        return {
          trackId,
          displayName,
          langCode,
        };
      }),
    ];
  }, [textTracks]);

  const delaySecondsLabel = useMemo(() => {
    if (subtitleDelay === 0) return '0.0s';
    const prefix = subtitleDelay > 0 ? '+' : '';
    return `${prefix}${(subtitleDelay / 1000).toFixed(2).replace(/\.00$/, '.0')}s`;
  }, [subtitleDelay]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      supportedOrientations={['portrait', 'landscape']}
      onRequestClose={onClose}
    >
      <TouchableWithoutFeedback onPress={onClose}>
        <View style={styles.backdrop}>
          <TouchableWithoutFeedback>
            <View style={styles.sheet}>
              <View style={styles.header}>
                <View style={styles.headerLeft}>
                  <MaterialIcons name="closed-caption" size={20} color={accentColor} />
                  <Text style={styles.headerTitle}>Subtitles</Text>
                </View>
                <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
                  <Ionicons name="close" size={20} color="#FFFFFF" />
                </TouchableOpacity>
              </View>

              <FlatList
                data={items}
                keyExtractor={(item, idx) => `sub-${item.trackId}-${idx}`}
                showsVerticalScrollIndicator={false}
                contentContainerStyle={styles.listContent}
                renderItem={({ item }) => {
                  const isSelected = item.trackId === selectedTrackId;
                  return (
                    <TouchableOpacity
                      style={[
                        styles.row,
                        isSelected && {
                          backgroundColor: `${accentColor}1F`,
                          borderColor: `${accentColor}73`,
                        },
                      ]}
                      onPress={() => {
                        onSelectTrack(item.trackId);
                        onClose();
                      }}
                    >
                      <View style={styles.rowLeft}>
                        <Text
                          style={[
                            styles.trackText,
                            isSelected && { color: accentColor, fontWeight: '700' },
                          ]}
                          numberOfLines={1}
                        >
                          {item.displayName}
                        </Text>
                        {Boolean(item.langCode) && (
                          <View style={styles.langChip}>
                            <Text style={styles.langChipText}>{item.langCode}</Text>
                          </View>
                        )}
                      </View>
                      {isSelected && (
                        <Ionicons name="checkmark-circle" size={18} color={accentColor} />
                      )}
                    </TouchableOpacity>
                  );
                }}
              />

              {showPositionAndDelay && (onSelectPosition || onSelectDelay) && (
                <View style={styles.controlsSection}>
                  {onSelectPosition && (
                    <View style={styles.controlGroup}>
                      <Text style={styles.controlLabel}>Position</Text>
                      <View style={styles.chipRow}>
                        {POSITION_OPTIONS.map((pos) => {
                          const active = subtitlePosition === pos;
                          return (
                            <TouchableOpacity
                              key={`pos-${pos}`}
                              style={[
                                styles.chip,
                                active && {
                                  backgroundColor: `${accentColor}26`,
                                  borderColor: accentColor,
                                },
                              ]}
                              onPress={() => onSelectPosition(pos)}
                            >
                              <Text
                                style={[
                                  styles.chipText,
                                  active && { color: accentColor, fontWeight: '700' },
                                ]}
                              >
                                {pos === 0 ? 'Default' : `+${pos}`}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>
                  )}

                  {onSelectDelay && (
                    <View style={styles.controlGroup}>
                      <View style={styles.delayHeader}>
                        <Text style={styles.controlLabel}>Timing Delay</Text>
                        <Text style={[styles.delayValue, { color: accentColor }]}>
                          {delaySecondsLabel}
                        </Text>
                      </View>
                      <View style={styles.delayRow}>
                        <TouchableOpacity
                          style={styles.delayBtn}
                          onPress={() => onSelectDelay(Math.max(-10000, subtitleDelay - 250))}
                        >
                          <Text style={styles.delayBtnText}>-0.25s</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.delayBtn}
                          onPress={() => onSelectDelay(0)}
                        >
                          <Text style={styles.delayBtnText}>Reset</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.delayBtn}
                          onPress={() => onSelectDelay(Math.min(10000, subtitleDelay + 250))}
                        >
                          <Text style={styles.delayBtnText}>+0.25s</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  )}
                </View>
              )}
            </View>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  sheet: {
    width: '100%',
    maxWidth: 400,
    maxHeight: '80%',
    backgroundColor: '#141418',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContent: {
    padding: 12,
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    marginRight: 8,
  },
  trackText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '500',
    flexShrink: 1,
  },
  langChip: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  langChipText: {
    color: 'rgba(255, 255, 255, 0.78)',
    fontSize: 11,
    fontWeight: '700',
  },
  controlsSection: {
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.08)',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 12,
  },
  controlGroup: {
    gap: 6,
  },
  controlLabel: {
    color: 'rgba(255, 255, 255, 0.7)',
    fontSize: 12,
    fontWeight: '600',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  chipText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '500',
  },
  delayHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  delayValue: {
    fontSize: 12,
    fontWeight: '700',
  },
  delayRow: {
    flexDirection: 'row',
    gap: 8,
  },
  delayBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  delayBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
});
