import pkg from 'whatsapp-web.js';
const { Client, LocalAuth } = pkg;
import qrcode from 'qrcode-terminal';
import QRCode from 'qrcode';
import logger from '../services/logger.service.js';
import session from './session.js';

/**
 * QR Lifecycle Configuration
 */
const QR_CONFIG = {
  maxAttempts: 10,         // Max QR codes before sleeping
  sleepDurationMs: 60 * 60 * 1000, // 1 hour sleep after max attempts
  qrLifetimeMs: 2 * 60 * 1000,    // 2 minutes — inform user of expiry window
};

/**
 * QR lifecycle state
 */
let qrAttemptCount = 0;
let isSleeping = false;
let sleepTimer = null;
let sleepStartedAt = null;
let lastQrDataUrl = null;
let qrPending = false;
let currentClient = null;
let telegramBotRef = null;
let telegramChatIdRef = null;
let currentAttemptStartedAt = null; // Timestamp of current 2-minute attempt window
let lastTelegramMessageId = null;   // To keep track of the sent QR photo to delete it

/**
 * Get the current QR/auth status for the /qr HTTP endpoint.
 */
export function getQrStatus() {
  return {
    pending: qrPending,
    dataUrl: lastQrDataUrl,
    sleeping: isSleeping,
    sleepStartedAt,
    sleepEndsAt: sleepStartedAt ? new Date(sleepStartedAt + QR_CONFIG.sleepDurationMs).toISOString() : null,
    qrAttempt: qrAttemptCount,
    maxAttempts: QR_CONFIG.maxAttempts,
  };
}

/**
 * Send a message to the admin via Telegram (if available).
 */
async function notifyTelegram(message) {
  if (telegramBotRef && telegramChatIdRef) {
    try {
      await telegramBotRef.sendMessage(telegramChatIdRef, message);
    } catch (err) {
      logger.error('Failed to send Telegram notification', { error: err.message });
    }
  }
}

/**
 * Enter sleep mode — stop trying QR codes for 1 hour.
 * After 1 hour, automatically restart the QR cycle.
 */
async function enterSleepMode() {
  isSleeping = true;
  sleepStartedAt = Date.now();
  qrPending = false;
  lastQrDataUrl = null;
  currentAttemptStartedAt = null;

  // Clean up any existing QR message
  if (lastTelegramMessageId && telegramBotRef && telegramChatIdRef) {
    try {
      await telegramBotRef.deleteMessage(telegramChatIdRef, lastTelegramMessageId);
    } catch (err) {
      // Ignore
    }
    lastTelegramMessageId = null;
  }

  const sleepMinutes = Math.round(QR_CONFIG.sleepDurationMs / 60000);

  logger.warn(`😴 QR sleep mode activated — ${QR_CONFIG.maxAttempts} attempts exhausted`);
  logger.info(`⏰ Will auto-restart in ${sleepMinutes} minutes`);
  logger.info(`💡 Or send /reconnect to restart immediately`);

  await notifyTelegram(
    `😴 WhatsApp QR expired after ${QR_CONFIG.maxAttempts} attempts.\n\n` +
    `The server will sleep for ${sleepMinutes} minutes and try again automatically.\n\n` +
    `💡 Send /reconnect to restart immediately.`
  );

  // Destroy current client to free resources
  if (currentClient) {
    try {
      await currentClient.destroy();
      logger.info('📱 WhatsApp client destroyed for sleep');
    } catch (err) {
      logger.error('Error destroying client for sleep', { error: err.message });
    }
    currentClient = null;
    session.setClient(null);
    session.setState('DISCONNECTED');
  }

  // Auto-restart after sleep duration
  sleepTimer = setTimeout(async () => {
    logger.info('⏰ Sleep period ended — restarting QR cycle');
    await restartQrCycle();
  }, QR_CONFIG.sleepDurationMs);
}

/**
 * Restart the QR cycle — can be called manually via /reconnect or automatically after sleep.
 * @returns {Promise<boolean>} true if restart was initiated
 */
export async function restartQrCycle() {
  // Clear sleep timer if active
  if (sleepTimer) {
    clearTimeout(sleepTimer);
    sleepTimer = null;
  }

  isSleeping = false;
  sleepStartedAt = null;
  qrAttemptCount = 0;
  qrPending = false;
  lastQrDataUrl = null;
  currentAttemptStartedAt = null;

  // Clean up any existing QR message
  if (lastTelegramMessageId && telegramBotRef && telegramChatIdRef) {
    try {
      await telegramBotRef.deleteMessage(telegramChatIdRef, lastTelegramMessageId);
    } catch (err) {
      // Ignore
    }
    lastTelegramMessageId = null;
  }

  logger.info('🔄 Restarting QR cycle...');
  await notifyTelegram('🔄 Restarting WhatsApp QR cycle...\n\nA new QR code will appear shortly.');

  // Destroy existing client if any
  if (currentClient) {
    try {
      await currentClient.destroy();
    } catch (err) {
      // Ignore — may already be destroyed
    }
    currentClient = null;
    session.setClient(null);
    session.setState('DISCONNECTED');
  }

  // Re-initialize
  try {
    await createAndInitClient();
    return true;
  } catch (error) {
    logger.error('❌ Failed to restart QR cycle', { error: error.message });
    await notifyTelegram(`❌ Failed to restart: ${error.message}\n\nSend /reconnect to try again.`);
    return false;
  }
}

