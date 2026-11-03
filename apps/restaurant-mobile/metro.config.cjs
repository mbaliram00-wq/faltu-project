// Monorepo Metro for pnpm. Expo's symlinked dirs walk up to hoisted SDK
// copies from other workspace apps; pin react/react-native/expo-* to THIS
// app's copies (same approach as kitchen-mobile / buyer-mobile).
// .cjs, not .js: package.json is `"type": "module"`.
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.resolver.unstable_enablePackageExports = true;

const fromExpo = (name) =>
  path.dirname(
    require.resolve(`${name}/package.json`, {
      paths: [require.resolve('expo/package.json')],
    }),
  );

const FORCED = {
  react: path.resolve(__dirname, 'node_modules/react'),
  'react-native': path.resolve(__dirname, 'node_modules/react-native'),
  'expo-modules-core': fromExpo('expo-modules-core'),
  'expo-asset': fromExpo('expo-asset'),
  'expo-constants': fromExpo('expo-constants'),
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
