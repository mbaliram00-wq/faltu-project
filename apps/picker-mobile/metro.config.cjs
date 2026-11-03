// Monorepo Metro: watch workspace packages for @faltu/api-client.
//
// .cjs, not .js: package.json is `"type": "module"`, so a `.js` config is
// parsed as ESM and its `require` calls throw before Expo can start.
//
// `disableHierarchicalLookup` is deliberately NOT set: with pnpm's isolated
// node_modules, a package's own transitive deps live under
// `node_modules/.pnpm/<pkg>@<ver>/node_modules/`, and disabling the
// node_modules walk makes Metro unable to resolve them.
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);
config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];

// Workspace packages expose subpaths via `exports` (e.g.
// `@faltu/web-tokens/rn` → `./dist/rn-hook.js`). Without this Metro resolves
// the literal path `node_modules/@faltu/web-tokens/rn` and fails.
config.resolver.unstable_enablePackageExports = true;

// Workspace packages ship their own `react`/`react-native` devDeps for tsc
// (web-tokens pins RN 0.76.9). Metro would resolve THAT copy from inside the
// package and bundle two React Native runtimes — the app then crashes with
// missing TurboModules in Expo Go. Force every bare 'react'/'react-native'
// request to this app's node_modules so the bundle has exactly one copy.
const projectModules = path.resolve(projectRoot, 'node_modules');
const SINGLETON_MODULES = new Set(['react', 'react-native', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'react-native/Libraries/Utilities/useColorScheme']);
const prevResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (SINGLETON_MODULES.has(moduleName)) {
    return context.resolveRequest(context, path.join(projectModules, moduleName), platform);
  }
  return (prevResolveRequest ?? context.resolveRequest)(context, moduleName, platform);
};

module.exports = config;
