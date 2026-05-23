import { sendMessage, isTransientError } from '../whatsapp/sender.js';
import { waitMessageDelay } from '../utils/randomDelay.js';
import logger from './logger.service.js';

const MAX_RETRIES = 2;

/**
 * Retry service — processes failed messages that had transient errors.
 * Only retries up to MAX_RETRIES (2) times. Permanent failures are skipped.
 */

/**
 * Process a list of failed messages, retrying transient failures.
 *
 * @param {Array<{ phone: string, error: string, attempt: number }>} failures - Failed messages from initial queue
 * @param {string} messageText - The original message text
 * @param {function} shouldStop - Returns true if we should stop retrying
 * @returns {Promise<{ retried: number, recovered: number, permanentFailures: Array }>}
 */
export async function processRetries(failures, messageText, shouldStop = () => false) {
  const transientFailures = failures.filter((f) => isTransientError(f.error));
  const permanentFailures = failures.filter((f) => !isTransientError(f.error));

  logger.info(`🔄 Retry service started`, {
    total: failures.length,
    transient: transientFailures.length,
    permanent: permanentFailures.length,
  });

  // Log permanent failures (no retry)
  for (const failure of permanentFailures) {
    logger.logFailure(failure.phone, `PERMANENT: ${failure.error}`, failure.attempt);
  }

  let retried = 0;
  let recovered = 0;

  for (const failure of transientFailures) {
    if (shouldStop()) {
      logger.info('🛑 Retry processing stopped by user');
      break;
    }

    // Check if we've exceeded max retries
    if (failure.attempt >= MAX_RETRIES + 1) {
      logger.logFailure(failure.phone, `MAX_RETRIES_EXCEEDED: ${failure.error}`, failure.attempt);
      permanentFailures.push(failure);
      continue;
    }

    const nextAttempt = failure.attempt + 1;
    retried++;

    logger.info(`🔄 Retrying ${failure.phone} (attempt ${nextAttempt}/${MAX_RETRIES + 1})`);

    const result = await sendMessage(failure.phone, messageText);

    if (result.success) {
      recovered++;
      logger.logSuccess(failure.phone, nextAttempt);
    } else {
      // If still failing, check if we can retry again
      if (nextAttempt < MAX_RETRIES + 1 && isTransientError(result.error)) {
        // Re-queue for another retry attempt
        transientFailures.push({
          phone: failure.phone,
          error: result.error,
          attempt: nextAttempt,
        });
      } else {
        logger.logFailure(failure.phone, result.error, nextAttempt);
        permanentFailures.push({ ...failure, attempt: nextAttempt, error: result.error });
      }
    }

    // Delay between retries
    if (transientFailures.indexOf(failure) < transientFailures.length - 1) {
      await waitMessageDelay();
    }
  }

  logger.info(`🔄 Retry processing complete`, { retried, recovered, permanentFailures: permanentFailures.length });

  return { retried, recovered, permanentFailures };
}
