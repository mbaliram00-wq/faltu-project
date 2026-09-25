// Monorepo Metro.
// 1. Enable package.json "exports" so workspace subpaths (@faltu/web-tokens/rn) resolve.
// 2. Pin react, react-dom, react-native and react-native-web to THIS app's
//    copies. Metro walks up node_modules into the workspace root, where other
//    apps' hoisted copies live (react 18, react-native 0.76, react-dom 19).
//    A bundle that mixes two React Native registries registers zero callable
//    modules ("n = 0") and renders a blank screen.
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.resolver.unstable_enablePackageExports = true;

const FORCED = {
  react: path.resolve(__dirname, 'node_modules/react'),
  'react-dom': path.resolve(__dirname, 'node_modules/react-dom'),
  'react-native': path.resolve(__dirname, 'node_modules/react-native'),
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
