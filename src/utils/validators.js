/**
 * Validate a phone number string.
 * Must be digits only, 10–15 characters (with country code).
 * @param {string} phone
 * @returns {boolean}
 */
export function isValidPhoneNumber(phone) {
  if (!phone || typeof phone !== 'string') {
    return false;
  }

  const cleaned = phone.trim();

  // Must be digits only after cleaning
  if (!/^\d+$/.test(cleaned)) {
    return false;
  }

  // Length check: 10–15 digits (international format with country code)
  if (cleaned.length < 10 || cleaned.length > 15) {
    return false;
  }

  return true;
}

/**
 * Normalize a phone number by removing spaces, dashes, plus signs, and parentheses.
 * @param {string} phone - Raw phone number
 * @returns {string} Cleaned phone number (digits only)
 */
export function normalizePhone(phone) {
  if (!phone || typeof phone !== 'string') {
    return '';
  }

  return phone
    .trim()
    .replace(/[\s\-\+\(\)]/g, '');
}

/**
 * Validate and normalize a phone number.
 * Returns null if the number is invalid after normalization.
 * @param {string} phone
 * @returns {string|null}
 */
export function cleanPhoneNumber(phone) {
  const normalized = normalizePhone(phone);

  if (!isValidPhoneNumber(normalized)) {
    return null;
  }

  return normalized;
}
