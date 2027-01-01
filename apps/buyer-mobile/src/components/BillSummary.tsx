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
import { useLocale } from '../i18n/LocaleProvider';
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
  unknownTotalLabel,
  savingsPaisa = 0,
  deliveryPaisa,
  discountPaisa = 0,
  tipPaisa = 0,
  discountLabel,
  deliveryHint,
  freeDeliveryProgress,
}: BillSummaryProps) {
  const { colors, radius, space } = useTheme();
  const { t } = useLocale();
  const unknownLabel = unknownTotalLabel ?? t('bill.totalNotReady');
  const promolabel = discountLabel ?? t('bill.discount');
  const delivery = deliveryPaisa ?? null;
  const discount = Math.max(0, discountPaisa);
  const tip = Math.max(0, Math.trunc(tipPaisa));
  const total = quotedTotalPaisa !== undefined
    ? quotedTotalPaisa
    : delivery === null ? null : Math.max(0, subtotalPaisa + delivery - discount + tip);
  const totalLabel = total === null ? unknownLabel : formatPaisa(total);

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
      accessibilityLabel={`${t('bill.details')}. ${t('bill.itemTotal')} ${formatPaisa(subtotalPaisa)}, ${t('bill.delivery')} ${delivery === null ? t('bill.calculatedAtCheckout') : delivery === 0 ? t('bill.free') : formatPaisa(delivery)}${discount > 0 ? `, ${promolabel} ${formatPaisa(discount)}` : ''}${tip > 0 ? `, ${t('bill.riderTip')} ${formatPaisa(tip)}` : ''}, ${t('bill.toPay').toLowerCase()} ${totalLabel}`}
    >
      <Text style={[type.label, { color: colors.text, marginBottom: 4 }]}>{t('bill.details')}</Text>
      {row(t('bill.itemTotal'), formatPaisa(subtotalPaisa))}
      {delivery !== null
        ? row(
            t('bill.delivery'),
            delivery === 0 ? t('bill.free') : formatPaisa(delivery),
            delivery === 0 ? colors.priceSavings : undefined,
          )
        : row(t('bill.delivery'), t('bill.calculatedAtCheckout'))}
      {deliveryPaisa != null && deliveryHint ? (
        <Text style={[type.caption, { color: colors.textMuted, paddingVertical: 2 }]}>{deliveryHint}</Text>
      ) : null}
      {deliveryPaisa != null && freeDeliveryProgress != null && freeDeliveryProgress < 1 ? (
        <View
          accessibilityRole="progressbar"
          accessibilityLabel={t('bill.freeDeliveryProgress')}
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
      {discount > 0 ? row(promolabel, `− ${formatPaisa(discount)}`, colors.priceSavings) : null}
      {tip > 0 ? row(t('bill.riderTip'), formatPaisa(tip)) : null}
      {savingsPaisa > 0 ? row(t('bill.savings'), `− ${formatPaisa(savingsPaisa)}`, colors.priceSavings) : null}
      <View style={{ height: 1, backgroundColor: colors.border, marginVertical: 6 }} />
      {row(t('bill.toPay'), totalLabel, undefined, true)}
    </View>
  );
}
