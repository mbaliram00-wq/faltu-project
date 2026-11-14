/**
 * Expo config (was app.json). Converted to dynamic config so the Google Maps
 * Android key for the live rider map (react-native-maps) can come from the
 * environment at `expo prebuild` time instead of being committed.
 *
 * Key is consumed client-side only at build time — EXPO_PUBLIC_ vars are
 * inlined by the Expo CLI; the monolith never needs it.
 */
export default {
  expo: {
    name: 'Faltu Buyer',
    extra: {
      eas: {
        projectId: '5d7998f3-8432-4ef0-a050-cb6fd2141a6b',
      },
    },
    slug: 'faltu-buyer',
    version: '0.1.0',
    orientation: 'default',
    userInterfaceStyle: 'automatic',
    platforms: ['ios', 'android', 'web'],
    scheme: 'faltu',
    ios: {
      supportsTablet: true,
      bundleIdentifier: 'app.faltu.buyer',
      buildNumber: '1',
      associatedDomains: ['applinks:faltu.com', 'applinks:www.faltu.com'],
      infoPlist: {
        UIBackgroundModes: ['remote-notification'],
        NSLocationWhenInUseUsageDescription: 'Faltu uses your location to show nearby stores and delivery times.',
        NSFaceIDUsageDescription: 'Faltu uses Face ID to confirm checkout.',
      },
    },
    android: {
      softwareKeyboardLayoutMode: 'resize',
      package: 'app.faltu.buyer',
      permissions: ['RECEIVE_BOOT_COMPLETED', 'VIBRATE', 'RECORD_AUDIO'],
      useNextNotificationsApi: true,
      // Live rider map (buyer tracking screen). Blank key = app builds and runs,
      // but in-app tiles stay blank; "Open in Maps" remains the fallback.
      config: {
        googleMaps: {
          apiKey: process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY ?? '',
        },
      },
      intentFilters: [
        {
          action: 'VIEW',
          autoVerify: true,
          data: [
            { scheme: 'https', host: 'faltu.com' },
            { scheme: 'https', host: 'www.faltu.com' },
          ],
          category: ['BROWSABLE', 'DEFAULT'],
        },
      ],
    },
    plugins: [
      'expo-system-ui',
      [
        'expo-location',
        {
          locationWhenInUsePermission: 'Faltu uses your location to show nearby stores and delivery times.',
        },
      ],
      [
        'expo-speech-recognition',
        {
          microphonePermission: 'Faltu uses your microphone so you can search by voice.',
          speechRecognitionPermission: 'Faltu uses speech recognition to turn your voice into search text.',
        },
      ],
      [
        'expo-local-authentication',
        {
          faceIDPermission: 'Faltu uses Face ID to confirm checkout.',
        },
      ],
      'expo-secure-store',
      [
        'expo-notifications',
        {
          icon: './assets/icon.png',
          color: '#0f766e',
          sounds: [],
        },
      ],
      [
        'expo-updates',
        {
          url: 'https://u.expo.dev/faltu-buyer',
          username: 'faltu',
        },
      ],
      [
        '@sentry/react-native/expo',
        {
          dsn: 'https://examplePublicKey@o0.ingest.sentry.io/0',
          environment: 'production',
          enableAutoSessionTracking: true,
        },
      ],
    ],
  },
};
