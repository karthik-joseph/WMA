# AGENTS.md

# Project: Telegram → WhatsApp Broadcast Automation

## Project Goal

Build a system where:

1. An admin/client sends a message in Telegram.
2. The backend listens for the Telegram message.
3. The system uses the client's authenticated WhatsApp Web session.
4. The same message is sent to 500+ customer WhatsApp numbers.
5. Sending includes batching, delays, logging, retries, and operational safety.

High-level flow:

```text
Telegram Message
       ↓
Backend Listener
       ↓
Broadcast Service
       ↓
Client WhatsApp Session
       ↓
500+ Recipients
```

---

# Primary Objective

The system must:

- Send messages from the CLIENT'S WhatsApp number.
- Use Telegram as the admin input mechanism.
- Support broadcasting to 500+ numbers.
- Be modular and production-friendly.
- Prioritize maintainability and reliability.

The system is NOT intended for marketing spam.

---

# Tech Stack

Preferred stack:

- Node.js
- Express.js
- PostgreSQL (later phase)
- CSV (MVP phase)
- Telegram Bot API
- WhatsApp Web automation
- Playwright preferred over Selenium

Language:

- JavaScript (preferred)
- TypeScript optional

---

# Engineering Principles

Always follow:

1. Modular architecture
2. Small reusable services
3. Clear folder separation
4. Environment variables for secrets
5. Logging everywhere
6. Fail gracefully
7. Avoid tightly coupled code
8. Production-ready folder design

Do NOT place all logic in one file.

---

# System Architecture

```text
Telegram Layer
      ↓
Listener Layer
      ↓
Broadcast Service
      ↓
WhatsApp Sender
      ↓
Customer Storage
      ↓
Logs / Monitoring
```

Responsibilities:

### Telegram Layer
Responsible for:

- Receiving Telegram messages
- Parsing commands
- Validating sender identity
- Triggering broadcasts

Must NOT contain WhatsApp logic.

---

### Broadcast Service

Responsible for:

- Loading customer numbers
- Executing queue logic
- Rate limiting
- Batch processing
- Retry handling
- Logging progress

Must NOT contain Telegram logic.

---

### WhatsApp Service

Responsible for:

- Client login session
- Session persistence
- Message sending
- Delivery attempt handling

Must NOT contain business logic.

---

### Storage Layer

Responsible for:

- Reading customer data
- Updating status
- Maintaining logs

Should be abstracted.

Initial storage:

```text
CSV
```

Future storage:

```text
PostgreSQL
```

---

# Folder Structure

Use this structure.

```text
project/
│
├── src/
│   │
│   ├── config/
│   │   └── env.js
│   │
│   ├── telegram/
│   │   ├── listener.js
│   │   ├── parser.js
│   │   └── commands.js
│   │
│   ├── whatsapp/
│   │   ├── login.js
│   │   ├── sender.js
│   │   └── session.js
│   │
│   ├── services/
│   │   ├── broadcast.service.js
│   │   ├── queue.service.js
│   │   ├── retry.service.js
│   │   └── logger.service.js
│   │
│   ├── customers/
│   │   ├── customers.csv
│   │   └── customer.repository.js
│   │
│   ├── logs/
│   │   ├── success.log
│   │   ├── failed.log
│   │   └── system.log
│   │
│   ├── utils/
│   │   ├── delay.js
│   │   ├── randomDelay.js
│   │   └── validators.js
│   │
│   └── app.js
│
├── .env
├── .gitignore
├── package.json
└── AGENTS.md
```

---

# Required Features

## 1. Telegram Listener

Must:

- Listen for Telegram messages
- Support commands

Commands:

```text
/send <message>
```

Broadcast message.

```text
/status
```

Show broadcast status.

```text
/count
```

Show total customers.

```text
/stop
```

Stop active broadcast.

---

## 2. Authorization

Only approved Telegram users can send messages.

Required:

```text
AUTHORIZED_TELEGRAM_USER_ID
```

Reject unauthorized senders.

Never allow public broadcasting.

---

## 3. WhatsApp Authentication

Requirements:

- QR login support
- Session persistence
- Reuse session after restart
- Automatic reconnect if possible

The system MUST send messages from the client's own WhatsApp account.

Do not require QR scanning every restart.

---

## 4. Customer Data

Initial format:

CSV

Example:

```csv
phone
919876543210
919123456789
919999999999
```

Validation required:

- remove spaces
- remove invalid numbers
- normalize format

---

## 5. Broadcast Engine

Responsibilities:

- sequential sending
- batching
- retry logic
- cooldowns
- progress tracking

Pseudo-flow:

```text
Load customers
       ↓
Queue messages
       ↓
Send one-by-one
       ↓
Apply delays
       ↓
Log result
       ↓
Continue
```

---

# Rate Limiting Rules

Never send too aggressively.

Required behavior:

### Between messages

Random delay:

```text
3–8 seconds
```

### Between batches

After:

```text
20–40 messages
```

Cooldown:

```text
1–5 minutes
```

The agent should implement delay utilities.

Avoid rigid predictable intervals.

Use randomized timing.

---

# Retry Strategy

Failed messages:

Retry:

```text
maximum: 2 attempts
```

Retry only transient failures.

Log permanent failures.

---

# Logging Requirements

Must log:

```text
timestamp
phone number
message id
status
error
attempt count
```

Example:

```text
2026-05-23 10:32:11
919876543210
SUCCESS
```

Failure example:

```text
2026-05-23 10:34:20
919999999999
FAILED
invalid_number
```

---

# Environment Variables

Store all secrets in `.env`

Example:

```env
TELEGRAM_BOT_TOKEN=

AUTHORIZED_TELEGRAM_USER_ID=

PORT=3000

NODE_ENV=development
```

Never hardcode secrets.

---

# Coding Rules

Agent MUST:

- Prefer async/await
- Avoid callback nesting
- Use services pattern
- Use dependency separation
- Add error handling
- Add descriptive logging
- Keep functions small

Avoid:

- giant files
- duplicated logic
- business logic inside controllers
- hardcoded constants

---

# Error Handling Rules

Every async operation must use:

```text
try/catch
```

Failures must not crash system.

Graceful degradation preferred.

Example:

```text
Telegram failure → continue app

Single WhatsApp send failure → log + continue
```

Never terminate entire broadcast due to one recipient failure.

---

# Implementation Order

Build in this exact order.

Phase 1:

```text
Telegram bot works
```

Phase 2:

```text
WhatsApp login works
```

Phase 3:

```text
Send message to one number
```

Phase 4:

```text
Read CSV customers
```

Phase 5:

```text
Broadcast to 5 numbers
```

Phase 6:

```text
Add delay system
```

Phase 7:

```text
Add logging
```

Phase 8:

```text
Add retry system
```

Phase 9:

```text
Scale to 500+
```

Never skip phases.

---

# Testing Requirements

Before scaling:

Test:

```text
1 recipient
```

Then:

```text
5 recipients
```

Then:

```text
20 recipients
```

Only after success:

```text
500+
```

Agent must avoid large-scale sending during development.

---

# Non Goals

Do NOT implement:

- spam blasting
- multi-account rotation
- CAPTCHA bypassing
- anti-ban circumvention
- mass scraping

---

# Deliverable Expectations

The codebase should be:

- modular
- understandable
- production-friendly
- easy to extend
- easy to debug

Prioritize maintainability over shortcuts.