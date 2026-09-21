import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { HomeScreen } from '../screens/HomeScreen';
import { SearchScreen } from '../screens/SearchScreen';
import { OrdersScreen } from '../screens/OrdersScreen';
import { ProfileScreen } from '../screens/ProfileScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { RestaurantDetailScreen } from '../screens/RestaurantDetailScreen';
import { CategoryGridScreen } from '../screens/CategoryGridScreen';
import { ProductDetailScreen } from '../screens/ProductDetailScreen';
import { AddressPickerScreen } from '../screens/AddressPickerScreen';
import { OrderDetailScreen } from '../screens/OrderDetailScreen';
import { NotificationsScreen } from '../screens/NotificationsScreen';

const Stack = createNativeStackNavigator();
const opts = { headerShown: false };

export function HomeStack() {
  return (
    <Stack.Navigator screenOptions={opts}>
      <Stack.Screen name="homeMain" component={HomeScreen} />
      <Stack.Screen name="restaurant" component={RestaurantDetailScreen} />
      <Stack.Screen name="productDetail" component={ProductDetailScreen} />
      <Stack.Screen name="categories" component={CategoryGridScreen} />
      <Stack.Screen name="addressPicker" component={AddressPickerScreen} />
    </Stack.Navigator>
  );
}

export function SearchStack() {
  return (
    <Stack.Navigator screenOptions={opts}>
      <Stack.Screen name="searchMain" component={SearchScreen} />
      <Stack.Screen name="productDetail" component={ProductDetailScreen} />
      <Stack.Screen name="restaurant" component={RestaurantDetailScreen} />
    </Stack.Navigator>
  );
}

export function OrdersStack() {
  return (
    <Stack.Navigator screenOptions={opts}>
      <Stack.Screen name="ordersMain" component={OrdersScreen} />
      <Stack.Screen name="orderDetail" component={OrderDetailScreen} />
    </Stack.Navigator>
  );
}

export function ProfileStack() {
  return (
    <Stack.Navigator screenOptions={opts}>
      <Stack.Screen name="profileMain" component={ProfileScreen} />
      <Stack.Screen name="addressPicker" component={AddressPickerScreen} />
      <Stack.Screen name="notifications" component={NotificationsScreen} />
      <Stack.Screen name="settings" component={SettingsScreen} />
    </Stack.Navigator>
  );
}
