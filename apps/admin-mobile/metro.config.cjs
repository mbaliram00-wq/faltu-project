// Monorepo Metro: resolve workspace package exports and keep one native runtime.
// .cjs is required because this app package is type=module but Metro config
// uses CommonJS require().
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
config.resolver.unstable_enablePackageExports = true;

// Workspace packages consume React/React Native as peer dependencies.
// Resolve those peers to this app's SDK 58 runtime, not another workspace app.
const projectModules = path.resolve(projectRoot, 'node_modules');
const SINGLETON_MODULES = new Set([
  'react',
  'react-native',
  'react-dom',
  'react/jsx-runtime',
  'react/jsx-dev-runtime',
]);
const prevResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (SINGLETON_MODULES.has(moduleName)) {
    return context.resolveRequest(context, path.join(projectModules, moduleName), platform);
  }
  return (prevResolveRequest ?? context.resolveRequest)(context, moduleName, platform);
};

module.exports = config;
