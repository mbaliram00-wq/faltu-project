import { registerHooks } from 'node:module';

// The workspace lacks the @faltu/modules export map supplied by the Docker builds.
const callers = ['monolith', 'ws-gateway'].map((app) => new URL(app + '/dist/', import.meta.url).href);
const moduleName = /^@faltu\/modules\/[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (
        error?.code !== 'ERR_UNSUPPORTED_DIR_IMPORT' ||
        !moduleName.test(specifier) ||
        !callers.some((prefix) => context.parentURL?.startsWith(prefix))
      ) {
        throw error;
      }
      return nextResolve(specifier + '/dist/index.js', context);
    }
  },
});
