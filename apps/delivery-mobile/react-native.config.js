/**
 * pnpm workaround: expo-modules-autolinking's react-native-config loader uses
 * `require-from-string`, which does not resolve pnpm's symlinked store layout,
 * so `expo`'s own react-native.config.js silently fails to load and the
 * resolver falls back to the gradle namespace (`expo.core.ExpoModulesPackage`)
 * instead of the real class (`expo.modules.ExpoModulesPackage`) — breaking
 * `:app:compileDebugJavaWithJavac`. Pin the correct import path here.
 */
module.exports = {
  dependencies: {
    expo: {
      platforms: {
        android: {
          packageImportPath: 'import expo.modules.ExpoModulesPackage;',
        },
      },
    },
  },
};
