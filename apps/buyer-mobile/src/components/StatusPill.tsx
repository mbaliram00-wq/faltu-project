/**
 * StatusPill — color-coded status chip (dot + label).
 * Extracted from OrdersScreen so Track + future screens share one vocabulary.
 */
import React from 'react';
import { Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { localizedStatusLabel } from '../utils/statusLabel';
import { useLocale } from '../i18n/LocaleProvider';

export type StatusTone = 'info' | 'success' | 'warn' | 'error';

const TONE_FOR: Record<string, StatusTone> = {
  PENDING_PAYMENT: 'warn',
  RETURN_REQUESTED: 'warn',
  RETURNED: 'warn',
  SETTLEMENT_PENDING: 'warn',
  DELIVERED: 'success',
  SETTLED: 'success',
  CANCELLED: 'error',
  REJECTED: 'error',
  REFUNDED: 'error',
};

export const statusToneOf = (status: string): StatusTone => TONE_FOR[status] ?? 'info';

export function StatusPill({ status }: { status: string }) {
  const { colors } = useTheme();
  const { t } = useLocale();
  const label = localizedStatusLabel(status, t);
  const tone = statusToneOf(status);
  const bg =
    tone === 'success' ? colors.statusSuccessSurface
    : tone === 'warn' ? colors.statusWarningSurface
    : tone === 'error' ? colors.statusErrorSurface
    : colors.statusInfoSurface;
  const fg =
    tone === 'success' ? colors.statusSuccess
    : tone === 'warn' ? colors.statusWarning
    : tone === 'error' ? colors.statusError
    : colors.statusInfo;
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        alignSelf: 'flex-start',
        backgroundColor: bg,
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 999,
      }}
      accessibilityRole="text"
      accessibilityLabel={label}
    >
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: fg }} />
      <Text style={{ fontSize: 12, fontWeight: '600', color: fg }}>{label}</Text>
    </View>
  );
}
