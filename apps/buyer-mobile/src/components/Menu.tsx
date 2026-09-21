/**
 * Menu — dropdown with leading icons (WWDC25 §Menus — session 356).
 * "Populate menus with symbols for better recognition."
 * "Use one icon for related actions."
 */
import React, { useState } from 'react';
import {
  TouchableOpacity,
  Text,
  View,
  StyleSheet,
  Modal,
  TouchableWithoutFeedback,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';

interface MenuItem {
  icon: React.ComponentProps<typeof Feather>['name'];
  label: string;
  onPress: () => void;
  destructive?: boolean;
}

interface MenuProps {
  items: MenuItem[];
  children: React.ReactNode;
}

export function Menu({ items, children }: MenuProps) {
  const [visible, setVisible] = useState(false);
  const { colors, isDark } = useTheme();

  const glassBg = isDark ? 'rgba(30, 36, 44, 0.92)' : 'rgba(255, 255, 255, 0.92)';
  const glassBorder = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.06)';

  return (
    <>
      <TouchableOpacity onPress={() => setVisible(true)} activeOpacity={0.7}>
        {children}
      </TouchableOpacity>
      <Modal visible={visible} transparent animationType="fade" onRequestClose={() => setVisible(false)}>
        <TouchableWithoutFeedback onPress={() => setVisible(false)}>
          <View style={styles.backdrop} />
        </TouchableWithoutFeedback>
        <View style={[styles.menu, { backgroundColor: glassBg, borderColor: glassBorder }]}>
          {items.map((item, i) => (
            <TouchableOpacity
              key={i}
              style={[styles.item, i < items.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: glassBorder }]}
              onPress={() => { item.onPress(); setVisible(false); }}
              activeOpacity={0.6}
            >
              <Feather
                name={item.icon}
                size={18}
                color={item.destructive ? colors.danger : colors.text}
                style={styles.itemIcon}
              />
              <Text style={[styles.itemLabel, { color: item.destructive ? colors.danger : colors.text }]}>
                {item.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  menu: {
    position: 'absolute',
    top: 60,
    right: 16,
    minWidth: 180,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 4,
    overflow: 'hidden',
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  itemIcon: {
    marginRight: 10,
    width: 20,
    alignItems: 'center',
  },
  itemLabel: {
    fontSize: 15,
    fontWeight: '400',
  },
});
