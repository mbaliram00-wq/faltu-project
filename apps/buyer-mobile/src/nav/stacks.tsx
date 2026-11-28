import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { HomeScreen } from '../screens/HomeScreen';
import { SearchScreen } from '../screens/SearchScreen';
import { OrdersScreen } from '../screens/OrdersScreen';
import { ProfileScreen } from '../screens/ProfileScreen';
import { EditProfileScreen } from '../screens/EditProfileScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { NotificationSettingsScreen } from '../screens/NotificationSettingsScreen';
import { RestaurantDetailScreen } from '../screens/RestaurantDetailScreen';
import { StoreDetailScreen } from '../screens/StoreDetailScreen';
import { CategoryGridScreen } from '../screens/CategoryGridScreen';
import { ProductDetailScreen } from '../screens/ProductDetailScreen';
import { AddressPickerScreen } from '../screens/AddressPickerScreen';
import { OrderDetailScreen } from '../screens/OrderDetailScreen';
import { NotificationsScreen } from '../screens/NotificationsScreen';
import { CartScreen } from '../screens/CartScreen';
import { AuthScreen } from '../screens/AuthScreen';
import { CheckoutScreen } from '../screens/CheckoutScreen';
import { OrderSuccessScreen } from '../screens/OrderSuccessScreen';
import { OrderTrackingScreen } from '../screens/OrderTrackingScreen';
import { OffersScreen } from '../screens/OffersScreen';
import { FavoritesScreen } from '../screens/FavoritesScreen';
import { ReturnsScreen } from '../screens/ReturnsScreen';
import { HelpScreen } from '../screens/HelpScreen';
import { PrivacyScreen } from '../screens/PrivacyScreen';

const Stack = createNativeStackNavigator();
const opts = { headerShown: false };

export function HomeStack() {
  return (
    <Stack.Navigator screenOptions={opts}>
      <Stack.Screen name="homeMain" component={HomeScreen} />
      <Stack.Screen name="restaurant" component={RestaurantDetailScreen} />
      <Stack.Screen name="storeDetail" component={StoreDetailScreen} />
      <Stack.Screen name="productDetail" component={ProductDetailScreen} />
      <Stack.Screen name="categories" component={CategoryGridScreen} />
      <Stack.Screen name="addressPicker" component={AddressPickerScreen} />
      <Stack.Screen name="offers" component={OffersScreen} />
      <Stack.Screen name="notifications" component={NotificationsScreen} />
    </Stack.Navigator>
  );
}

export function SearchStack() {
  return (
    <Stack.Navigator screenOptions={opts}>
      <Stack.Screen name="searchMain" component={SearchScreen} />
      <Stack.Screen name="productDetail" component={ProductDetailScreen} />
      <Stack.Screen name="restaurant" component={RestaurantDetailScreen} />
      <Stack.Screen name="storeDetail" component={StoreDetailScreen} />
      <Stack.Screen name="addressPicker" component={AddressPickerScreen} />
    </Stack.Navigator>
  );
}

export function CartStack() {
  return (
    <Stack.Navigator screenOptions={opts}>
      <Stack.Screen name="cartMain" component={CartScreen} />
      <Stack.Screen name="auth" component={AuthScreen} />
      <Stack.Screen name="checkout" component={CheckoutScreen} />
      <Stack.Screen name="productDetail" component={ProductDetailScreen} />
      <Stack.Screen name="addressPicker" component={AddressPickerScreen} />
      <Stack.Screen name="orderSuccess" component={OrderSuccessScreen} />
      <Stack.Screen name="offers" component={OffersScreen} />
    </Stack.Navigator>
  );
}

export function OrdersStack() {
  return (
    <Stack.Navigator screenOptions={opts}>
      <Stack.Screen name="ordersMain" component={OrdersScreen} />
      <Stack.Screen name="orderDetail" component={OrderDetailScreen} />
      <Stack.Screen name="orderTracking" component={OrderTrackingScreen} />
      <Stack.Screen name="returns" component={ReturnsScreen} />
    </Stack.Navigator>
  );
}

export function ProfileStack() {
  return (
    <Stack.Navigator screenOptions={opts}>
      <Stack.Screen name="profileMain" component={ProfileScreen} />
      <Stack.Screen name="editProfile" component={EditProfileScreen} />
      <Stack.Screen name="addressPicker" component={AddressPickerScreen} />
      <Stack.Screen name="notifications" component={NotificationsScreen} />
      <Stack.Screen name="settings" component={SettingsScreen} />
      <Stack.Screen name="notificationSettings" component={NotificationSettingsScreen} />
      <Stack.Screen name="favorites" component={FavoritesScreen} />
      <Stack.Screen name="productDetail" component={ProductDetailScreen} />
      <Stack.Screen name="offers" component={OffersScreen} />
      <Stack.Screen name="returns" component={ReturnsScreen} />
      <Stack.Screen name="help" component={HelpScreen} />
      <Stack.Screen name="privacy" component={PrivacyScreen} />
    </Stack.Navigator>
  );
}
