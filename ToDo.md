# EmoMail ToDo

## Styling

## Bugs/Fixes
- [ ] Add the `CLAUDE_CODE_OAUTH_TOKEN` GitHub secret, then trigger one manual run. The subscription path has only been tested with a fake `claude` and an invalid token.
- [ ] Replace `ANTHROPIC_API_KEY` with `CLAUDE_CODE_OAUTH_TOKEN` in `.env.example` and `.env`.
- [ ] Renew the token every year. An expired token, or a used-up subscription limit, means no email that day.

## MVP Features

## IceBox Features
- [ ] The repeat check only catches the same word (ignoring case and accents). Variants such as "gigil sa …" are only blocked by the prompt.
