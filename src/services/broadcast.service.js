import { loadCustomers } from '../customers/customer.repository.js';
import { processQueue } from './queue.service.js';
import { processRetries } from './retry.service.js';
import logger from './logger.service.js';

/**
 * Broadcast service — orchestrates the entire broadcast flow.
 *
 * Flow:
 * 1. Load customers from CSV
 * 2. Queue and send messages one-by-one with delays
 * 3. After initial pass, retry transient failures
 * 4. Report final summary
 */

/** @type {{ status: string, message: string, total: number, sent: number, failed: number, pending: number, retried: number, startedAt: number|null }} */
let broadcastState = {
  status: 'idle', // 'idle' | 'running' | 'stopping' | 'completed'
  message: '',
  total: 0,
  sent: 0,
  failed: 0,
  pending: 0,
  retried: 0,
  startedAt: null,
};

let abortFlag = false;

/**
 * Reset broadcast state to idle.
 */
function resetState() {
  broadcastState = {
    status: 'idle',
    message: '',
    total: 0,
    sent: 0,
    failed: 0,
    pending: 0,
    retried: 0,
    startedAt: null,
  };
  abortFlag = false;
}

const broadcastService = {
  /**
   * Check if a broadcast is currently running.
   * @returns {boolean}
   */
  isRunning() {
    return broadcastState.status === 'running' || broadcastState.status === 'stopping';
  },

  /**
   * Get the current broadcast status.
   * @returns {object}
   */
  getStatus() {
    return { ...broadcastState };
  },

  /**
   * Signal the broadcast to stop after the current message.
   */
  abortBroadcast() {
    abortFlag = true;
    broadcastState.status = 'stopping';
    logger.info('🛑 Broadcast abort signal received');
  },

  /**
   * Start a broadcast to all customers.
   * This runs asynchronously — it doesn't block the caller.
   *
   * @param {string} messageText - The message to broadcast
   * @param {import('node-telegram-bot-api')} bot - Telegram bot instance for progress updates
   * @param {number} chatId - Telegram chat ID for progress updates
   */
  async startBroadcast(messageText, bot, chatId) {
    // Reset state
    resetState();
    broadcastState.status = 'running';
    broadcastState.message = messageText;
    broadcastState.startedAt = Date.now();

    try {
      // Step 1: Load customers
      const customers = await loadCustomers();

      if (customers.length === 0) {
        broadcastState.status = 'completed';
        await bot.sendMessage(chatId, '⚠️ No valid customers found in CSV. Broadcast cancelled.');
        resetState();
        return;
      }

      broadcastState.total = customers.length;
      broadcastState.pending = customers.length;

      await bot.sendMessage(
        chatId,
        `📤 Broadcast started!\n\n` +
        `📋 Recipients: ${customers.length}\n` +
        `📝 Message: "${messageText}"\n\n` +
        `Use /status to check progress\n` +
        `Use /stop to cancel`
      );

      logger.info(`📤 Broadcast started`, {
        total: customers.length,
        message: messageText.substring(0, 100),
      });

      // Step 2: Process the queue
      const queueResult = await processQueue(customers, messageText, {
        onSuccess: (phone) => {
          broadcastState.sent++;
          broadcastState.pending--;
        },
        onFailure: (phone, error) => {
          broadcastState.failed++;
          broadcastState.pending--;
        },
        onBatchComplete: async (batchNum, totalProcessed) => {
          // Send progress update to Telegram
          try {
            await bot.sendMessage(
              chatId,
              `📦 Batch ${batchNum} complete\n\n` +
              `✅ Sent: ${broadcastState.sent}\n` +
              `❌ Failed: ${broadcastState.failed}\n` +
              `⏳ Remaining: ${broadcastState.pending}\n\n` +
              `⏸ Cooling down before next batch...`
            );
          } catch (err) {
            logger.error('Failed to send Telegram progress update', { error: err.message });
          }
        },
        shouldStop: () => abortFlag,
      });

      // Step 3: Retry transient failures
      if (queueResult.failures.length > 0 && !abortFlag) {
        logger.info(`🔄 Starting retry phase for ${queueResult.failures.length} failures`);

        await bot.sendMessage(
          chatId,
          `🔄 Retrying ${queueResult.failures.length} failed messages...`
        );

        const retryResult = await processRetries(
          queueResult.failures,
          messageText,
          () => abortFlag
        );

        broadcastState.retried = retryResult.retried;

        // Adjust counts for recovered messages
        broadcastState.sent += retryResult.recovered;
        broadcastState.failed -= retryResult.recovered;
      }

      // Step 4: Final summary
      broadcastState.status = 'completed';
      const elapsed = Math.round((Date.now() - broadcastState.startedAt) / 1000);
      const minutes = Math.floor(elapsed / 60);
      const seconds = elapsed % 60;

      const summaryMessage =
        `${abortFlag ? '🛑 Broadcast stopped' : '✅ Broadcast completed!'}\n\n` +
        `📊 Summary:\n` +
        `📋 Total: ${broadcastState.total}\n` +
        `✅ Sent: ${broadcastState.sent}\n` +
        `❌ Failed: ${broadcastState.failed}\n` +
        `🔄 Retried: ${broadcastState.retried}\n` +
        `⏱ Duration: ${minutes}m ${seconds}s`;

      await bot.sendMessage(chatId, summaryMessage);

      logger.info(summaryMessage.replace(/[^\w\s:./]/g, ''));

      // Reset to idle after a short delay
      setTimeout(() => resetState(), 5000);

    } catch (error) {
      broadcastState.status = 'completed';
      logger.error('❌ Broadcast failed', { error: error.message, stack: error.stack });

      try {
        await bot.sendMessage(chatId, `❌ Broadcast failed: ${error.message}`);
      } catch (telegramError) {
        logger.error('Failed to send error to Telegram', { error: telegramError.message });
      }

      setTimeout(() => resetState(), 5000);
    }
  },
};

export default broadcastService;
