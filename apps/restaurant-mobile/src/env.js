// Plain JS on purpose: Expo's babel env inliner rewrites the exact static member
// path `process.env.EXPO_PUBLIC_*` into a literal at bundle time. Any TS cast,
// non-null assertion, or optional chaining around it breaks the match (the
// release bundle keeps falling back to localhost). Types live in env.d.ts.
export const EXPO_PUBLIC_API_URL = process.env.EXPO_PUBLIC_API_URL;
export const EXPO_PUBLIC_WS_URL = process.env.EXPO_PUBLIC_WS_URL;
