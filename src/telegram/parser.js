/**
 * Telegram message parser.
 * Extracts command name and arguments from incoming message text.
 */

/**
 * Parse a Telegram message into command and arguments.
 * @param {string} text - Raw message text (e.g., "/send Hello world")
 * @returns {{ command: string|null, args: string }} Parsed command and arguments
 */
export function parseCommand(text) {
  if (!text || typeof text !== 'string') {
    return { command: null, args: '' };
  }

  const trimmed = text.trim();

  // Must start with /
  if (!trimmed.startsWith('/')) {
    return { command: null, args: trimmed };
  }

  // Split into command and the rest
  const spaceIndex = trimmed.indexOf(' ');

  if (spaceIndex === -1) {
    // Command only, no arguments (e.g., "/status")
    return {
      command: trimmed.toLowerCase(),
      args: '',
    };
  }

  const command = trimmed.substring(0, spaceIndex).toLowerCase();
  const args = trimmed.substring(spaceIndex + 1).trim();

  return { command, args };
}

/**
 * Check if a message text is a valid command.
 * @param {string} text
 * @returns {boolean}
 */
export function isCommand(text) {
  return text && typeof text === 'string' && text.trim().startsWith('/');
}
