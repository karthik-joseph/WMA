import TelegramBot from 'node-telegram-bot-api';
import fs from 'fs';
import { parse } from 'csv-parse/sync';
import config from '../config/env.js';
import logger from '../services/logger.service.js';
import { parseCommand, isCommand } from './parser.js';
import { commandHandlers } from './commands.js';
import { CSV_PATH, loadCustomers } from '../customers/customer.repository.js';

let bot = null;

/**
 * Check if a Telegram user is authorized to use the bot.
 * @param {number|string} userId
 * @returns {boolean}
 */
function isAuthorized(userId) {
  return String(userId) === String(config.telegram.authorizedUserId);
}

/**
 * Initialize and start the Telegram bot listener.
 * Uses polling mode to receive messages.
 * @returns {TelegramBot} The bot instance
 */
export function initTelegram() {
  logger.info('🤖 Initializing Telegram bot...');

  bot = new TelegramBot(config.telegram.botToken, {
    polling: {
      interval: 1000,
      autoStart: true,
      params: {
        timeout: 10,
      },
    },
  });

  // Handle polling errors gracefully
  bot.on('polling_error', (error) => {
    logger.error('Telegram polling error', { error: error.message });
  });

  // Handle all incoming messages
  bot.on('message', async (msg) => {
    const chatId = msg.chat.id;
    const userId = msg.from.id;
    const text = msg.text || '';

    logger.info(`📨 Telegram message received`, {
      from: userId,
      username: msg.from.username || 'unknown',
      text: text.substring(0, 100),
      hasDocument: !!msg.document,
    });

    // Check if it's a CSV document upload
    if (msg.document) {
      // Authorization check
      if (!isAuthorized(userId)) {
        logger.warn(`🚫 Unauthorized access attempt`, { userId, username: msg.from.username });
        await bot.sendMessage(chatId, '🚫 Unauthorized. You are not allowed to use this bot.');
        return;
      }

      const fileName = msg.document.file_name || '';
      if (!fileName.toLowerCase().endsWith('.csv')) {
        await bot.sendMessage(chatId, '❌ Please send a valid customer CSV file (with `.csv` extension).');
        return;
      }

      const loadingMsg = await bot.sendMessage(chatId, '📥 Processing CSV file, please wait...');

      try {
        // Download the file from Telegram API
        const file = await bot.getFile(msg.document.file_id);
        const fileUrl = `https://api.telegram.org/file/bot${config.telegram.botToken}/${file.file_path}`;

        const response = await fetch(fileUrl);
        if (!response.ok) {
          throw new Error(`Failed to fetch file from Telegram: ${response.statusText}`);
        }

        const textContent = await response.text();

        // Validate the CSV contents before saving
        const records = parse(textContent, {
          columns: true,
          skip_empty_lines: true,
          trim: true,
        });

        if (records.length === 0) {
          throw new Error('CSV file is empty');
        }

        // Check if there's a phone column
        const firstRecord = records[0];
        const keys = Object.keys(firstRecord);
        const hasPhoneColumn = keys.some(k => k.toLowerCase() === 'phone');

        if (!hasPhoneColumn) {
          throw new Error("CSV must have a 'phone' column header (e.g. phone)");
        }

        // Save CSV to the customer repository location
        fs.writeFileSync(CSV_PATH, textContent, 'utf-8');

        // Load the new customer list to verify and count
        const validNumbers = await loadCustomers();

        await bot.deleteMessage(chatId, loadingMsg.message_id).catch(() => {});
        await bot.sendMessage(
          chatId,
          `✅ **CSV File Uploaded Successfully!**\n\n` +
          `📊 **Total Customers:** ${validNumbers.length}\n` +
          `📂 Saved as: \`customers.csv\`\n\n` +
          `You can now start a broadcast with \`/send <message>\`.`
        );
      } catch (err) {
        logger.error('Failed to process uploaded CSV', { error: err.message });
        await bot.deleteMessage(chatId, loadingMsg.message_id).catch(() => {});
        await bot.sendMessage(chatId, `❌ **Failed to update CSV file:** ${err.message}\n\nPlease check that your CSV is valid and try again.`);
      }
      return;
    }

    // Authorization check for text commands
    if (!isAuthorized(userId)) {
      logger.warn(`🚫 Unauthorized access attempt`, { userId, username: msg.from.username });
      await bot.sendMessage(chatId, '🚫 Unauthorized. You are not allowed to use this bot.');
      return;
    }

    // Check if it's a command
    if (!isCommand(text)) {
      await bot.sendMessage(
        chatId,
        '💡 Available commands:\n\n' +
        '/send <message> — Broadcast message\n' +
        '/status — Broadcast status\n' +
        '/count — Customer count\n' +
        '/stop — Stop broadcast\n' +
        '/reconnect — Restart WhatsApp QR'
      );
      return;
    }

    // Parse and execute command
    const { command, args } = parseCommand(text);

    const handler = commandHandlers[command];

    if (!handler) {
      await bot.sendMessage(
        chatId,
        `❓ Unknown command: ${command}\n\n` +
        '💡 Available commands:\n' +
        '/send <message> — Broadcast message\n' +
        '/status — Broadcast status\n' +
        '/count — Customer count\n' +
        '/stop — Stop broadcast\n' +
        '/reconnect — Restart WhatsApp QR'
      );
      return;
    }

    try {
      await handler(bot, chatId, args);
    } catch (error) {
      logger.error(`Command ${command} failed`, { error: error.message });
      await bot.sendMessage(chatId, `❌ Error executing ${command}: ${error.message}`);
    }
  });

  logger.info('✅ Telegram bot is listening for messages');

  return bot;
}

/**
 * Get the current bot instance.
 * @returns {TelegramBot|null}
 */
export function getBot() {
  return bot;
}
