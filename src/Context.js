import sha1 from 'applicationRoot/utils/sha1';
import uuid from 'applicationRoot/utils/uuid';
import { getGlobalObject, isPrimitive } from 'applicationRoot/utils/helpers';

import { generateId, parseTraceparent } from 'applicationRoot/Trace';
import DEFAULT_TAGS from 'applicationRoot/utils/DefaultTags';

const SESSION_STORAGE_KEY = 'understand_session_id';
const SESSION_STORAGE_LIFETIME = 60 * 60 * 2;

/**
 * Holds additional event information.
 */
export default class Context {
  /**
   * Create a new instance of Context
   * @param  {Object} options
   * @return {void}
   */
  constructor(options = {}) {
    this.session = {};
    this.tags = [];
    this.user = {};
    this.trace = {};

    this.fromOptions(options);
  }

  /**
   * Set context from JS object.
   * @param  {Object} obj
   * @return {void}
   */
  fromOptions(obj) {
    if (obj.hasOwnProperty('session_id')) this.setSessionId(obj.session_id);
    if (obj.hasOwnProperty('request_id')) this.setRequestId(obj.request_id);

    if (obj.trace_id) this.setTrace(obj.trace_id, obj.parent_span_id);

    if (obj.hasOwnProperty('user_id')) this.setUserId(obj.user_id);
    if (obj.hasOwnProperty('client_ip')) this.setClientIp(obj.client_ip);

    if (obj.hasOwnProperty('tags')) this.setTags(obj.tags);
  }

  /**
   * Set the user id in the context
   * @param {string} id
   * @return {this}
   */
  setUserId(user_id) {
    if (user_id !== null && (!user_id || !isPrimitive(user_id))) {
      throw new Error('Invalid value for user id');
    }

    this.user.user_id = user_id;

    if (!this.session.session_id) {
      const global = getGlobalObject();

      const hasSessionStorage =
        typeof global !== 'undefined' &&
        global.sessionStorage &&
        typeof global.sessionStorage.removeItem === 'function';

      // Node.js fallback
      if (!this._nodeSessionStore) {
        this._nodeSessionStore = {};
      }

      const storage = hasSessionStorage
        ? global.sessionStorage
        : {
            removeItem: key => {
              delete this._nodeSessionStore[key];
            }
          };

      storage.removeItem(SESSION_STORAGE_KEY);
    }

    return this;
  }

  /**
   * Get the user id
   * @return {string|undefined}
   */
  getUserId() {
    return this.user.user_id;
  }

  /**
   * Set the user ip address in the context
   * @param {string} client_ip
   * @return {this}
   */
  setClientIp(client_ip) {
    if (client_ip !== null && (!client_ip || !isPrimitive(client_ip))) {
      throw new Error('Invalid value for client ip');
    }

    this.user.client_ip = client_ip;

    return this;
  }

  /**
   * Get the client ip
   * @return {string|undefined}
   */
  getClientIp() {
    return this.user.client_ip || null;
  }

  /**
   * Set the session id in the context
   * @param {string} session
   * @return {void}
   */
  setSessionId(session_id) {
    if (session_id !== null && (!session_id || !isPrimitive(session_id))) {
      throw new Error('Invalid value for session id');
    }

    this.session.session_id = session_id;

    return this;
  }

  /**
   * Get the session id from the context
   * @return {string}
   */
  getSessionId() {
    if (this.session.session_id) return this.session.session_id;

    const global = getGlobalObject();

    // Browser-safe check
    const hasSessionStorage =
      typeof global !== 'undefined' &&
      global.sessionStorage &&
      typeof global.sessionStorage.getItem === 'function';

    // Node.js fallback
    if (!this._nodeSessionStore) {
      this._nodeSessionStore = {};
    }

    const storage = hasSessionStorage
      ? global.sessionStorage
      : {
          getItem: key => this._nodeSessionStore[key] || null,
          setItem: (key, value) => {
            this._nodeSessionStore[key] = value;
          },
          removeItem: key => {
            delete this._nodeSessionStore[key];
          }
        };

    const stored = storage.getItem(SESSION_STORAGE_KEY);
    if (stored) {
      const item = JSON.parse(stored);

      if (Date.parse(item.expires_at) > Date.now()) {
        return item.session_id;
      }
    }

    const expires_at = new Date(Date.now() + 1000 * SESSION_STORAGE_LIFETIME);

    const session_id = sha1(
      [...Array(10)]
        .map(function() {
          return ((Math.random() * 36) | 0).toString(36);
        })
        .join('') + this.user.user_id
    );

    storage.setItem(
      SESSION_STORAGE_KEY,
      JSON.stringify({ expires_at, session_id })
    );

    return session_id;
  }

