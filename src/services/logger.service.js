import winston from 'winston';
import DailyRotateFile from 'winston-daily-rotate-file';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Ensure logs directory exists
const logsDir = path.join(__dirname, '..', 'logs');
if (!fs.existsSync(logsDir)) {
  fs.mkdirSync(logsDir, { recursive: true });
}

/**
 * Log rotation config:
 * - maxSize: 10MB per file — once a file hits this, a new one is created
 * - maxFiles: '30d' — logs older than 30 days are auto-deleted
 * - datePattern: files named like system-2026-05-23.log
 *
 * This prevents logs from eating all your disk space in production.
 */
const ROTATION_CONFIG = {
  maxSize: '10m',      // 10MB per file
  maxFiles: '30d',     // Keep 30 days of logs, auto-delete older
  datePattern: 'YYYY-MM-DD',
  zippedArchive: true, // Compress old logs to save space
};

/**
 * Helper to mask phone numbers for PII privacy in logs.
 * Keeping the country code/prefix and last few digits visible for troubleshooting.
 * Example: '919400862726' -> '91940****726'
 */
function maskPhoneNumber(phone) {
  if (!phone || typeof phone !== 'string') return phone;
  if (phone.length < 8) return phone;
  const visibleStart = 5;
  const visibleEnd = 3;
  const maskLength = phone.length - (visibleStart + visibleEnd);
  if (maskLength <= 0) return phone;
  return (
    phone.substring(0, visibleStart) +
    '*'.repeat(maskLength) +
    phone.substring(phone.length - visibleEnd)
  );
}

/**
 * Custom log format for message delivery logs.
 * Format: timestamp | phone | status | error | attempt
 */
const messageLogFormat = winston.format.printf(({ timestamp, phone, status, error, attempt, message }) => {
  if (phone) {
    return `${timestamp} | ${phone} | ${status} | ${error || 'none'} | attempt:${attempt || 1}`;
  }
  return `${timestamp} | ${message}`;
});

/**
 * System logger — logs all application events.
 * Writes to console + rotating system log file.
 */
const systemLogger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(
    winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    winston.format.errors({ stack: true })
  ),
  transports: [
    // Console output (colorized for development)
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.printf(({ timestamp, level, message, ...meta }) => {
          const metaStr = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : '';
          return `${timestamp} [${level}]: ${message}${metaStr}`;
        })
      ),
    }),
    // Rotating system log file
    new DailyRotateFile({
      filename: path.join(logsDir, 'system-%DATE%.log'),
      ...ROTATION_CONFIG,
      format: winston.format.combine(
        winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
        winston.format.json()
      ),
    }),
  ],
});

/**
 * Success logger — logs successful message deliveries.
 * Rotates daily, keeps 30 days.
 */
const successLogger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(
    winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    messageLogFormat
  ),
  transports: [
    new DailyRotateFile({
      filename: path.join(logsDir, 'success-%DATE%.log'),
      ...ROTATION_CONFIG,
    }),
  ],
});

/**
 * Failed logger — logs failed message deliveries.
 * Rotates daily, keeps 30 days.
 */
const failedLogger = winston.createLogger({
  level: 'error',
  format: winston.format.combine(
    winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    messageLogFormat
  ),
  transports: [
    new DailyRotateFile({
      filename: path.join(logsDir, 'failed-%DATE%.log'),
      ...ROTATION_CONFIG,
    }),
  ],
});

/**
 * Unified logger interface for the entire application.
 */
const logger = {
  /**
   * Log a general system event.
   */
  info: (message, meta = {}) => {
    systemLogger.info(message, meta);
  },

  /**
   * Log a system warning.
   */
  warn: (message, meta = {}) => {
    systemLogger.warn(message, meta);
  },

  /**
   * Log a system error.
   */
  error: (message, meta = {}) => {
    systemLogger.error(message, meta);
  },

  /**
   * Log a successful message delivery.
   * @param {string} phone - Recipient phone number
   * @param {number} attempt - Attempt number (1-based)
   */
  logSuccess: (phone, attempt = 1) => {
    const masked = maskPhoneNumber(phone);
    successLogger.info('delivery', { phone: masked, status: 'SUCCESS', attempt });
    systemLogger.info(`✅ Message sent to ${masked}`, { status: 'SUCCESS', attempt });
  },

  /**
   * Log a failed message delivery.
   * @param {string} phone - Recipient phone number
   * @param {string} error - Error description
   * @param {number} attempt - Attempt number (1-based)
   */
  logFailure: (phone, error, attempt = 1) => {
    const masked = maskPhoneNumber(phone);
    failedLogger.error('delivery', { phone: masked, status: 'FAILED', error, attempt });
    systemLogger.error(`❌ Failed to send to ${masked}: ${error}`, { status: 'FAILED', attempt });
  },
};

export default logger;
