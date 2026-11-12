// Source-reading dark-store tests import node: modules; the app build itself
// stays vite/client-only — declared here to keep DOM typings primary.
declare module 'node:fs';
declare module 'node:fs/promises';
declare module 'node:path';
declare const process: { cwd(): string };
