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
import { formatAudioTrackName } from './index';
import { useTheme } from '@/contexts/ThemeContext';

export interface AudioTrackOption {
  id?: number;
  index?: number;
  title?: string;
  label?: string;
  name?: string;
  language?: string;
}

interface AudioPickerModalProps {
  visible: boolean;
  audioTracks: AudioTrackOption[];
  selectedTrackId: number;
  onSelectTrack: (trackIndex: number) => void;
  onClose: () => void;
}

export const AudioPickerModal: React.FC<AudioPickerModalProps> = ({
  visible,
  audioTracks,
  selectedTrackId,
  onSelectTrack,
  onClose,
}) => {
  const { theme } = useTheme();
  const accentColor = theme.primary || '#FFB800';

  const items = useMemo(() => {
    const nameCounts: Record<string, number> = {};
    return audioTracks.map((track, idx) => {
      const trackId = track.index ?? track.id ?? idx;
      const baseName = formatAudioTrackName(track, idx);
      nameCounts[baseName] = (nameCounts[baseName] || 0) + 1;
      const count = nameCounts[baseName];
      const displayName = count > 1 ? `${baseName} (${count})` : baseName;
      return {
        trackId,
        displayName,
        langCode: (track.language || '').trim().toUpperCase(),
      };
    });
  }, [audioTracks]);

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
                  <MaterialIcons name="multitrack-audio" size={20} color={accentColor} />
                  <Text style={styles.headerTitle}>Audio Language</Text>
                </View>
                <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
                  <Ionicons name="close" size={20} color="#FFFFFF" />
                </TouchableOpacity>
              </View>

              <FlatList
                data={items}
                keyExtractor={(item) => `audio-${item.trackId}`}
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
    maxWidth: 380,
    maxHeight: '75%',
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
    paddingHorizontal: 16,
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
    padding: 4,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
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
    borderColor: 'rgba(255, 255, 255, 0.06)',
  },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  trackText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
  langChip: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  langChipText: {
    color: 'rgba(255, 255, 255, 0.6)',
    fontSize: 10,
    fontWeight: '600',
  },
});
