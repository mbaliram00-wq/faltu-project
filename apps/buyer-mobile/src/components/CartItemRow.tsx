/**
 * CartItemRow — bespoke cart line: image, name, unit price, line total, stepper.
 */
import React from 'react';
import { Image } from 'expo-image';
import { Text, View, TouchableOpacity } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { type } from '../theme/type';
import { CartStepper } from './CartStepper';
import { formatPaisa } from './PriceText';
import { apiBaseUrl } from '../config/apiBaseUrl';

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
}

interface CartItemRowProps {
  item: CartLine;
  onInc: () => void;
  onDec: () => void;
  onPress?: () => void;
}

export function CartItemRow({ item, onInc, onDec, onPress }: CartItemRowProps) {
  const { colors, radius, space } = useTheme();
  const unitPaisa = item.unitPricePaisa ?? item.pricePaisa ?? 0;
  const qty = item.quantity ?? 0;
  const name = item.name ?? `Item ${String(item.productId).slice(0, 8)}`;

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={onPress ? 0.8 : 1}
      disabled={!onPress}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm }}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={`${name}, ${qty} in cart, ${formatPaisa(unitPaisa * qty)}`}
    >
      {item.imageUrl ? (
        <Image
          source={{ uri: apiBaseUrl() + item.imageUrl }}
          style={{ width: 64, height: 64, borderRadius: radius.md, backgroundColor: colors.skeletonBase }}
          contentFit="cover"
          transition={200}
        />
      ) : (
        <View style={{ width: 64, height: 64, borderRadius: radius.md, backgroundColor: colors.surfaceLow, alignItems: 'center', justifyContent: 'center' }}>
          <Feather name="image" size={18} color={colors.textDisabled} />
        </View>
      )}

      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[type.label, { color: colors.text }]} numberOfLines={2}>{name}</Text>
        {item.weight ? <Text style={[type.caption, { color: colors.textMuted }]}>{item.weight}</Text> : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text style={[type.caption, { color: colors.textMuted }]}>{formatPaisa(unitPaisa)} × {qty}</Text>
          <Text style={[type.bodyStrong, { color: colors.price }]}>{formatPaisa(unitPaisa * qty)}</Text>
        </View>
      </View>

      <CartStepper cartQty={qty} available={item.available ?? undefined} onAdd={onInc} onDec={onDec} onInc={onInc} />
    </TouchableOpacity>
  );
}
