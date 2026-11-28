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
  /** Explicit server quote total; null means no valid quote. Omit for cart estimates. */
  quotedTotalPaisa?: number | null;
  /** Localized message used when the total is unknown. */
  unknownTotalLabel?: string;
  savingsPaisa?: number;
  /** null/undefined = fee not loaded yet → "Calculated at checkout". */
  deliveryPaisa?: number | null;
  /** Promo preview discount in paisa (0 = none applied). */
  discountPaisa?: number;
  /** Buyer-selected rider tip in paisa; included in the payable total. */
  tipPaisa?: number;
  /** Row label for the discount line, e.g. "Promo (SAVE50)". */
  discountLabel?: string;
  /** Caption under Delivery, e.g. "Add ₹154 more for free delivery". */
  deliveryHint?: string | null;
  /** 0..1 progress toward the free-delivery threshold; renders a track under the hint. */
  freeDeliveryProgress?: number | null;
}

export function BillSummary({
  subtotalPaisa,
  quotedTotalPaisa,
  unknownTotalLabel = 'Total not ready',
  savingsPaisa = 0,
  deliveryPaisa,
  discountPaisa = 0,
  tipPaisa = 0,
  discountLabel = 'Discount',
  deliveryHint,
  freeDeliveryProgress,
}: BillSummaryProps) {
  const { colors, radius, space } = useTheme();
  const delivery = deliveryPaisa ?? null;
  const discount = Math.max(0, discountPaisa);
  const tip = Math.max(0, Math.trunc(tipPaisa));
  const total = quotedTotalPaisa !== undefined
    ? quotedTotalPaisa
    : delivery === null ? null : Math.max(0, subtotalPaisa + delivery - discount + tip);
  const totalLabel = total === null ? unknownTotalLabel : formatPaisa(total);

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
      accessibilityLabel={`Bill details. Item total ${formatPaisa(subtotalPaisa)}, ${delivery === null ? 'delivery calculated at checkout' : `delivery ${delivery === 0 ? 'free' : formatPaisa(delivery)}`}${discount > 0 ? `, discount ${formatPaisa(discount)}` : ''}${tip > 0 ? `, rider tip ${formatPaisa(tip)}` : ''}, to pay ${totalLabel}`}
    >
      <Text style={[type.label, { color: colors.text, marginBottom: 4 }]}>Bill details</Text>
      {row('Item total', formatPaisa(subtotalPaisa))}
      {delivery !== null
        ? row(
            'Delivery',
            delivery === 0 ? 'FREE' : formatPaisa(delivery),
            delivery === 0 ? colors.priceSavings : undefined,
          )
        : row('Delivery', 'Calculated at checkout')}
      {deliveryPaisa != null && deliveryHint ? (
        <Text style={[type.caption, { color: colors.textMuted, paddingVertical: 2 }]}>{deliveryHint}</Text>
      ) : null}
      {deliveryPaisa != null && freeDeliveryProgress != null && freeDeliveryProgress < 1 ? (
        <View
          accessibilityRole="progressbar"
          accessibilityLabel="Free delivery progress"
          accessibilityValue={{ min: 0, max: 100, now: Math.round(Math.min(1, Math.max(0, freeDeliveryProgress)) * 100) }}
          style={{ height: 4, borderRadius: 2, backgroundColor: colors.border, marginTop: 4 }}
        >
          <View
            style={{
              width: `${Math.round(Math.min(1, Math.max(0, freeDeliveryProgress)) * 100)}%`,
              height: 4,
              borderRadius: 2,
              backgroundColor: colors.priceSavings,
            }}
          />
        </View>
      ) : null}
      {discount > 0 ? row(discountLabel, `− ${formatPaisa(discount)}`, colors.priceSavings) : null}
      {tip > 0 ? row('Rider tip', formatPaisa(tip)) : null}
      {savingsPaisa > 0 ? row('Savings', `− ${formatPaisa(savingsPaisa)}`, colors.priceSavings) : null}
      <View style={{ height: 1, backgroundColor: colors.border, marginVertical: 6 }} />
      {row('To pay', totalLabel, undefined, true)}
    </View>
  );
}
