# Social Media Accountability Bot

A Chrome extension + Go backend that notifies your accountability buddy on Telegram whenever you visit social media sites.

## How It Works

1. You navigate to a blocked social media site
2. The extension shows a warning overlay and asks you to set a timer
3. Your Telegram buddy is notified that you started a session
4. When your timer expires, the extension asks if you want to keep going
5. If you do, your buddy gets a Telegram message with Approve / Deny buttons
6. If they deny it, the tab gets blocked

## Setup

### 1. Create a Telegram Bot

1. Message [@BotFather](https://t.me/BotFather) on Telegram and create a new bot
2. Copy the bot token

### 2. Run the Backend

```bash
cd backend
export TELEGRAM_BOT_TOKEN="your-bot-token-here"
go run main.go
```

The server starts on port `8080` by default. Override with `PORT=XXXX`.

### 3. Register Your Accountability Buddy

Have your buddy send `/start` to your Telegram bot. They need a public Telegram username.

### 4. Install the Extension

1. Open `chrome://extensions/` in Chrome
2. Enable **Developer mode** (top right toggle)
3. Click **Load unpacked** and select the `extension/` directory
4. Click the extension icon in your toolbar
5. Enter your buddy's Telegram username and click **Verify**
6. Configure sites, timer duration, and daily limits
7. Click **Save Settings**

## Configuration

| Setting | Description | Default |
|---|---|---|
| Buddy Username | Telegram username of your accountability buddy | — |
| Backend URL | URL where the Go server is running | `http://localhost:8080` |
| Timer Minutes | Session duration before buddy approval is required | 5 min |
| Max Sessions/Day | Daily session limit (0 = unlimited) | 0 |
| Max Minutes/Day | Daily time limit (0 = unlimited) | 0 |
| Blocked Sites | List of domains to monitor | Facebook, Instagram, X, TikTok, Reddit, YouTube, Snapchat, LinkedIn, Pinterest |

## Project Structure

```
backend/        # Go HTTP server + Telegram bot integration
extension/      # Chrome extension (Manifest v3)
  manifest.json
  background.js # Service worker — core detection and timer logic
  content.js    # Overlay UI injected into blocked pages
  popup.html/js # Settings UI
```

## API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| GET | `/buddy/lookup?username=xxx` | Check if a buddy is registered |
| POST | `/session/start` | Notify buddy of a new session |
| POST | `/session/request-approval` | Request buddy approval to continue |
| GET | `/session/approval-status?sessionId=xxx` | Poll for buddy's decision |

## Notes

- The backend uses in-memory storage — buddy registrations and sessions are lost on restart
- Only one active social media session is tracked at a time
- Daily limits reset at midnight local time
