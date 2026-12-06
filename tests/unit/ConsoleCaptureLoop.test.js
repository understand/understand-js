/* eslint-disable no-console */
import mock from 'xhr-mock';
import Understand from 'applicationRoot/Understand';

// Regression: with console capture enabled, a failed send was logged through
// console.error by the SDK's own Logger, which the console hook captured as a new
// event, which failed again... an endless send loop that froze the host app.

const flush = () => new Promise(resolve => setTimeout(resolve, 50));

describe('console capture with failing transport', () => {
  let requests;
  let originalConsole;

  beforeEach(() => {
    originalConsole = {
      log: console.log,
      warn: console.warn,
      info: console.info,
      debug: console.debug,
      error: console.error
    };

    // silence output, but keep them as plain functions so the SDK can patch them
    console.log = () => {};
    console.warn = () => {};
    console.info = () => {};
    console.debug = () => {};
    console.error = () => {};

    requests = 0;
    mock.setup();
    mock.post(/.*/, (req, res) => {
      requests++;
      return res.status(500).body('{"status":false}');
    });
  });

  afterEach(() => {
    mock.teardown();
    Object.assign(console, originalConsole);
  });

  test('a failed send does not trigger another send (patchConsoleLogs)', async () => {
    Understand.init({ env: 'testing', token: 'abc', disableSourceMaps: true });
    Understand.patchConsoleLogs({
      enableConsoleLog: false,
      enableConsoleWarn: true,
      enableConsoleInfo: false,
      enableConsoleDebug: false,
      enableConsoleError: true
    });

    console.error('boom');

    for (let i = 0; i < 10; i++) {
      await flush();
    }

    expect(requests).toBe(1);
  });

  test('a failed send does not trigger another send (catchErrors console hook)', async () => {
    Understand.init({ env: 'testing', token: 'abc', disableSourceMaps: true });
    Understand.catchErrors({
      enableWindowError: false,
      enableUnhandledRejection: false,
      enableConsoleError: true
    });

    console.error('boom');

    for (let i = 0; i < 10; i++) {
      await flush();
    }

    expect(requests).toBe(1);
  });

  test('third-party code logging our failed request does not loop', async () => {
    mock.teardown();
    mock.setup();
    mock.post(/.*/, (req, res) => {
      requests++;
      // e.g. an HTTP wrapper or dev overlay reporting the failed request
      console.error('Request failed: POST ' + req.url());
      return res.status(500).body('{"status":false}');
    });

    Understand.init({ env: 'testing', token: 'abc', disableSourceMaps: true });
    Understand.patchConsoleLogs({
      enableConsoleLog: false,
      enableConsoleWarn: false,
      enableConsoleInfo: false,
      enableConsoleDebug: false,
      enableConsoleError: true
    });

    console.error('boom');

    for (let i = 0; i < 6; i++) {
      await flush();
    }

    // a short burst can get through before the first failure is recorded,
    // after that the backoff stops the loop: no further requests are made
    const afterBurst = requests;

    for (let i = 0; i < 6; i++) {
      await flush();
    }

    expect(afterBurst).toBeLessThan(15);
    expect(requests).toBe(afterBurst);
  });

  test('user console.error calls are still captured', async () => {
    mock.teardown();
    mock.setup();
    mock.post(/.*/, (req, res) => {
      requests++;
      return res.status(200).body('{"count":1,"status":true}');
    });

    Understand.init({ env: 'testing', token: 'abc', disableSourceMaps: true });
    Understand.patchConsoleLogs({
      enableConsoleLog: false,
      enableConsoleWarn: false,
      enableConsoleInfo: false,
      enableConsoleDebug: false,
      enableConsoleError: true
    });

    console.error('first');
    await flush();
    console.error('second');

    for (let i = 0; i < 10; i++) {
      await flush();
    }

    expect(requests).toBe(2);
  });
});
