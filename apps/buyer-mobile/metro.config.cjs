// Monorepo Metro.
// 1. Enable package.json "exports" so workspace subpaths (@faltu/web-tokens/rn) resolve.
// 2. Pin react-dom + react-native-web to THIS app's copies. pnpm hoists a
//    react-dom@19 variant into node_modules/.pnpm/node_modules (from another
//    workspace app), which Expo's internal files would otherwise resolve —
//    giving two React DOMs (React 18 app + React DOM 19) and a blank page.
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.resolver.unstable_enablePackageExports = true;

// pnpm hoists SDK 52 copies of expo-* (from other workspace apps) into
// node_modules/.pnpm/node_modules. Metro's walk-up from expo's symlinked path
// finds those before expo's own sibling links, mixing SDK 52 code into an
// SDK 54 bundle. Resolve these through expo@54 instead.
const fromExpo = (name) =>
  path.dirname(
    require.resolve(`${name}/package.json`, {
      paths: [require.resolve('expo/package.json')],
    }),
  );

const FORCED = {
  react: path.resolve(__dirname, 'node_modules/react'),
  'react-dom': path.resolve(__dirname, 'node_modules/react-dom'),
  'react-native': path.resolve(__dirname, 'node_modules/react-native'),
  'react-native-web': path.resolve(__dirname, 'node_modules/react-native-web'),
  'expo-modules-core': fromExpo('expo-modules-core'),
  'expo-asset': fromExpo('expo-asset'),
  'expo-constants': fromExpo('expo-constants'),
  '@react-navigation/elements': path.dirname(
    require.resolve('@react-navigation/elements/package.json', {
      paths: [require.resolve('@react-navigation/native-stack/package.json')],
    }),
  ),
};

config.resolver.resolveRequest = (context, moduleName, platform) => {
  for (const pkg of Object.keys(FORCED)) {
    // React Native 0.88 has package-export subpaths (for example,
    // react-native/react-private-interface) that are not filesystem paths.
    // Keep those on Metro's package-export resolver instead of path-rewriting.
    if (moduleName === pkg || (pkg !== 'react-native' && moduleName.startsWith(`${pkg}/`))) {
      const sub = moduleName.slice(pkg.length);
      return context.resolveRequest(context, `${FORCED[pkg]}${sub}`, platform);
    }
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
