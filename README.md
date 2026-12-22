# EmoMail

An email that delivers a **word of the day** from any language — an emotion, a social situation, a behavior, a vibe, a piece of internet slang — with a passage from literature that brings it to life.

Powered by [Claude](https://anthropic.com) and sent via [Resend](https://resend.com). Runs automatically on Sundays and Wednesdays via GitHub Actions.

---

## How It Works

1. GitHub Actions triggers the workflow on Sundays and Wednesdays at 12:00 UTC
2. The script picks a random category and runs Claude Code (`claude -p`, with web search) to choose a word + a literary example. It retries if the word is already in `history.json`
3. The email is formatted and sent via Resend to your inbox

---

## Setup

### 1. Fork or clone this repo

### 2. Get your credentials

- **Claude subscription token** — run `claude setup-token` and sign in with the Claude account whose subscription should pay for this. Check which account the browser is signed in to first. The token lasts one year and is shown once; when it expires, runs fail until you replace it
- **Resend API key** — [resend.com](https://resend.com) (free tier: 3,000 emails/month)

### 3. Set up your sender address in Resend

By default, the email sends from `EmoMail <onboarding@resend.dev>` (Resend's shared test address). To use your own address, [verify a domain in Resend](https://resend.com/docs/send-with-custom-domain) and set the `FROM_EMAIL` secret.

### 4. Add GitHub Actions secrets

In your repo, go to **Settings → Secrets and variables → Actions** and add:

| Secret | Description |
|---|---|
| `CLAUDE_CODE_OAUTH_TOKEN` | Token from `claude setup-token` |
| `RESEND_API_KEY` | Your Resend API key |
| `RECIPIENT_EMAIL` | Email address to receive the daily mail |
| `FROM_EMAIL` | *(Optional)* Sender address, e.g. `EmoMail <hello@yourdomain.com>`. Defaults to `onboarding@resend.dev` |

### 5. Enable GitHub Actions

GitHub Actions is enabled by default on public repos. On private repos, ensure it's enabled under **Settings → Actions → General**.

### 6. Test it manually

Go to **Actions → Daily EmoMail → Run workflow** to trigger a test send without waiting for the next scheduled run.

---

## Local Development

```bash
cp .env.example .env
# Fill in your keys in .env

npm install
npm run dev   # sends a real email
npm test      # uses a fake `claude`; no usage, no email
```

`.env` needs `CLAUDE_CODE_OAUTH_TOKEN`. The script never falls back to the Claude account you are logged in to locally, and it ignores `ANTHROPIC_API_KEY`.

---

## Customize

- **Schedule**: Edit the `cron` expression in [`.github/workflows/daily-email.yml`](.github/workflows/daily-email.yml). Use [crontab.guru](https://crontab.guru) to build your expression.
- **Email style**: The HTML template is in [`src/index.ts`](src/index.ts) in the `buildEmailHtml` function.
- **Prompt**: The Claude prompt is in `buildPrompt()`, the categories in `CATEGORIES`, and the output fields in `SCHEMA`, all in [`src/index.ts`](src/index.ts).
