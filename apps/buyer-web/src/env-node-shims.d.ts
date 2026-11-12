// Source-reading tests use node: modules inside src; the app build itself does
// not consume node APIs (vite/client only). Declared here to keep DOM Timer sane.
declare module 'node:fs';
declare module 'node:url';
declare module 'node:path';
