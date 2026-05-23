import logger from '../services/logger.service.js';
import { loadCustomers } from '../customers/customer.repository.js';
import broadcastService from '../services/broadcast.service.js';
import { restartQrCycle, getSleepStatus } from '../whatsapp/login.js';
import session from '../whatsapp/session.js';

/**
 * Telegram command handlers.
 * Each handler receives (bot, chatId, args) and performs its action.
 */

/**
 * /send <message> — Start a broadcast to all customers.
 */
export async function handleSend(bot, chatId, args) {
  if (!args || args.trim().length === 0) {
    await bot.sendMessage(chatId, '⚠️ Please provide a message.\n\nUsage: /send <your message>');
    return;
  }

  // Check if a broadcast is already running
  if (broadcastService.isRunning()) {
    const status = broadcastService.getStatus();
    await bot.sendMessage(
      chatId,
      `⚠️ A broadcast is already in progress.\n\n` +
      `📊 Progress: ${status.sent + status.failed}/${status.total}\n` +
      `✅ Sent: ${status.sent}\n` +
      `❌ Failed: ${status.failed}\n\n` +
      `Use /stop to cancel the current broadcast first.`
    );
    return;
  }

  const messageText = args.trim();

  logger.info(`📤 Broadcast requested via Telegram`, { message: messageText });

  await bot.sendMessage(
    chatId,
    `📤 Starting broadcast...\n\n` +
    `📝 Message: "${messageText}"\n\n` +
    `Loading customers...`
  );

  try {
    // Start the broadcast (runs asynchronously)
    broadcastService.startBroadcast(messageText, bot, chatId);
  } catch (error) {
    logger.error('Failed to start broadcast', { error: error.message });
    await bot.sendMessage(chatId, `❌ Failed to start broadcast: ${error.message}`);
  }
}

/**
 * /status — Show current broadcast status.
 */
export async function handleStatus(bot, chatId) {
  if (!broadcastService.isRunning()) {
    await bot.sendMessage(chatId, '💤 No active broadcast.\n\nUse /send <message> to start one.');
    return;
  }

  const status = broadcastService.getStatus();
  const elapsed = Math.round((Date.now() - status.startedAt) / 1000);
  const minutes = Math.floor(elapsed / 60);
  const seconds = elapsed % 60;

  await bot.sendMessage(
    chatId,
    `📊 Broadcast Status\n\n` +
    `📝 Message: "${status.message}"\n` +
    `⏱ Elapsed: ${minutes}m ${seconds}s\n\n` +
    `📋 Total: ${status.total}\n` +
    `✅ Sent: ${status.sent}\n` +
    `❌ Failed: ${status.failed}\n` +
    `⏳ Pending: ${status.pending}\n` +
    `🔄 Retried: ${status.retried}`
  );
}

/**
 * /count — Show total number of customers in the CSV.
 */
export async function handleCount(bot, chatId) {
  try {
    const customers = await loadCustomers();
    await bot.sendMessage(
      chatId,
      `📋 Customer Count\n\n` +
      `Total valid numbers: ${customers.length}`
    );
  } catch (error) {
    logger.error('Failed to load customers for count', { error: error.message });
    await bot.sendMessage(chatId, `❌ Failed to load customers: ${error.message}`);
  }
}

/**
 * /stop — Stop the active broadcast.
 */
export async function handleStop(bot, chatId) {
  if (!broadcastService.isRunning()) {
    await bot.sendMessage(chatId, '💤 No active broadcast to stop.');
    return;
  }

  broadcastService.abortBroadcast();

  const status = broadcastService.getStatus();
  await bot.sendMessage(
    chatId,
    `🛑 Broadcast stopping...\n\n` +
    `✅ Sent: ${status.sent}\n` +
    `❌ Failed: ${status.failed}\n` +
    `⏳ Cancelled: ${status.pending}`
  );

  logger.info('🛑 Broadcast stopped by user via /stop');
}

/**
 * /reconnect — Manually restart the WhatsApp QR cycle.
 * Use when QR expired or WhatsApp disconnected.
 */
export async function handleReconnect(bot, chatId) {
  // If already connected, no need to reconnect
  if (session.isReady()) {
    await bot.sendMessage(
      chatId,
      '✅ WhatsApp is already connected!\n\n' +
      'No reconnection needed. Use /send <message> to broadcast.'
    );
    return;
  }

  // Show sleep status if sleeping
  const sleepStatus = getSleepStatus();
  if (sleepStatus.sleeping) {
    await bot.sendMessage(
      chatId,
      `${sleepStatus.message}\n\n🔄 Waking up and restarting QR cycle...`
    );
  } else {
    await bot.sendMessage(chatId, '🔄 Restarting WhatsApp QR cycle...\n\nA new QR code will appear shortly.');
  }

  const success = await restartQrCycle();

  if (!success) {
    await bot.sendMessage(chatId, '❌ Failed to restart. Try again in a few seconds with /reconnect.');
  }

  logger.info('🔄 WhatsApp reconnect triggered by user via /reconnect');
}

/**
 * Map of command names to their handlers.
 */
export const commandHandlers = {
  '/send': handleSend,
  '/status': handleStatus,
  '/count': handleCount,
  '/stop': handleStop,
  '/reconnect': handleReconnect,
};
