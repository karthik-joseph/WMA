import session from './session.js';
import logger from '../services/logger.service.js';
import { cleanPhoneNumber } from '../utils/validators.js';

/**
 * Send a WhatsApp message to a single phone number.
 *
 * @param {string} phoneNumber - Phone number (digits only, with country code)
 * @param {string} messageText - Message content to send
 * @returns {Promise<{ success: boolean, phoneNumber: string, error: string|null, timestamp: string }>}
 */
export async function sendMessage(phoneNumber, messageText) {
  const timestamp = new Date().toISOString();

  // Validate session is ready
  if (!session.isReady()) {
    return {
      success: false,
      phoneNumber,
      error: 'WhatsApp client is not ready',
      timestamp,
    };
  }

  // Validate and clean phone number
  const cleaned = cleanPhoneNumber(phoneNumber);
  if (!cleaned) {
    return {
      success: false,
      phoneNumber,
      error: 'invalid_number',
      timestamp,
    };
  }

  // Format for WhatsApp: <number>@c.us
  const chatId = `${cleaned}@c.us`;

  try {
    const client = session.getClient();
    const response = await client.sendMessage(chatId, messageText);

    logger.info(`📤 Message sent to ${cleaned}`, {
      messageId: response.id?._serialized || 'unknown',
    });

    return {
      success: true,
      phoneNumber: cleaned,
      error: null,
      timestamp,
    };
  } catch (error) {
    logger.error(`📤 Failed to send to ${cleaned}`, { error: error.message });

    return {
      success: false,
      phoneNumber: cleaned,
      error: error.message,
      timestamp,
    };
  }
}

/**
 * Determine if an error is transient (worth retrying).
 * @param {string} errorMessage
 * @returns {boolean}
 */
export function isTransientError(errorMessage) {
  if (!errorMessage) return false;

  const transientPatterns = [
    'timeout',
    'network',
    'ETIMEDOUT',
    'ECONNRESET',
    'ECONNREFUSED',
    'socket hang up',
    'disconnected',
    'not ready',
    'Protocol error',
  ];

  const lowerError = errorMessage.toLowerCase();
  return transientPatterns.some((pattern) => lowerError.includes(pattern.toLowerCase()));
}
