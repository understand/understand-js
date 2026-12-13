import { getGlobalObject } from 'applicationRoot/utils/helpers';

// https://www.w3.org/TR/trace-context/#traceparent-header
export const TRACE_HEADER = 'traceparent';

const TRACEPARENT = /^([0-9a-f]{2})-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})(-.*)?$/;

/**
 * Random lowercase hex id.
 *
 * Ids with 13 or more digits in a row are skipped: Understand.io masks anything
 * that looks like a payment card number. This also rules out the invalid all-zero id.
 *
 * @param  {number} size Number of bytes
 * @return {string}
 */
export function generateId(size) {
  const global = getGlobalObject();
  const crypto = global.crypto || global.msCrypto;
  let id;

  do {
    let bytes = [];

    if (crypto && typeof crypto.getRandomValues === 'function') {
      bytes = Array.prototype.slice.call(
        crypto.getRandomValues(new Uint8Array(size))
      );
    } else {
      for (let i = 0; i < size; i++) {
        bytes.push(Math.floor(Math.random() * 256));
      }
    }

    id = bytes.map(b => ('0' + b.toString(16)).slice(-2)).join('');
  } while (/\d{13}/.test(id));

  return id;
}

/**
 * Read a `traceparent` header value.
 *
 * @param  {any} value
 * @return {{trace_id: string, span_id: string}|null}
 */
export function parseTraceparent(value) {
  const match = TRACEPARENT.exec(String(value || '').trim());

  if (
    !match ||
    match[1] === 'ff' ||
    (match[1] === '00' && match[5]) ||
    /^0+$/.test(match[2]) ||
    /^0+$/.test(match[3])
  ) {
    return null;
  }

  return { trace_id: match[2], span_id: match[3] };
}

/**
 * Whether the url belongs to one of the hosts.
 *
 * Supports exact hosts (`api.example.com`, `localhost:8000`) and `*.example.com`.
 *
 * @param  {string} url
 * @param  {Array}  hosts
 * @return {boolean}
 */
export function matchesHost(url, hosts) {
  const global = getGlobalObject();
  const base = global.location ? global.location.href : undefined;
  const target = new URL(String(url), base);

  return hosts.some(item => {
    const allowed = String(item)
      .trim()
      .toLowerCase();

    if (!allowed || !target.hostname) {
      return false;
    }

    if (allowed.indexOf('*.') === 0 && allowed.length > 2) {
      const suffix = allowed.slice(1);

      return target.hostname.slice(-suffix.length) === suffix;
    }

    return allowed === target.hostname || allowed === target.host;
  });
}

/**
 * Send the trace with `fetch` and `XMLHttpRequest` calls to the configured hosts.
 *
 * Any failure in here is ignored: tracing must never break the request of the page.
 *
 * @param  {Function} getTrace Returns {hosts, traceparent} for the current handler
 * @return {void}
 */
export function instrumentRequests(getTrace) {
  const global = getGlobalObject();

  const getHeaderFor = url => {
    try {
      const { hosts, traceparent } = getTrace();

      return traceparent && matchesHost(url, hosts) ? traceparent : null;
    } catch (e) {
      return null;
    }
  };

  instrumentFetch(global, getHeaderFor);
  instrumentXHR(global, getHeaderFor);
}

function instrumentFetch(global, getHeaderFor) {
  const original = global.fetch;

  if (typeof original !== 'function' || original.__understandTraceHook) {
    return;
  }

  const hook = function(input, init) {
    const args = Array.prototype.slice.call(arguments);

    try {
      const isRequest =
        typeof Request === 'function' && input instanceof Request;
      const value = getHeaderFor(isRequest ? input.url : input);

      if (value) {
        if (isRequest && !(init && init.headers)) {
          if (!input.headers.has(TRACE_HEADER)) {
            input.headers.set(TRACE_HEADER, value);
          }
        } else {
          // a copy, the options of the caller are never changed
          const headers = new Headers((init && init.headers) || {});

          if (!headers.has(TRACE_HEADER)) {
            headers.set(TRACE_HEADER, value);
          }

          args[1] = Object.assign({}, init, { headers });
        }
      }
    } catch (e) {
      // send the request without the trace
    }

    return original.apply(this, args);
  };

  hook.__understandTraceHook = true;
  global.fetch = hook;
}

function instrumentXHR(global, getHeaderFor) {
  const proto = global.XMLHttpRequest && global.XMLHttpRequest.prototype;

  if (!proto || !proto.open || proto.open.__understandTraceHook) {
    return;
  }

  const { open, send, setRequestHeader } = proto;

  proto.open = function(method, url) {
    this.__understandTrace = { url, hasHeader: false };

    return open.apply(this, arguments);
  };

  proto.setRequestHeader = function(name) {
    if (this.__understandTrace && String(name).toLowerCase() === TRACE_HEADER) {
      this.__understandTrace.hasHeader = true;
    }

    return setRequestHeader.apply(this, arguments);
  };

  proto.send = function() {
    const request = this.__understandTrace;

    if (request && !request.hasHeader) {
      const value = getHeaderFor(request.url);

      if (value) {
        try {
          setRequestHeader.call(this, TRACE_HEADER, value);
        } catch (e) {
          // send the request without the trace
        }
      }
    }

    return send.apply(this, arguments);
  };

  proto.open.__understandTraceHook = true;
}
