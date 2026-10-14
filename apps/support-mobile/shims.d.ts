// react-native, @expo/vector-icons and expo ship real, complete type
// definitions. Do not re-declare those modules here: a stubbed
// `declare module` shadows the real typings and silently narrows props
// (e.g. no Dimensions, no KeyboardAvoidingView, no testID, no Ionicons).

declare const process: { env?: Record<string, string | undefined> };
declare const __DEV__: boolean;
