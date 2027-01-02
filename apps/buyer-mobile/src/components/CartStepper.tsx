/**
 * CartStepper — add-to-cart button that morphs into a −qty+ stepper
 * once the product has a cart line. Uses stepperState() from @faltu/buyer-app.
 * Haptic feedback on add/increment/decrement.
 */
import React from 'react';
import { Text, TouchableOpacity, View, StyleSheet, AccessibilityInfo } from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { stepperState } from '@faltu/buyer-app';
import { DISABLED_OPACITY } from '@faltu/web-tokens/rn';
import { useTheme } from '../theme/ThemeProvider';
import { type } from '../theme/type';
import { useLocale } from '../i18n/LocaleProvider';

interface CartStepperProps {
  cartQty: number;
  available?: number | null;
  onAdd: () => void;
  onDec: () => void;
  onInc: () => void;
  disabled?: boolean;
  /** Exact-pin gate: preserve decrement/remove, but prevent new adds/increments. */
  canAdd?: boolean;
  addDisabledReason?: string;
  /**
   * Product identity for the screen-reader label ("Amul Taaza Milk, ₹65,
   * Add to cart"). Without it the button announces a bare "Add to cart",
   * which is meaningless when a screen lists twenty of them.
   */
  productLabel?: string;
  testIds?: { add?: string; inc?: string; dec?: string; qty?: string };
}

/** E2E ids for a product-scoped stepper (`product-<uuid>-add` etc.). */
export function productStepTestIds(productId: string) {
  return {
    add: `product-${productId}-add`,
    inc: `product-${productId}-inc`,
    dec: `product-${productId}-dec`,
    qty: `product-${productId}-qty`,
  };
}

export const CartStepper = React.memo(function CartStepper({
  cartQty,
  available,
  onAdd,
  onDec,
  onInc,
  disabled,
  canAdd = true,
  addDisabledReason,
  productLabel,
  testIds,
}: CartStepperProps) {
  const { colors, radius, space } = useTheme();
  const { t } = useLocale();
  const state = stepperState({ available }, cartQty);
  const prefix = productLabel ? `${productLabel}, ` : '';
  const decDisabled = Boolean(disabled || cartQty <= 0);
  const incDisabled = !state.canInc || Boolean(disabled) || !canAdd;

  const haptic = () => {
    const read = AccessibilityInfo?.isReduceMotionEnabled;
    if (typeof read === 'function') {
      void Promise.resolve(read())
        .then((reduced) => {
          if (!reduced) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        })
        .catch(() => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
    } else {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
  };

  const handleAdd = () => {
    haptic();
    onAdd();
  };

  const handleInc = () => {
    haptic();
    onInc();
  };

  const handleDec = () => {
    haptic();
    onDec();
  };

  if (state.mode === 'add') {
    const addDisabled = Boolean(disabled || !canAdd);
    const fg = addDisabled ? colors.textMuted : colors.textOnAccentPrimary;
    return (
      <TouchableOpacity
        style={[styles.addBtn, { backgroundColor: addDisabled ? colors.bgRaised : colors.accent, borderRadius: radius.sm, paddingHorizontal: space.sm }]}
        activeOpacity={0.7}
        onPress={handleAdd}
        disabled={addDisabled}
        testID={testIds?.add}
        accessibilityRole="button"
        accessibilityLabel={addDisabled && addDisabledReason ? addDisabledReason : productLabel ? `${productLabel}, ${t('cart.addA11y')}` : t('cart.addA11y')}
        accessibilityState={{ disabled: addDisabled }}
      >
        <Feather name="plus" size={14} color={fg}  importantForAccessibility="no" />
        <Text style={[type.label, { color: fg }]}>{t('cart.add')}</Text>
      </TouchableOpacity>
    );
  }

  return (
    <View style={[styles.stepper, disabled && { opacity: DISABLED_OPACITY }]}>
      <TouchableOpacity
        style={[styles.stepBtn, { borderColor: decDisabled ? colors.border : colors.accent, borderRadius: radius.sm }]}
        activeOpacity={0.7}
        onPress={handleDec}
        disabled={decDisabled}
        testID={testIds?.dec}
        accessibilityRole="button"
        accessibilityLabel={prefix + (cartQty === 1 ? t('cart.removeFromCart') : t('cart.decreaseQty'))}
        accessibilityState={{ disabled: decDisabled }}
      >
        <Feather
          name={cartQty === 1 ? 'trash-2' : 'minus'}
          size={14}
          color={decDisabled ? colors.textMuted : cartQty === 1 ? colors.danger : colors.accent}
         importantForAccessibility="no" />
      </TouchableOpacity>

      <Text
        style={[type.bodyStrong, styles.qty, { color: colors.accent }]}
        testID={testIds?.qty}
        accessibilityLabel={t('cart.quantity').replace('{count}', String(state.qty))}
        accessibilityLiveRegion="polite"
      >
        {state.qty}
      </Text>

      <TouchableOpacity
        style={[
          styles.stepBtn,
          { borderColor: state.canInc && !disabled && canAdd ? colors.accent : colors.border, borderRadius: radius.sm },
        ]}
        activeOpacity={0.7}
        onPress={handleInc}
        disabled={incDisabled}
        testID={testIds?.inc}
        accessibilityRole="button"
        accessibilityLabel={prefix + t('cart.increaseQty')}
        accessibilityState={{ disabled: incDisabled }}
      >
        <Feather
          name="plus"
          size={14}
          color={state.canInc && !disabled && canAdd ? colors.accent : colors.textMuted}
         importantForAccessibility="no" />
      </TouchableOpacity>

      {state.caption ? (
        <Text style={[type.caption, styles.caption, { color: colors.statusWarning }]}>
          {state.caption}
        </Text>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 10,
    minHeight: 48,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  stepBtn: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  qty: {
    minWidth: 24,
    textAlign: 'center',
  },
  caption: {
    marginLeft: 4,
  },
});
