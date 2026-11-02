// Expo's Node-style env substitutions are typed here because this app's tsconfig
// intentionally limits ambient types to React. All React Native and Expo module
// types come from the installed SDK packages.
declare const process: { env?: Record<string, string | undefined> };
