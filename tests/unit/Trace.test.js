import Context from '../../src/Context';
import Understand from '../../src/Understand';
import { generateId, matchesHost, parseTraceparent } from '../../src/Trace';

const TRACE_ID = '4bf92f3577b34da6a3ce929d0e0e4736';
const SPAN_ID = '00f067aa0ba902b7';
const TRACEPARENT = `00-${TRACE_ID}-${SPAN_ID}-01`;

describe('Trace', () => {
  test('ids are hex and never look like a card number', () => {
    for (let i = 0; i < 20000; i++) {
      const id = generateId(16);

      if (!/^[0-9a-f]{32}$/.test(id) || /\d{13}/.test(id)) {
        throw new Error('Invalid id ' + id);
      }
    }
  });

  test('it rejects invalid traceparent values', () => {
    expect(parseTraceparent(TRACEPARENT)).toEqual({
      trace_id: TRACE_ID,
      span_id: SPAN_ID
    });

    [
      null,
      undefined,
      '',
      'abc',
      {},
      `ff-${TRACE_ID}-${SPAN_ID}-01`,
      `00-${'0'.repeat(32)}-${SPAN_ID}-01`,
      `${TRACEPARENT}-extra`
    ].forEach(value => expect(parseTraceparent(value)).toBeNull());
  });

  test('it matches hosts', () => {
    const hosts = ['api.example.com', '*.internal.test', 'localhost:8000', ''];

    expect(matchesHost('https://api.example.com/a', hosts)).toBe(true);
    expect(matchesHost('https://a.internal.test/a', hosts)).toBe(true);
    expect(matchesHost('http://localhost:8000/a', hosts)).toBe(true);
    expect(matchesHost('http://localhost:9000/a', hosts)).toBe(false);
    expect(matchesHost('https://evilinternal.test/a', hosts)).toBe(false);
    expect(matchesHost('https://api.example.com.evil.test', hosts)).toBe(false);
    // relative urls belong to the page (http://localhost in these tests)
    expect(matchesHost('/orders', ['localhost'])).toBe(true);
    expect(matchesHost('/orders', hosts)).toBe(false);
  });
});

describe('Trace context', () => {
  test('all events of a page share one trace', () => {
    const context = new Context();
    const first = context.applyToEvent({});
    const second = context.applyToEvent({});

    expect(first.trace_id).toMatch(/^[0-9a-f]{32}$/);
    expect(second.trace_id).toBe(first.trace_id);
    expect(second.span_id).toBe(first.span_id);
    expect(first).not.toHaveProperty('parent_span_id');
  });

  test('a page continues the trace of the server that rendered it', () => {
    const context = new Context({
      trace_id: TRACE_ID,
      parent_span_id: SPAN_ID
    });
    const event = context.applyToEvent({});

    expect(event.trace_id).toBe(TRACE_ID);
    expect(event.parent_span_id).toBe(SPAN_ID);
    expect(context.getTraceparent()).toBe(`00-${TRACE_ID}-${event.span_id}-01`);
  });

  test('it can continue, restart and clear a trace', () => {
    const context = new Context();

    context.continueTrace(TRACEPARENT);
    expect(context.getTrace().trace_id).toBe(TRACE_ID);

    context.startTrace();
    const restarted = context.getTrace().trace_id;
    expect(restarted).not.toBe(TRACE_ID);

    context.clear();
    expect(context.getTrace().trace_id).not.toBe(restarted);
  });

  test('custom ids are kept on events but never sent as a header', () => {
    const context = new Context({ trace_id: 'order-1' });

    expect(context.applyToEvent({}).trace_id).toBe('order-1');
    expect(context.getTraceparent()).toBeNull();
  });
});

describe('Outgoing requests', () => {
  const originalFetch = global.fetch;
  const originalHeaders = global.Headers;
  const proto = XMLHttpRequest.prototype;
  const { open, send, setRequestHeader } = proto;
  let sent;
  let xhrHeaders;

  // jsdom has no Headers
  class FakeHeaders {
    constructor(init = {}) {
      this.map = Object.assign({}, init.map || init);
    }
    has(name) {
      return Object.keys(this.map).some(k => k.toLowerCase() === name);
    }
    set(name, value) {
      this.map[name] = value;
    }
  }

  beforeEach(() => {
    sent = [];
    xhrHeaders = [];
    global.Headers = FakeHeaders;
    global.fetch = jest.fn((url, init) => {
      sent.push({ url, init });
      return Promise.resolve({ status: 200 });
    });
    proto.open = jest.fn();
    proto.send = jest.fn();
    proto.setRequestHeader = jest.fn((name, value) =>
      xhrHeaders.push([name, value])
    );
  });

  afterEach(() => {
    global.fetch = originalFetch;
    global.Headers = originalHeaders;
    Object.assign(proto, { open, send, setRequestHeader });
  });

  const init = options =>
    Understand.init(Object.assign({ context: { trace_id: TRACE_ID } }, options))
      .handler.getContext()
      .getTraceparent();

  test('nothing is changed unless hosts are configured', () => {
    const fetchBefore = global.fetch;
    const openBefore = proto.open;

    init({});

    expect(global.fetch).toBe(fetchBefore);
    expect(proto.open).toBe(openBefore);
  });

  test('fetch sends the trace to configured hosts only', () => {
    const traceparent = init({ traceHosts: ['api.example.com'] });
    const options = { method: 'POST', headers: { Accept: 'text/html' } };

    fetch('https://api.example.com/orders', options);
    fetch('https://other.example.com/orders', options);
    fetch('https://api.example.com/orders', {
      headers: { Traceparent: 'custom' }
    });

    expect(sent[0].init.method).toBe('POST');
    expect(sent[0].init.headers.map).toEqual({
      Accept: 'text/html',
      traceparent
    });
    // the caller's options are untouched
    expect(options.headers).toEqual({ Accept: 'text/html' });
    expect(sent[1].init).toBe(options);
    expect(sent[2].init.headers.map).toEqual({ Traceparent: 'custom' });
  });

  test('XMLHttpRequest sends the trace to configured hosts only', () => {
    const traceparent = init({ traceHosts: ['api.example.com'] });
    const request = (url, header) => {
      const xhr = new XMLHttpRequest();
      xhr.open('GET', url);
      if (header) xhr.setRequestHeader('traceparent', header);
      xhr.send();
    };

    request('https://api.example.com/orders');
    request('https://other.example.com/orders');
    request('https://api.example.com/orders', 'custom');

    expect(xhrHeaders).toEqual([
      ['traceparent', traceparent],
      ['traceparent', 'custom']
    ]);
  });

  test('init can run twice without wrapping requests twice', () => {
    init({ traceHosts: ['api.example.com'] });
    const hooked = global.fetch;
    const traceparent = init({ traceHosts: ['api.example.com'] });

    expect(global.fetch).toBe(hooked);

    fetch('https://api.example.com/orders');
    expect(sent[0].init.headers.map).toEqual({ traceparent });
  });

  test('a broken url never breaks the request', () => {
    init({ traceHosts: ['api.example.com'] });

    fetch('http://[broken');

    expect(sent).toHaveLength(1);
    expect(sent[0].init).toBeUndefined();
  });
});
