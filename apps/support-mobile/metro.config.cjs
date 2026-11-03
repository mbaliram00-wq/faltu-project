// Monorepo Metro: watch workspace packages for @faltu/api-client
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);
config.resolver.unstable_enablePackageExports = true;
config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];

// Pin react/react-native to THIS app's copies. pnpm hoists variants into
// node_modules/.pnpm/node_modules which Metro can resolve instead — two
// AppRegistry instances, blank screen.
const FORCED = {
  react: path.resolve(projectRoot, 'node_modules/react'),
  'react-native': path.resolve(projectRoot, 'node_modules/react-native'),
  'expo-modules-core': path.dirname(
    require.resolve('expo-modules-core/package.json', {
      paths: [require.resolve('expo/package.json')],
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
