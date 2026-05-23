import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { parse } from 'csv-parse/sync';
import { cleanPhoneNumber } from '../utils/validators.js';
import logger from '../services/logger.service.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const CSV_PATH = path.join(__dirname, 'customers.csv');

/**
 * Load and validate customer phone numbers from the CSV file.
 *
 * Reads the CSV, normalizes each phone number, filters out invalid entries,
 * and returns an array of clean phone number strings.
 *
 * @returns {Promise<string[]>} Array of validated phone numbers
 * @throws {Error} If the CSV file cannot be read
 */
export async function loadCustomers() {
  logger.info(`📂 Loading customers from ${CSV_PATH}`);

  // Check file exists
  if (!fs.existsSync(CSV_PATH)) {
    throw new Error(`Customer CSV file not found: ${CSV_PATH}`);
  }

  // Read and parse CSV
  const fileContent = fs.readFileSync(CSV_PATH, 'utf-8');

  const records = parse(fileContent, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
  });

  // Validate and normalize phone numbers
  const validNumbers = [];
  const invalidNumbers = [];

  for (const record of records) {
    const phone = record.phone || record.Phone || record.PHONE || '';
    const cleaned = cleanPhoneNumber(phone);

    if (cleaned) {
      // Deduplicate
      if (!validNumbers.includes(cleaned)) {
        validNumbers.push(cleaned);
      }
    } else {
      invalidNumbers.push(phone);
    }
  }

  // Log results
  logger.info(`📋 Loaded ${validNumbers.length} valid numbers`);

  if (invalidNumbers.length > 0) {
    logger.warn(`⚠️ Skipped ${invalidNumbers.length} invalid numbers`, {
      invalid: invalidNumbers.slice(0, 10), // Log first 10 for debugging
    });
  }

  return validNumbers;
}

/**
 * Get the total count of customers without loading all data.
 * @returns {Promise<number>}
 */
export async function getCustomerCount() {
  const customers = await loadCustomers();
  return customers.length;
}
