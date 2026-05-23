import express from 'express';
import config from './config/env.js';
import logger from './services/logger.service.js';
import { initWhatsApp, getQrStatus } from './whatsapp/login.js';
import { initTelegram, getBot } from './telegram/listener.js';
import session from './whatsapp/session.js';

/**
 * WMA — WhatsApp Message Automation
 *
 * Entry point that initializes all system components in order:
 * 1. Configuration (validated on import)
 * 2. Logger (initialized on import)
 * 3. Express health-check server (includes /qr endpoint)
 * 4. Telegram bot listener (started FIRST so QR can be sent to Telegram)
 * 5. WhatsApp Web client (QR scan on first run — sent to Telegram + HTTP)
 */

async function main() {
  logger.info('🚀 WMA — WhatsApp Message Automation starting...');
  logger.info(`📋 Environment: ${config.env}`);

  // ── Step 1: Start Express server ───────────────────────────
  const app = express();

  app.get('/', (req, res) => {
    res.json({
      status: 'running',
      service: 'WMA — WhatsApp Message Automation',
      whatsapp: session.getState(),
      uptime: Math.round(process.uptime()),
    });
  });

  app.get('/health', (req, res) => {
    const isHealthy = session.isReady();
    res.status(isHealthy ? 200 : 503).json({
      healthy: isHealthy,
      whatsapp: session.getState(),
      uptime: Math.round(process.uptime()),
    });
  });

  // ── Token Authentication Middleware ───────────────────────
  const authenticateToken = (req, res, next) => {
    if (config.server.httpToken) {
      const token = req.query.token;
      if (token !== config.server.httpToken) {
        logger.warn('🚫 Unauthorized HTTP access attempt to QR routes');
        return res.status(401).send(`
          <html>
            <head><title>401 Unauthorized</title></head>
            <body style="font-family: sans-serif; text-align: center; padding: 60px; background: #1a1a2e; color: #ff5722;">
              <h1>🚫 Access Denied</h1>
              <p style="font-size: 18px; color: #ccc;">This server is protected by a secure HTTP token.</p>
              <p style="color: #888;">Please supply the correct token parameter: <code>/qr?token=your_token</code></p>
            </body>
          </html>
        `);
      }
    }
    next();
  };

  /**
   * GET /qr — Serves the WhatsApp QR code as an HTML page.
   *
   * In production (VPS/cloud), you can open this URL in any browser
   * to see the QR code and scan it with your phone.
   *
   * The QR is also automatically sent to your Telegram chat.
   */
  app.get('/qr', authenticateToken, (req, res) => {
    const { pending, dataUrl, sleeping, sleepEndsAt, qrAttempt, maxAttempts } = getQrStatus();
    const tokenQuery = config.server.httpToken ? `?token=${config.server.httpToken}` : '';

    // Sleeping state
    if (sleeping) {
      const endsAt = sleepEndsAt ? new Date(sleepEndsAt).toLocaleTimeString() : 'unknown';
      res.send(`
        <html>
          <head><title>WMA — Sleeping</title></head>
          <body style="font-family: sans-serif; text-align: center; padding: 60px; background: #1a1a2e; color: #e0e0e0;">
            <h1>😴 Server is sleeping</h1>
            <p>QR code expired after ${maxAttempts} attempts.</p>
            <p>Auto-restart at: <strong>${endsAt}</strong></p>
            <br/>
            <a href="/qr/restart${tokenQuery}" style="display: inline-block; padding: 14px 32px; background: #4CAF50; color: white; text-decoration: none; border-radius: 8px; font-size: 18px;">🔄 Restart Now</a>
            <p style="color: #888; margin-top: 30px;">Or send /reconnect in Telegram</p>
            <script>setTimeout(() => location.reload(), 10000);</script>
          </body>
        </html>
      `);
      return;
    }

    // Connected state
    if (!pending || !dataUrl) {
      res.send(`
        <html>
          <head><title>WMA — QR Status</title></head>
          <body style="font-family: sans-serif; text-align: center; padding: 60px; background: #1a1a2e; color: #e0e0e0;">
            <h1>${session.isReady() ? '✅ WhatsApp is connected' : '⏳ No QR code available'}</h1>
            <p>${session.isReady()
              ? 'Session is active. No QR scan needed.'
              : 'Waiting for WhatsApp to generate a QR code. Refresh this page in a few seconds.'
            }</p>
            <p style="color: #888; margin-top: 30px;">Status: ${session.getState()}</p>
            <script>setTimeout(() => location.reload(), 5000);</script>
          </body>
        </html>
      `);
      return;
    }

    // QR code available
    res.send(`
      <html>
        <head><title>WMA — Scan QR Code</title></head>
        <body style="font-family: sans-serif; text-align: center; padding: 40px; background: #1a1a2e; color: #e0e0e0;">
          <h1>📱 Scan with WhatsApp</h1>
          <p style="font-size: 18px; color: #ffa726;">Attempt ${qrAttempt}/${maxAttempts} — ⏱ Expires in ~2 minutes</p>
          <img src="${dataUrl}" style="max-width: 400px; border-radius: 12px; margin: 20px auto;" />
          <p>Open WhatsApp → Settings → Linked Devices → Link a Device</p>
          ${maxAttempts - qrAttempt <= 3 ? '<p style="color: #ff5722; font-weight: bold;">⚠️ Running low on attempts! Server will sleep after ' + (maxAttempts - qrAttempt) + ' more.</p>' : ''}
          <p style="color: #888; margin-top: 20px;">This page auto-refreshes every 5 seconds.</p>
          <script>setTimeout(() => location.reload(), 5000);</script>
        </body>
      </html>
    `);
  });

  /**
   * GET /qr/restart — Manually restart the QR cycle from a browser.
   * Useful when the server is sleeping or disconnected.
   */
  app.get('/qr/restart', authenticateToken, async (req, res) => {
    const { restartQrCycle: restart } = await import('./whatsapp/login.js');
    logger.info('🔄 QR restart triggered via HTTP /qr/restart');

    restart(); // Don't await — let it run in background

    const redirectUrl = config.server.httpToken ? `/qr?token=${config.server.httpToken}` : '/qr';
    res.redirect(redirectUrl);
  });

  app.listen(config.server.port, () => {
    logger.info(`🌐 Server running on http://localhost:${config.server.port}`);
  });

  // ── Step 2: Initialize Telegram bot FIRST ──────────────────
  // (So the bot is ready to receive the QR code image)
  let telegramBot = null;
  try {
    telegramBot = initTelegram();
    logger.info('✅ Telegram bot initialized');
  } catch (error) {
    logger.error('❌ Telegram bot initialization failed', { error: error.message });
    process.exit(1); // Telegram is critical — can't operate without it
  }

  // ── Step 3: Initialize WhatsApp (passes Telegram bot for QR delivery) ──
  const qrUrl = config.server.httpToken 
    ? `http://localhost:${config.server.port}/qr?token=${config.server.httpToken}`
    : `http://localhost:${config.server.port}/qr`;

  logger.info('📱 Starting WhatsApp Web client...');
  logger.info('   If this is your first run, a QR code will appear below.');
  logger.info('   It will also be sent to your Telegram chat.');
  logger.info(`   And available at: ${qrUrl}`);
  logger.info('');

  try {
    // Pass bot + chatId so QR can be sent to Telegram in production
    await initWhatsApp(telegramBot, config.telegram.authorizedUserId);
    logger.info('✅ WhatsApp client initialized');
  } catch (error) {
    logger.error('❌ WhatsApp initialization failed', { error: error.message });
    logger.error('   The system will continue running. WhatsApp may reconnect automatically.');
    logger.error('   You can also restart the application to try again.');
  }

  // ── Startup complete ───────────────────────────────────────
  logger.info('');
  logger.info('═══════════════════════════════════════════════');
  logger.info('  ✅ WMA is fully operational');
  logger.info('  📱 WhatsApp: ' + session.getState());
  logger.info('  🤖 Telegram: listening for commands');
  logger.info(`  🌐 Health:   http://localhost:${config.server.port}/health`);
  logger.info(`  📷 QR Code:  ${qrUrl}`);
  logger.info('═══════════════════════════════════════════════');
  logger.info('');
  logger.info('💡 Send /send <message> to your Telegram bot to start a broadcast');
}

// ── Graceful shutdown ──────────────────────────────────────────
process.on('SIGINT', async () => {
  logger.info('🛑 Shutting down gracefully...');

  try {
    const client = session.getClient();
    if (client) {
      await client.destroy();
      logger.info('📱 WhatsApp client destroyed');
    }
  } catch (error) {
    logger.error('Error during shutdown', { error: error.message });
  }

  process.exit(0);
});

process.on('unhandledRejection', (reason, promise) => {
  logger.error('Unhandled promise rejection', {
    reason: reason?.message || String(reason),
  });
});

process.on('uncaughtException', (error) => {
  logger.error('Uncaught exception', { error: error.message, stack: error.stack });
  // Don't exit — try to keep running
});

// ── Start ──────────────────────────────────────────────────────
main().catch((error) => {
  console.error('Fatal startup error:', error);
  process.exit(1);
});