  /**
   * Set the request id in the context
   * @param {string} request_id
   * @return {void}
   */
  setRequestId(request_id) {
    if (request_id !== null && (!request_id || !isPrimitive(request_id))) {
      throw new Error('Invalid value for request id');
    }

    this.session.request_id = request_id;

    return this;
  }

  getRequestId() {
    if (this.session.request_id) return this.session.request_id;

    return uuid();
  }

  /**
   * Join a trace started elsewhere, usually by the server that rendered the page
   * @param {string} trace_id
   * @param {string} parent_span_id
   * @return {this}
   */
  setTrace(trace_id, parent_span_id = null) {
    if (!trace_id || !isPrimitive(trace_id) || !isPrimitive(parent_span_id)) {
      throw new Error('Invalid value for trace id');
    }

    this.trace = {
      trace_id: String(trace_id),
      span_id: generateId(8),
      parent_span_id: parent_span_id || null
    };

    return this;
  }

  /**
   * Join the trace of a `traceparent` header, or start a new trace if it is invalid
   * @param {string} traceparent
   * @return {this}
   */
  continueTrace(traceparent) {
    const parsed = parseTraceparent(traceparent);

    return parsed
      ? this.setTrace(parsed.trace_id, parsed.span_id)
      : this.startTrace();
  }

  /**
   * Start a new trace, e.g. when a single page application changes the page
   * @return {this}
   */
  startTrace() {
    return this.setTrace(generateId(16));
  }

  /**
   * Get the current trace. A page starts its own when the server did not provide one.
   *
   * In Node.js a trace is never started automatically: one process handles many
   * requests and they would all be shown as the same journey.
   *
   * @return {{trace_id: string, span_id: string, parent_span_id: string}|null}
   */
  getTrace() {
    if (!this.trace.trace_id) {
      if (typeof document === 'undefined') return null;

      this.startTrace();
    }

    return this.trace;
  }

  /**
   * Get the `traceparent` header value to send to other services
   * @return {string|null}
   */
  getTraceparent() {
    const trace = this.getTrace();
    const value = trace && `00-${trace.trace_id}-${trace.span_id}-01`;

    // custom trace ids can not be sent in this header
    return value && parseTraceparent(value) ? value : null;
  }

  /**
   * Set tags in the context
   * @param {Array} tags
   */
  setTags(tags) {
    this.tags = tags;

    return this;
  }

  /**
   * Add a tag in the context
   * @param {Array} tag
   */
  setTag(tag) {
    this.tags.push(tag);

    return this;
  }

  /**
   * Clear the Context
   * @return {void}
   */
  clear() {
    this.session = {};
    this.tags = [];
    this.user = {};
    this.trace = {};

    const global = getGlobalObject();

    const hasSessionStorage =
      typeof global !== 'undefined' &&
      global.sessionStorage &&
      typeof global.sessionStorage.removeItem === 'function';

    // Node.js fallback
    if (!this._nodeSessionStore) {
      this._nodeSessionStore = {};
    }

    const storage = hasSessionStorage
      ? global.sessionStorage
      : {
          removeItem: key => {
            delete this._nodeSessionStore[key];
          }
        };

    storage.removeItem(SESSION_STORAGE_KEY);

    return this;
  }

  /**
   * Applies the current context and fingerprint to the event.
   * @param {event} Event
   * @return {event}
   */
  applyToEvent(event) {
    event.session_id = this.getSessionId();
    event.request_id = this.getRequestId();

    const trace = this.getTrace();

    if (trace) {
      event.trace_id = trace.trace_id;
      event.span_id = trace.span_id;

      if (trace.parent_span_id) {
        event.parent_span_id = trace.parent_span_id;
      }
    }

    if (this.tags && this.tags.length) {
      event.tags = this.tags
        .filter(isPrimitive)
        .filter(Boolean)
        .filter((item, pos, self) => self.indexOf(item) == pos);
    }

    if (event.level) {
      event.tags = (event.tags || []).concat([DEFAULT_TAGS[event.level]]);
    }

    if (this.user && this.user.user_id) {
      event.user_id = this.user.user_id;
    }

    if (this.user && this.user.client_ip) {
      event.client_ip = this.user.client_ip;
    }

    return event;
  }
}
