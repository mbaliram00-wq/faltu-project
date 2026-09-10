/**
 * dependency-cruiser config — architecture fitness functions for buyer-mobile.
 * Enforces module boundaries: domain modules must not cross-import,
 * buyer-mobile must not import backend-only modules.
 */
module.exports = {
  forbidden: [
    {
      name: 'no-cross-module-imports',
      comment: 'Domain modules (packages/modules/*) must not import sibling modules',
      severity: 'error',
      from: { path: 'packages/modules/([^/]+)/src' },
      to: { path: 'packages/modules/((?!\\1)[^/]+)/src' },
    },
    {
      name: 'no-backend-in-mobile',
      comment: 'buyer-mobile must not import backend-only modules (db, server internals)',
      severity: 'error',
      from: { path: 'apps/buyer-mobile/' },
      to: {
        path: [
          'packages/db/',
          'apps/backend/',
        ],
      },
    },
    {
      name: 'mobile-must-use-api-client',
      comment: 'buyer-mobile should use @faltu/api-client for backend calls, not import api-client internals',
      severity: 'warn',
      from: { path: 'apps/buyer-mobile/src/' },
      to: { path: 'packages/api-client/src/', pathNot: 'packages/api-client/src/index\\.ts' },
    },
    {
      name: 'no-circular-dependencies',
      comment: 'No circular imports within buyer-mobile',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
    {
      name: 'state-no-screen-imports',
      comment: 'State contexts must not import screens (clean architecture)',
      severity: 'warn',
      from: { path: 'apps/buyer-mobile/src/state/' },
      to: { path: 'apps/buyer-mobile/src/screens/' },
    },
    {
      name: 'screens-can-import-state',
      comment: 'Screens can import state contexts (allowed direction)',
      severity: 'ignore',
      from: { path: 'apps/buyer-mobile/src/screens/' },
      to: { path: 'apps/buyer-mobile/src/state/' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
  },
};
