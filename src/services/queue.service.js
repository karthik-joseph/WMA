import { sendMessage } from '../whatsapp/sender.js';
import { waitMessageDelay, waitBatchCooldown, getBatchSize } from '../utils/randomDelay.js';
import logger from './logger.service.js';

/**
 * Queue service — processes a list of phone numbers sequentially
 * with randomized delays and batch cooldowns.
 */

/**
 * Process a queue of phone numbers, sending a message to each one.
 * Applies random delays between messages and batch cooldowns.
 *
 * @param {string[]} phoneNumbers - Array of phone numbers to send to
 * @param {string} messageText - The message to broadcast
 * @param {object} callbacks - Progress callbacks
 * @param {function} callbacks.onSuccess - Called on successful send (phone, attempt)
 * @param {function} callbacks.onFailure - Called on failed send (phone, error, attempt)
 * @param {function} callbacks.onBatchComplete - Called after each batch (batchNum, totalSent)
 * @param {function} callbacks.shouldStop - Returns true if broadcast should be aborted
 * @returns {Promise<{ sent: number, failed: number, failures: Array }>}
 */
export async function processQueue(phoneNumbers, messageText, callbacks) {
  const {
    onSuccess = () => {},
    onFailure = () => {},
    onBatchComplete = () => {},
    shouldStop = () => false,
  } = callbacks;

  let sent = 0;
  let failed = 0;
  const failures = []; // Track failures for retry
  let batchCount = 0;
  let messagesInCurrentBatch = 0;
  let currentBatchSize = getBatchSize(); // Randomized 20-40

  logger.info(`📦 Queue processing started`, {
    total: phoneNumbers.length,
    firstBatchSize: currentBatchSize,
  });

  for (let i = 0; i < phoneNumbers.length; i++) {
    // Check if broadcast was stopped
    if (shouldStop()) {
      logger.info('🛑 Queue processing stopped by user');
      break;
    }

    const phone = phoneNumbers[i];

    // Send the message
    const result = await sendMessage(phone, messageText);

    if (result.success) {
      sent++;
      onSuccess(phone, 1);
      logger.logSuccess(phone, 1);
    } else {
      failed++;
      failures.push({ phone, error: result.error, attempt: 1 });
      onFailure(phone, result.error, 1);
      logger.logFailure(phone, result.error, 1);
    }

    messagesInCurrentBatch++;

    // Check if we've completed a batch
    if (messagesInCurrentBatch >= currentBatchSize && i < phoneNumbers.length - 1) {
      batchCount++;
      onBatchComplete(batchCount, sent + failed);

      logger.info(`⏸ Batch ${batchCount} complete (${messagesInCurrentBatch} messages). Cooling down...`);

      // Batch cooldown (1-5 minutes)
      const cooldownMs = await waitBatchCooldown();
      logger.info(`▶️ Batch cooldown finished (${Math.round(cooldownMs / 1000)}s). Resuming...`);

      // Reset for next batch with new random size
      messagesInCurrentBatch = 0;
      currentBatchSize = getBatchSize();

      logger.info(`📦 Next batch size: ${currentBatchSize}`);
    } else if (i < phoneNumbers.length - 1) {
      // Random delay between messages (3-8 seconds)
      const delayMs = await waitMessageDelay();
      logger.info(`⏱ Delay: ${Math.round(delayMs / 1000)}s before next message (${i + 2}/${phoneNumbers.length})`);
    }
  }

  logger.info(`📦 Queue processing complete`, { sent, failed, total: phoneNumbers.length });

  return { sent, failed, failures };
}
