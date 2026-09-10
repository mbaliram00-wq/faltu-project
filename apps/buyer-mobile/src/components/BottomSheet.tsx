import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Dimensions,
  Modal,
  StyleSheet,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeProvider';

const { height: SCREEN_H } = Dimensions.get('window');
const SHEET_H = SCREEN_H * 0.55;
const DISMISS_THRESHOLD = 100;

interface BottomSheetProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
}

export function BottomSheet({ visible, onClose, title, children }: BottomSheetProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const A = Animated as any;
  const slide = useRef<any>(new A.Value(SHEET_H)).current;
  const touchY = useRef(0);

  useEffect(() => {
    if (visible) {
      slide.setValue(SHEET_H);
      A.spring(slide, { toValue: 0, useNativeDriver: true, tension: 65, friction: 11 }).start();
    } else {
      A.timing(slide, { toValue: SHEET_H, duration: 250, useNativeDriver: true }).start();
    }
  }, [visible]);

  // ponytail: raw gesture responder — PanResponder has TS resolution issues in RN 0.76
  const responderProps = visible
    ? {
        onMoveShouldSetResponder: () => true,
        onResponderGrant: (_: any, g: { y0: number }) => {
          touchY.current = g.y0;
        },
        onResponderMove: (_: any, g: { moveY: number }) => {
          const dy = g.moveY - touchY.current;
          if (dy > 0) slide.setValue(dy);
        },
        onResponderRelease: (_: any, g: { dy: number }) => {
          if (g.dy > DISMISS_THRESHOLD) {
            A.timing(slide, { toValue: SHEET_H, duration: 200, useNativeDriver: true }).start(() => onClose());
          } else {
            A.spring(slide, { toValue: 0, useNativeDriver: true, tension: 65, friction: 11 }).start();
          }
        },
      }
    : {};

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose}>
      <TouchableWithoutFeedback onPress={onClose}>
        <View style={[styles.backdrop, { backgroundColor: colors.scrim }]} />
      </TouchableWithoutFeedback>
      <Animated.View
        {...responderProps}
        style={[
          styles.sheet,
          {
            backgroundColor: colors.surfaceHighest,
            paddingBottom: Math.max(insets.bottom, 12),
            transform: [{ translateY: slide }],
          },
        ]}
      >
        <View style={[styles.handle, { backgroundColor: colors.border }]} />
        {title ? (
          <View style={styles.header}>
            <View style={styles.titlePlaceholder} />
            <View />
            <TouchableOpacity onPress={onClose} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityLabel="Close">
              <Feather name="x" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.header}>
            <View />
            <TouchableOpacity onPress={onClose} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityLabel="Close">
              <Feather name="x" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
        )}
        <View style={styles.content}>{children}</View>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1 },
  sheet: { position: 'absolute', bottom: 0, left: 0, right: 0, borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingHorizontal: 16, paddingTop: 10, minHeight: 120 },
  handle: { width: 36, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: 12 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  titlePlaceholder: { flex: 1 },
  content: { paddingTop: 4 },
});
