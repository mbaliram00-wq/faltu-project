import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { useLocale } from '../i18n/LocaleProvider';

export function ScreenHeader({
  title,
  onBack,
  right,
}: {
  title: string;
  onBack: () => void;
  right?: React.ReactNode;
}) {
  const { colors } = useTheme();
  const { t } = useLocale();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 16 }}>
      <TouchableOpacity
        onPress={onBack}
        style={{ width: MIN_TAP_TARGET, height: MIN_TAP_TARGET, alignItems: 'center', justifyContent: 'center', marginLeft: -12 }}
        accessibilityRole="button"
        accessibilityLabel={t('detail.back')}
      >
        <Feather name="arrow-left" size={20} color={colors.text}  importantForAccessibility="no" />
      </TouchableOpacity>
      <Text style={[type.title, { color: colors.text, flex: 1 }]} accessibilityRole="header">{title}</Text>
      {right}
    </View>
  );
}
