/**
 * BillSummary — itemised bill card (item total, savings, delivery, to pay).
 * Savings are shown as a positive line; delivery is "calculated at checkout"
 * until the server returns a fee.
 */
import React from 'react';
import { Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { type } from '../theme/type';
import { formatPaisa } from './PriceText';

interface BillSummaryProps {
  subtotalPaisa: number;
  savingsPaisa?: number;
  deliveryPaisa?: number | null;
}

export function BillSummary({ subtotalPaisa, savingsPaisa = 0, deliveryPaisa }: BillSummaryProps) {
  const { colors, radius, space } = useTheme();
  const total = subtotalPaisa + (deliveryPaisa ?? 0);

  const row = (label: string, value: string, valueColor?: string, bold = false) => (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 }}>
      <Text style={[bold ? type.bodyStrong : type.caption, { color: bold ? colors.text : colors.textMuted }]}>{label}</Text>
      <Text style={[bold ? type.bodyStrong : type.caption, { color: valueColor ?? (bold ? colors.price : colors.textSecondary) }]}>{value}</Text>
    </View>
  );

  return (
    <View
      style={{
        marginTop: space.sm,
        backgroundColor: colors.surface,
        borderColor: colors.border,
        borderWidth: 1,
        borderRadius: radius.md,
        padding: space.sm,
      }}
      accessibilityLabel="Bill details"
    >
      <Text style={[type.label, { color: colors.text, marginBottom: 4 }]}>Bill details</Text>
      {row('Item total', formatPaisa(subtotalPaisa))}
      {savingsPaisa > 0
        ? row(
            'Savings',
            `− ${formatPaisa(savingsPaisa)}`,
            colors.priceSavings,
          )
        : null}
      {deliveryPaisa != null && deliveryPaisa >= 0
        ? row('Delivery', deliveryPaisa === 0 ? 'FREE' : formatPaisa(deliveryPaisa), deliveryPaisa === 0 ? colors.priceSavings : undefined)
        : row('Delivery', 'Calculated at checkout')}
      <View style={{ height: 1, backgroundColor: colors.border, marginVertical: 6 }} />
      {row('To pay', formatPaisa(total), undefined, true)}
      {savingsPaisa > 0 ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}>
          <Feather name="tag" size={12} color={colors.priceSavings} />
          <Text style={[type.caption, { color: colors.priceSavings }]}>
            You saved {formatPaisa(savingsPaisa)} on this order
          </Text>
        </View>
      ) : null}
    </View>
  );
}
