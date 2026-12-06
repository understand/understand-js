import understand from './Understand';

const {
  init,
  catchErrors,
  patchConsoleLogs,
  logError,
  logMessage,
  withContext,
  close,
  checkInitialized
} = understand;

export {
  init,
  catchErrors,
  patchConsoleLogs,
  logError,
  logMessage,
  withContext,
  close,
  checkInitialized
};

export { SDK_NAME, SDK_VERSION } from './version';

// `import Understand from '@understand/understand-js'` (what the docs and the type
// definitions use) compiles to `require(...).default` in TypeScript projects that
// output CommonJS, e.g. NestJS. Without a default export that was undefined.
export default understand;
