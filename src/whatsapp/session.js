import logger from '../services/logger.service.js';

/**
 * WhatsApp session state manager.
 * Tracks the client's connection state and provides accessors.
 */

/** @type {'DISCONNECTED' | 'CONNECTING' | 'READY'} */
let state = 'DISCONNECTED';

/** @type {import('whatsapp-web.js').Client|null} */
let clientInstance = null;

const session = {
  /**
   * Set the WhatsApp client instance.
   * @param {import('whatsapp-web.js').Client} client
   */
  setClient(client) {
    clientInstance = client;
  },

  /**
   * Get the WhatsApp client instance.
   * @returns {import('whatsapp-web.js').Client|null}
   */
  getClient() {
    return clientInstance;
  },

  /**
   * Set the current session state.
   * @param {'DISCONNECTED' | 'CONNECTING' | 'READY'} newState
   */
  setState(newState) {
    const oldState = state;
    state = newState;
    logger.info(`WhatsApp session: ${oldState} → ${newState}`);
  },

  /**
   * Get the current session state.
   * @returns {string}
   */
  getState() {
    return state;
  },

  /**
   * Check if the WhatsApp client is ready to send messages.
   * @returns {boolean}
   */
  isReady() {
    return state === 'READY' && clientInstance !== null;
  },
};

export default session;
