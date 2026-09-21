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
  const { colors } = useTheme();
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
    return (
      <TouchableOpacity
        style={[styles.addBtn, { backgroundColor: disabled ? colors.bgRaised : colors.accent }]}
        activeOpacity={0.7}
        onPress={handleAdd}
        disabled={disabled}
        accessibilityLabel="Add to cart"
        accessibilityState={{ disabled }}
      >
        <Feather name="plus" size={14} color={colors.surface} />
        <Text style={[styles.addBtnText, { color: colors.surface }]}>Add</Text>
      </TouchableOpacity>
    );
  }

  return (
    <View style={[styles.stepper, disabled && { opacity: DISABLED_OPACITY }]}>
      <TouchableOpacity
        style={[styles.stepBtn, { borderColor: colors.accent }]}
        activeOpacity={0.7}
        onPress={handleDec}
        accessibilityLabel="Decrease quantity"
      >
        <Feather
          name={cartQty === 1 ? 'trash-2' : 'minus'}
          size={14}
          color={cartQty === 1 ? colors.danger : colors.accent}
        />
      </TouchableOpacity>

      <Text style={[styles.qty, { color: colors.accent }]}>{state.qty}</Text>

      <TouchableOpacity
        style={[
          styles.stepBtn,
          { borderColor: state.canInc ? colors.accent : colors.border },
        ]}
        activeOpacity={0.7}
        onPress={handleInc}
        disabled={!state.canInc}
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
        <Text style={[styles.caption, { color: colors.statusWarning }]}>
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
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 8,
    minHeight: 44,
  },
  addBtnText: {
    fontWeight: '600',
    fontSize: 13,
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
    borderRadius: 8,
    borderWidth: 1,
  },
  qty: {
    fontWeight: '600',
    fontSize: 14,
    minWidth: 24,
    textAlign: 'center',
  },
  caption: {
    fontSize: 10,
    marginLeft: 4,
  },
});
