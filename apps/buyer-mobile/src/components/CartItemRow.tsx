/**
 * CartItemRow — bespoke cart line: image, name, pack/variant, unit price,
 * line total, stepper. An out-of-stock line swaps the stepper for a one-tap
 * Remove so the block can be cleared without tapping − three times.
 */
import React from 'react';
import { Image } from 'expo-image';
import { Text, View, TouchableOpacity } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { CartStepper } from './CartStepper';
import { formatPaisa } from './PriceText';
import { apiBaseUrl } from '../config/apiBaseUrl';
import { isPlaceholderImage, mediaTint } from '../utils/mediaTint';

export interface CartLine {
  productId: string;
  storeId?: string;
  name?: string;
  pricePaisa?: number;
  unitPricePaisa?: number;
  quantity?: number;
  imageUrl?: string | null;
  weight?: string | null;
  available?: number | null;
  customizations?: { name: string; value: string; pricePaisa?: number }[] | null;
}

interface CartItemRowProps {
  item: CartLine;
  onInc: () => void;
  onDec: () => void;
  onPress?: () => void;
  /** One-tap removal — used for out-of-stock lines (and by swipe/undo actions). */
  onRemove?: () => void;
}

export function CartItemRow({ item, onInc, onDec, onPress, onRemove }: CartItemRowProps) {
  const { colors, radius, space, isDark } = useTheme();
  const unitPaisa = item.unitPricePaisa ?? item.pricePaisa ?? 0;
  const qty = item.quantity ?? 0;
  // Priced add-ons ride on the line (order-side fold) — per-portion extra.
  const addonPaisa = (item.customizations ?? []).reduce((s, c) => s + Math.round(c.pricePaisa ?? 0), 0);
  const linePaisa = unitPaisa + addonPaisa;
  const name = item.name ?? `Item ${String(item.productId).slice(0, 8)}`;
  const outOfStock = item.available === 0;
  const mods = (item.customizations ?? [])
    .map((c) => {
      const label = c.value ? (c.name ? `${c.name}: ${c.value}` : c.value) : c.name;
      return c.pricePaisa ? `${label} +${formatPaisa(c.pricePaisa)}` : label;
    })
    .filter(Boolean)
    .join(', ');
  const label = `${name}${item.weight ? `, ${item.weight}` : ''}${mods ? `, ${mods}` : ''}, quantity ${qty}, ${formatPaisa(linePaisa * qty)}${outOfStock ? ', out of stock' : ''}`;

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={onPress ? 0.8 : 1}
      disabled={!onPress}
      testID="cart-item"
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm }}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={label}
    >
      {!isPlaceholderImage(item.imageUrl) ? (
        <Image
          source={{ uri: apiBaseUrl() + item.imageUrl }}
          style={{ width: 64, height: 64, borderRadius: radius.md, backgroundColor: colors.skeletonBase }}
          contentFit="cover"
          transition={200}
        />
      ) : (
        <View
          style={{
            width: 64,
            height: 64,
            borderRadius: radius.md,
            backgroundColor: mediaTint(name, isDark),
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text style={[type.title, { color: colors.textMuted }]}>{name.slice(0, 1)}</Text>
        </View>
      )}

      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[type.label, { color: colors.text }]} numberOfLines={2}>{name}</Text>
        {item.weight ? <Text style={[type.caption, { color: colors.textMuted }]}>{item.weight}</Text> : null}
        {mods ? (
          <Text style={[type.caption, { color: colors.textMuted }]} numberOfLines={2}>
            {mods}
          </Text>
        ) : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text style={[type.caption, { color: colors.textMuted }]}>{formatPaisa(unitPaisa)} × {qty}</Text>
          <Text style={[type.bodyStrong, { color: colors.price }]}>{formatPaisa(linePaisa * qty)}</Text>
        </View>
        {outOfStock ? (
          <Text
            style={[type.caption, { color: colors.statusError }]}
            accessibilityRole="alert"
            testID="cart-item-oos"
          >
            Out of stock — remove to continue
          </Text>
        ) : null}
      </View>

      {outOfStock ? (
        <TouchableOpacity
          onPress={onRemove}
          disabled={!onRemove}
          testID="cart-item-remove"
          accessibilityRole="button"
          accessibilityLabel={`Remove ${name} from cart`}
          style={{
            minHeight: MIN_TAP_TARGET,
            paddingHorizontal: space.sm,
            justifyContent: 'center',
            borderWidth: 1,
            borderColor: colors.danger,
            borderRadius: radius.sm,
          }}
        >
          <Text style={[type.label, { color: colors.danger }]}>Remove</Text>
        </TouchableOpacity>
      ) : (
        <CartStepper
          cartQty={qty}
          available={item.available ?? undefined}
          onAdd={onInc}
          onDec={onDec}
          onInc={onInc}
          productLabel={`${name}, ${formatPaisa(unitPaisa)}`}
          testIds={{ add: 'cart-item-add', inc: 'cart-item-inc', dec: 'cart-item-dec', qty: 'cart-item-qty' }}
        />
      )}
    </TouchableOpacity>
  );
}
