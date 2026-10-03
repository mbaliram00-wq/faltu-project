/**
 * BillSummary — itemised bill card (item total, delivery, discount, to pay).
 * Savings appear exactly once (the Savings row); delivery is "Calculated at
 * checkout" until the city fee is known — an unknown fee is never FREE.
 * `discountPaisa` is a promo preview (server applies it at checkout).
 */
import React from 'react';
import { Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { type } from '../theme/type';
import { formatPaisa } from './PriceText';

interface BillSummaryProps {
  subtotalPaisa: number;
  savingsPaisa?: number;
  /** null/undefined = fee not loaded yet → "Calculated at checkout". */
  deliveryPaisa?: number | null;
  /** Promo preview discount in paisa (0 = none applied). */
  discountPaisa?: number;
  /** Row label for the discount line, e.g. "Promo (SAVE50)". */
  discountLabel?: string;
  /** Caption under Delivery, e.g. "Add ₹154 more for free delivery". */
  deliveryHint?: string | null;
}

export function BillSummary({
  subtotalPaisa,
  savingsPaisa = 0,
  deliveryPaisa,
  discountPaisa = 0,
  discountLabel = 'Discount',
  deliveryHint,
}: BillSummaryProps) {
  const { colors, radius, space } = useTheme();
  const delivery = deliveryPaisa ?? 0;
  const discount = Math.max(0, discountPaisa);
  const total = Math.max(0, subtotalPaisa + delivery - discount);

  const row = (label: string, value: string, valueColor?: string, bold = false) => (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 }}>
      <Text style={[bold ? type.bodyStrong : type.caption, { color: bold ? colors.text : colors.textMuted }]}>{label}</Text>
      <Text style={[bold ? type.bodyStrong : type.caption, { color: valueColor ?? (bold ? colors.price : colors.textSecondary) }]}>{value}</Text>
    </View>
  );

  return (
    <View
      testID="bill-summary"
      style={{
        marginTop: space.sm,
        backgroundColor: colors.surface,
        borderColor: colors.border,
        borderWidth: 1,
        borderRadius: radius.md,
        padding: space.sm,
      }}
      accessibilityLabel={`Bill details. Item total ${formatPaisa(subtotalPaisa)}, ${deliveryPaisa == null ? 'delivery calculated at checkout' : `delivery ${delivery === 0 ? 'free' : formatPaisa(delivery)}`}${discount > 0 ? `, discount ${formatPaisa(discount)}` : ''}, to pay ${formatPaisa(total)}`}
    >
      <Text style={[type.label, { color: colors.text, marginBottom: 4 }]}>Bill details</Text>
      {row('Item total', formatPaisa(subtotalPaisa))}
      {deliveryPaisa != null
        ? row(
            'Delivery',
            delivery === 0 ? 'FREE' : formatPaisa(delivery),
            delivery === 0 ? colors.priceSavings : undefined,
          )
        : row('Delivery', 'Calculated at checkout')}
      {deliveryPaisa != null && deliveryHint ? (
        <Text style={[type.caption, { color: colors.textMuted, paddingVertical: 2 }]}>{deliveryHint}</Text>
      ) : null}
      {discount > 0 ? row(discountLabel, `− ${formatPaisa(discount)}`, colors.priceSavings) : null}
      {savingsPaisa > 0 ? row('Savings', `− ${formatPaisa(savingsPaisa)}`, colors.priceSavings) : null}
      <View style={{ height: 1, backgroundColor: colors.border, marginVertical: 6 }} />
      {row('To pay', formatPaisa(total), undefined, true)}
    </View>
  );
}
