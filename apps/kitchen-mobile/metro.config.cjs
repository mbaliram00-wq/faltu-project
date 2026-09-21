// Monorepo Metro: watch workspace packages for @faltu/api-client.
//
// .cjs, not .js: package.json is `"type": "module"`, so a `.js` config is
// parsed as ESM and its `require` calls throw before Expo can start.
//
// `disableHierarchicalLookup` is deliberately NOT set: with pnpm's isolated
// node_modules, a package's own transitive deps live under
// `node_modules/.pnpm/<pkg>@<ver>/node_modules/`, and disabling the
// node_modules walk makes Metro unable to resolve them (e.g.
// `expo-modules-core` from inside `expo`).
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

module.exports = config;
