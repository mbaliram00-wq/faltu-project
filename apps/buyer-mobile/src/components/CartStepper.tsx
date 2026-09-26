/**
 * CartStepper — add-to-cart button that morphs into a −qty+ stepper
 * once the product has a cart line. Uses stepperState() from @faltu/buyer-app.
 * Haptic feedback on add/increment/decrement.
 */
import React from 'react';
import { Text, TouchableOpacity, View, StyleSheet } from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { stepperState } from '../utils/stepperState';
import { DISABLED_OPACITY } from '@faltu/web-tokens/rn';
import { useTheme } from '../theme/ThemeProvider';
import { type } from '../theme/type';

interface CartStepperProps {
  cartQty: number;
  available?: number | null;
  onAdd: () => void;
  onDec: () => void;
  onInc: () => void;
  disabled?: boolean;
}

export const CartStepper = React.memo(function CartStepper({
  cartQty,
  available,
  onAdd,
  onDec,
  onInc,
  disabled,
}: CartStepperProps) {
  const { colors, radius, space } = useTheme();
  const state = stepperState({ available }, cartQty);

  const handleAdd = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onAdd();
  };

  const handleInc = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onInc();
  };

  const handleDec = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onDec();
  };

  if (state.mode === 'add') {
    const fg = disabled ? colors.textMuted : colors.textOnAccent;
    return (
      <TouchableOpacity
        style={[styles.addBtn, { backgroundColor: disabled ? colors.bgRaised : colors.accent, borderRadius: radius.sm, paddingHorizontal: space.sm }]}
        activeOpacity={0.7}
        onPress={handleAdd}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel="Add to cart"
        accessibilityState={{ disabled }}
      >
        <Feather name="plus" size={14} color={fg} />
        <Text style={[type.label, { color: fg }]}>Add</Text>
      </TouchableOpacity>
    );
  }

  return (
    <View style={[styles.stepper, disabled && { opacity: DISABLED_OPACITY }]}>
      <TouchableOpacity
        style={[styles.stepBtn, { borderColor: colors.accent, borderRadius: radius.sm }]}
        activeOpacity={0.7}
        onPress={handleDec}
        accessibilityRole="button"
        accessibilityLabel={cartQty === 1 ? 'Remove from cart' : 'Decrease quantity'}
      >
        <Feather
          name={cartQty === 1 ? 'trash-2' : 'minus'}
          size={14}
          color={cartQty === 1 ? colors.danger : colors.accent}
        />
      </TouchableOpacity>

      <Text
        style={[type.bodyStrong, styles.qty, { color: colors.accent }]}
        accessibilityLabel={`Quantity ${state.qty}`}
        accessibilityLiveRegion="polite"
      >
        {state.qty}
      </Text>

      <TouchableOpacity
        style={[
          styles.stepBtn,
          { borderColor: state.canInc ? colors.accent : colors.border, borderRadius: radius.sm },
        ]}
        activeOpacity={0.7}
        onPress={handleInc}
        disabled={!state.canInc}
        accessibilityRole="button"
        accessibilityLabel="Increase quantity"
        accessibilityState={{ disabled: !state.canInc }}
      >
        <Feather
          name="plus"
          size={14}
          color={state.canInc ? colors.accent : colors.textMuted}
        />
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
    minHeight: 44,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  stepBtn: {
    width: 44,
    height: 44,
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