/**
 * Get human-readable time remaining for sleep.
 */
export function getSleepStatus() {
  if (!isSleeping || !sleepStartedAt) {
    return { sleeping: false, remaining: 0, message: 'Not sleeping' };
  }

  const elapsed = Date.now() - sleepStartedAt;
  const remaining = Math.max(0, QR_CONFIG.sleepDurationMs - elapsed);
  const remainingMinutes = Math.ceil(remaining / 60000);

  return {
    sleeping: true,
    remaining,
    message: `😴 Sleeping — ${remainingMinutes} minutes remaining. Send /reconnect to restart now.`,
  };
}

/**
 * Create and initialize a new WhatsApp client with all event handlers.
 */
async function createAndInitClient() {
  logger.info('📱 Initializing WhatsApp Web client...');
  logger.info('📂 Session data stored in: .wwebjs_auth/');

  session.setState('CONNECTING');

  const client = new Client({
    authStrategy: new LocalAuth({
      clientId: 'wma-session',
    }),
    puppeteer: {
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-accelerated-2d-canvas',
        '--no-first-run',
        '--disable-gpu',
      ],
    },
  });

  currentClient = client;

  // ── QR Code event ──────────────────────────────────────────
  client.on('qr', async (qr) => {
    const now = Date.now();
    let isNewAttempt = false;

    if (!currentAttemptStartedAt || (now - currentAttemptStartedAt >= QR_CONFIG.qrLifetimeMs)) {
      // Start a brand new 2-minute attempt window!
      isNewAttempt = true;
      currentAttemptStartedAt = now;
      qrAttemptCount++;

      // Check if max attempts reached
      if (qrAttemptCount > QR_CONFIG.maxAttempts) {
        logger.warn(`🛑 Max QR attempts (${QR_CONFIG.maxAttempts}) reached — entering sleep mode`);
        if (lastTelegramMessageId && telegramBotRef && telegramChatIdRef) {
          try {
            await telegramBotRef.deleteMessage(telegramChatIdRef, lastTelegramMessageId);
          } catch (err) { /* ignore */ }
          lastTelegramMessageId = null;
        }
        await enterSleepMode();
        return;
      }
    }

    qrPending = true;
    const remaining = QR_CONFIG.maxAttempts - qrAttemptCount;

    // 1. Terminal (Always print to keep logs and local debugging transparent)
    console.log('\n');
    qrcode.generate(qr, { small: true });
    console.log('\n');
    logger.info(`📱 [Attempt ${qrAttemptCount}/${QR_CONFIG.maxAttempts}] QR code loaded. Refreshed locally.`);

    // 2. Generate QR image (Updates lastQrDataUrl so the /qr endpoint is always fresh)
    try {
      lastQrDataUrl = await QRCode.toDataURL(qr, { width: 400, margin: 2 });
    } catch (err) {
      logger.error('Failed to generate QR image', { error: err.message });
    }

    // 3. Send/Update QR in Telegram
    if (telegramBotRef && telegramChatIdRef) {
      try {
        const qrBuffer = await QRCode.toBuffer(qr, { width: 400, margin: 2 });
        
        // Calculate remaining seconds for the current 2-minute window
        const secondsElapsed = Math.round((Date.now() - currentAttemptStartedAt) / 1000);
        const secondsRemaining = Math.max(0, Math.round((QR_CONFIG.qrLifetimeMs / 1000) - secondsElapsed));
        const minutesLeft = Math.floor(secondsRemaining / 60);
        const secsLeft = secondsRemaining % 60;
        const timeRemainingStr = `${minutesLeft}m ${secsLeft}s`;

        const caption =
          `📱 WhatsApp QR Code — Attempt ${qrAttemptCount}/${QR_CONFIG.maxAttempts}\n\n` +
          `⏱ This attempt expires in: ${timeRemainingStr}\n` +
          `📉 ${remaining} attempt${remaining !== 1 ? 's' : ''} remaining after this one\n\n` +
          `Scan: WhatsApp → Settings → Linked Devices → Link a Device` +
          (remaining <= 3 ? `\n\n⚠️ After ${remaining} more attempt${remaining !== 1 ? 's' : ''}, the server will sleep for 1 hour.` : '');

        // Delete previous QR photo to prevent spamming the chat
        if (lastTelegramMessageId) {
          try {
            await telegramBotRef.deleteMessage(telegramChatIdRef, lastTelegramMessageId);
          } catch (err) {
            // Ignore (e.g. if the user deleted it manually)
          }
        }

        // Send the new QR. For refreshes within the same 2-minute window, disable notification sounds.
        const sentMsg = await telegramBotRef.sendPhoto(telegramChatIdRef, qrBuffer, {
          caption,
          disable_notification: !isNewAttempt,
        });

        lastTelegramMessageId = sentMsg.message_id;
      } catch (err) {
        logger.error('Failed to send/update QR in Telegram', { error: err.message });
      }
    }
  });

  // ── Authentication successful ──────────────────────────────
  client.on('authenticated', async () => {
    logger.info('🔐 WhatsApp authenticated successfully');
    qrPending = false;
    lastQrDataUrl = null;
    qrAttemptCount = 0; // Reset for next time
    currentAttemptStartedAt = null;

    // Clean up any remaining QR message
    if (lastTelegramMessageId && telegramBotRef && telegramChatIdRef) {
      try {
        await telegramBotRef.deleteMessage(telegramChatIdRef, lastTelegramMessageId);
      } catch (err) {
        // Ignore
      }
      lastTelegramMessageId = null;
    }
  });

  // ── Authentication failure ─────────────────────────────────
  client.on('auth_failure', async (msg) => {
    logger.error('🔐 WhatsApp authentication failed', { error: msg });
    session.setState('DISCONNECTED');
    qrPending = false;
    currentAttemptStartedAt = null;

    // Clean up any remaining QR message
    if (lastTelegramMessageId && telegramBotRef && telegramChatIdRef) {
      try {
        await telegramBotRef.deleteMessage(telegramChatIdRef, lastTelegramMessageId);
      } catch (err) {
        // Ignore
      }
      lastTelegramMessageId = null;
    }
    await notifyTelegram(`🔐 WhatsApp authentication failed: ${msg}\n\nSend /reconnect to try again.`);
  });

  // ── Client ready ───────────────────────────────────────────
  client.on('ready', async () => {
    logger.info('✅ WhatsApp client is ready!');
    session.setState('READY');
    session.setClient(client);
    qrPending = false;
    lastQrDataUrl = null;
    qrAttemptCount = 0;
    currentAttemptStartedAt = null;

    // Clean up any remaining QR message
    if (lastTelegramMessageId && telegramBotRef && telegramChatIdRef) {
      try {
        await telegramBotRef.deleteMessage(telegramChatIdRef, lastTelegramMessageId);
      } catch (err) {
        // Ignore
      }
      lastTelegramMessageId = null;
    }

    await notifyTelegram(
      '✅ WhatsApp is connected and ready!\n\n' +
      'You can now send broadcasts with /send <message>'
    );
  });

  // ── Client disconnected ────────────────────────────────────
  client.on('disconnected', async (reason) => {
    logger.warn('📱 WhatsApp client disconnected', { reason });
    session.setState('DISCONNECTED');

    await notifyTelegram(
      `⚠️ WhatsApp disconnected: ${reason}\n\n` +
      '🔄 Attempting to reconnect in 10 seconds...\n' +
      'Or send /reconnect to restart manually.'
    );

    // Attempt reconnection after a delay
    logger.info('🔄 Attempting to reconnect in 10 seconds...');
    setTimeout(async () => {
      try {
        session.setState('CONNECTING');
        await client.initialize();
      } catch (error) {
        logger.error('🔄 Reconnection failed', { error: error.message });
        session.setState('DISCONNECTED');
      }
    }, 10000);
  });

  // ── Loading screen ─────────────────────────────────────────
  client.on('loading_screen', (percent, message) => {
    logger.info(`📱 WhatsApp loading: ${percent}% — ${message}`);
  });

  // ── Initialize ─────────────────────────────────────────────
  try {
    await client.initialize();
  } catch (error) {
    logger.error('❌ Failed to initialize WhatsApp client', { error: error.message });
    session.setState('DISCONNECTED');
    throw error;
  }

  return client;
}

/**
 * Initialize the WhatsApp Web client with QR lifecycle management.
 *
 * QR lifecycle:
 * 1. QR generated → sent to terminal + Telegram + HTTP /qr
 * 2. Each QR attempt counted (max 10)
 * 3. After 10 attempts → sleep 1 hour
 * 4. After 1 hour → auto-restart
 * 5. /reconnect command → manual restart anytime
 *
 * @param {object} [telegramBot] - Telegram bot instance for QR delivery
 * @param {string} [telegramChatId] - Chat ID for QR delivery
 * @returns {Promise<import('whatsapp-web.js').Client>}
 */
export async function initWhatsApp(telegramBot = null, telegramChatId = null) {
  // Store refs for later use (sleep notifications, reconnect)
  telegramBotRef = telegramBot;
  telegramChatIdRef = telegramChatId;

  return createAndInitClient();
}
