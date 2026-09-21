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

const FORCED = {
  'react-dom': path.resolve(__dirname, 'node_modules/react-dom'),
  'react-native-web': path.resolve(__dirname, 'node_modules/react-native-web'),
};

config.resolver.resolveRequest = (context, moduleName, platform) => {
  for (const pkg of Object.keys(FORCED)) {
    if (moduleName === pkg || moduleName.startsWith(`${pkg}/`)) {
      const sub = moduleName.slice(pkg.length);
      return context.resolveRequest(context, `${FORCED[pkg]}${sub}`, platform);
    }
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
