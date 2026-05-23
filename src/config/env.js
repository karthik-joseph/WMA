import dotenv from 'dotenv';

dotenv.config();

/**
 * Centralized configuration loaded from environment variables.
 * Fails fast if required variables are missing.
 */

const required = ['TELEGRAM_BOT_TOKEN', 'AUTHORIZED_TELEGRAM_USER_ID'];

for (const key of required) {
  if (!process.env[key]) {
    console.error(`❌ Missing required environment variable: ${key}`);
    console.error('   Please update your .env file and try again.');
    process.exit(1);
  }
}

const config = Object.freeze({
  telegram: {
    botToken: process.env.TELEGRAM_BOT_TOKEN,
    authorizedUserId: process.env.AUTHORIZED_TELEGRAM_USER_ID,
  },
  server: {
    port: parseInt(process.env.PORT, 10) || 3000,
    httpToken: process.env.HTTP_TOKEN || '', // Secure token for browser access
  },
  env: process.env.NODE_ENV || 'development',
  isDev: (process.env.NODE_ENV || 'development') === 'development',
});

export default config;
