import Dedupe from 'applicationRoot/Dedupe';
import Logger from 'applicationRoot/utils/Logger';
import ConsoleTransport from './transport/ConsoleTransport';
import TransportHeadersEnhancer from './TransportHeadersEnhancer';
import { isFunction } from 'applicationRoot/utils/helpers';

export default class BaseClient {
  /**
   * @param  {Object} options
   * @return {void}
   */
  constructor(options) {
    this.options = options;
    this.logger = new Logger();
    this.dedupe = new Dedupe();
    this.headers = new TransportHeadersEnhancer();

    // backoff for console-captured events after failed sends (see sendEvent)
    this.consecutiveFailures = 0;
    this.consoleSuspendedUntil = 0;

    if (!this.options.token) {
      this.logger.warn('No token provided, Client will not do anything.');
    }

    this.transport = this.setupTransport();
  }

  /**
   * Sets up the transport so it can be used later to send requests.
   * @return {Transport}
   */
  setupTransport() {
    return new ConsoleTransport();
  }

  /**
   * Send an event using transport
   * @param  {Object} event
   * @return {Promise}
   */
  sendEvent(event) {
    if (this.dedupe.isDuplicate(event)) {
      return Promise.resolve();
    }

    // While sends are failing, skip events captured from the console. Third-party
    // code (HTTP wrappers, dev overlays) may console.error our failed request,
    // which would otherwise be captured and sent again in an endless loop.
    if (
      BaseClient.isConsoleEvent(event) &&
      Date.now() < this.consoleSuspendedUntil
    ) {
      return Promise.resolve();
    }

    if (this.options.beforeSend && isFunction(this.options.beforeSend)) {
      const returnVal = this.options.beforeSend(event);

      if (!returnVal) {
        return Promise.resolve(returnVal);
      }

      event = returnVal;
    }

    return this.transport
      .setHeaders(this.headers.compute(event))
      .sendEvent(event)
      .then(() => {
        this.consecutiveFailures = 0;
        this.consoleSuspendedUntil = 0;
        this.dedupe.setLastEvent(event);
      })
      .catch(e => {
        this.consecutiveFailures++;
        // 1s, 2s, 4s ... capped at 60s
        this.consoleSuspendedUntil =
          Date.now() +
          Math.min(1000 * Math.pow(2, this.consecutiveFailures - 1), 60000);

        this.logger.error(e);
      });
  }

  /**
   * Whether the event was captured from a console.* call
   * @param  {Object} event
   * @return {boolean}
   */
  static isConsoleEvent(event) {
    const source = event && event.context && event.context.source;

    return typeof source === 'string' && source.indexOf('console.') === 0;
  }

  /**
   * Get the Transport instance
   * @return {Transport}
   */
  getTransport() {
    return this.transport;
  }
}
