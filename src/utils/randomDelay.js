import { delay } from './delay.js';

/**
 * Generate a random integer between min and max (inclusive).
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function randomBetween(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/**
 * Get a random delay between messages (3–8 seconds).
 * Converts to milliseconds.
 * @returns {number} Delay in milliseconds
 */
export function getMessageDelay() {
  return randomBetween(3, 8) * 1000;
}

/**
 * Get a random batch cooldown (1–5 minutes).
 * Converts to milliseconds.
 * @returns {number} Cooldown in milliseconds
 */
export function getBatchCooldown() {
  return randomBetween(1, 5) * 60 * 1000;
}

/**
 * Get a random batch size (20–40 messages per batch).
 * @returns {number}
 */
export function getBatchSize() {
  return randomBetween(20, 40);
}

/**
 * Wait for a random delay between messages.
 * @returns {Promise<number>} The actual delay used (ms)
 */
export async function waitMessageDelay() {
  const ms = getMessageDelay();
  await delay(ms);
  return ms;
}

/**
 * Wait for a random batch cooldown.
 * @returns {Promise<number>} The actual cooldown used (ms)
 */
export async function waitBatchCooldown() {
  const ms = getBatchCooldown();
  await delay(ms);
  return ms;
}
