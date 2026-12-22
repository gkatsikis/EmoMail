import 'dotenv/config';
import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Resend } from 'resend';

const HISTORY_FILE = path.resolve('history.json');

interface HistoryEntry {
  emotion: string;
  date: string;
}

function readHistory(): string[] {
  if (!fs.existsSync(HISTORY_FILE)) return [];
  const entries: HistoryEntry[] = JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf-8'));
  return entries.map((e) => e.emotion);
}

function appendToHistory(emotion: string): void {
  const existing: HistoryEntry[] = fs.existsSync(HISTORY_FILE)
    ? JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf-8'))
    : [];
  existing.push({ emotion, date: new Date().toISOString().split('T')[0] });
  fs.writeFileSync(HISTORY_FILE, JSON.stringify(existing, null, 2) + '\n');
}

export interface EmotionContent {
  emotion: string;
  romanization: string;
  pronunciation: string;
  wordType: string;
  description: string;
  etymology: string;
  culturalContext: string;
  literaryExample: {
    work: string;
    author: string;
    excerpt: string;
    analysis: string;
  };
}

// Picked in code: a fixed prompt settles into one mood no matter what it asks for.
const CATEGORIES = [
  'social awkwardness',
  'etiquette and face-saving',
  'attraction and repulsion',
  'annoyance and pettiness',
  'a personality or vibe',
  'work and burnout',
  'humor and teasing',
  'family and friendship dynamics',
  'body sensations',
  'pride and envy',
  'modern internet slang',
  'joy and mischief',
];

const text = (description: string) => ({ type: 'string', description });
const object = (properties: Record<string, unknown>) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

const SCHEMA = object({
  emotion: text('the word or phrase, in its native script'),
  romanization: text(
    "standard romanization with tone marks or diacritics, e.g. 'nèihào'. Empty string if the word already uses the Latin alphabet."
  ),
  pronunciation: text(
    "phonetic guide using simple English syllables, e.g. 'sow-DAH-jee'. Capitalize the stressed syllable, if the language has one."
  ),
  wordType: text("grammatical category, e.g. 'noun', 'adjective', 'verb', 'noun phrase', 'internet slang'"),
  description: text('what the word means, when it comes up, and why it is worth noticing. 3 sentences at most.'),
  etymology: text(
    'the language, the root words, and how the meaning evolved. For slang, roughly when and where it spread. Only what you know or confirmed by search. 2 sentences at most.'
  ),
  culturalContext: text('who uses it and how it shows up in daily life. 2 sentences at most.'),
  literaryExample: object({
    work: text('title of the poem, novel, play, or story'),
    author: text("author's full name"),
    excerpt: text('an accurate, real quote (1-4 lines) from the work'),
    analysis: text('how the passage illustrates the word and what a reader can learn from it. 3 sentences at most.'),
  }),
});

function buildPrompt(category: string, pastEmotions: string[]): string {
  const today = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

  return `Today is ${today}. Choose the "word of the day" for a newsletter about emotional vocabulary and literature.

Choose a real word or set phrase, from any language, that names something people recognize but English has no tidy word for. It does not have to be an emotion: it can be a social situation, a behavior, a type of person or vibe, a bodily reaction, an etiquette ritual, or internet slang.

Today's category: ${category}. Stay inside it.

These show the range; do not pick them: 性缩力, 心塞, 内耗, 活人感, Fremdschämen, l'esprit de l'escalier, pena ajena, farginen, 기분, تعارف, دمه ثقيل / دمه خفيف.

Some of them, including the Chinese ones, are modern internet slang rather than traditional vocabulary. Words like that are just as welcome as old ones, and the newest may be missing from what you already know. When the category could suit current slang, use web search to look for terms people are using now, searching in the word's own language. Also search to confirm the usage and meaning of any word you are not certain about.

Rules:
- It must be in actual use by native speakers. Never coin a word, or build a phrase by adding to a known one.
- Funny, petty, awkward, crude, sexual or mundane are all welcome. Avoid nostalgia, longing, melancholy, impermanence and wistful beauty.
- Avoid the usual "untranslatable words" listicle picks.
- Do not reuse a word from the used list, a variant of it, a phrase built on it, or the same word in another script.

The literary example should illustrate the situation or feeling; it does not need to contain the word. Quote only a real passage you are sure of, from a work you can name. Never invent or approximate a quote; if unsure, choose a different work or check it with web search.

State origins, dates and first uses only if you are sure of them or confirmed them with web search. Otherwise leave them out: a short, certain etymology is better than a detailed guess, and never hedge with "may" or "possibly".

The sentence limits on each field are hard limits. Count the sentences before you answer, and cut examples first.

Write in plain text, with no HTML, Markdown or source links.

Used list: ${pastEmotions.join(', ') || '(none)'}`;
}

// Runs Claude Code on the subscription token instead of calling the metered API.
function askClaude(prompt: string): EmotionContent {
  const token = process.env.CLAUDE_CODE_OAUTH_TOKEN;
  if (!token) {
    throw new Error('CLAUDE_CODE_OAUTH_TOKEN environment variable is required (create one with `claude setup-token`)');
  }

  // An empty config dir and a minimal env keep the run off any other Claude login on
  // this machine, off ANTHROPIC_API_KEY (which would win over the token), and keep
  // the other secrets away from a process that reads the web.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'emomail-'));
  try {
    const run = spawnSync(
      'claude',
      [
        '-p',
        '--model', 'claude-sonnet-4-6',
        '--output-format', 'json',
        '--json-schema', JSON.stringify(SCHEMA),
        '--tools', 'WebSearch',
        '--allowedTools', 'WebSearch',
        '--no-session-persistence',
      ],
      {
        input: prompt,
        cwd: dir,
        env: {
          PATH: process.env.PATH,
          HOME: process.env.HOME,
          CLAUDE_CONFIG_DIR: dir,
          CLAUDE_CODE_OAUTH_TOKEN: token,
        },
        encoding: 'utf-8',
        timeout: 5 * 60_000,
        maxBuffer: 10 * 1024 * 1024,
      }
    );
    console.log('Raw model output:\n', run.stdout);
    if (run.stderr) console.error('Claude stderr:\n', run.stderr);
    if (run.error) throw run.error;

    const result = JSON.parse(run.stdout);
    if (run.status !== 0 || result.is_error || !result.structured_output) {
      throw new Error(`Claude run failed (exit ${run.status}): ${result.result ?? 'no structured output'}`);
    }
    return result.structured_output as EmotionContent;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// Ignores case, accents, spacing and punctuation, so "Yūgen no ma" matches "yugen no ma".
const normalize = (word: string) =>
  word.normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();

export function generateEmotionContent(pastEmotions: string[]): EmotionContent {
  const used = [...pastEmotions];
  let lastErr: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const category = CATEGORIES[Math.floor(Math.random() * CATEGORIES.length)];
    console.log(`Attempt ${attempt}/3, category: ${category}`);
    try {
      const content = askClaude(buildPrompt(category, used));
      const seen = new Set(used.map(normalize));
      const repeat = [content.emotion, content.romanization].some((w) => w && seen.has(normalize(w)));
      if (!repeat) return content;
      used.push(content.emotion);
      throw new Error(`"${content.emotion}" was already used`);
    } catch (err) {
      lastErr = err;
      console.error(`Attempt ${attempt}/3 failed:`, err);
    }
  }
  throw lastErr;
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function buildEmailHtml(raw: EmotionContent, date: string): string {
  // The text can carry content from web pages, so escape every string before it reaches the HTML.
  const content: EmotionContent = JSON.parse(JSON.stringify(raw), (_key, v) =>
    typeof v === 'string' ? escapeHtml(v) : v
  );
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>EmoMail — ${content.emotion}</title>
</head>
<body style="margin:0;padding:0;background-color:#0f0f13;font-family:'Georgia',serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#0f0f13;">
    <tr>
      <td align="center" style="padding:40px 20px;">
        <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;">

          <!-- Header -->
          <tr>
            <td style="padding-bottom:32px;border-bottom:1px solid #2a2a35;">
              <p style="margin:0;font-size:12px;letter-spacing:4px;text-transform:uppercase;color:#7b6f8e;font-family:'Helvetica Neue',sans-serif;">EmoMail</p>
              <p style="margin:8px 0 0;font-size:12px;color:#4a4a5a;font-family:'Helvetica Neue',sans-serif;">${date}</p>
            </td>
          </tr>

          <!-- Word of the Day -->
          <tr>
            <td style="padding-top:40px;padding-bottom:8px;">
              <p style="margin:0;font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#7b6f8e;font-family:'Helvetica Neue',sans-serif;">word of the day</p>
            </td>
          </tr>
          <tr>
            <td style="padding-bottom:24px;">
              <h1 style="margin:0;font-size:48px;color:#e8e0f0;font-weight:normal;font-style:italic;line-height:1.1;">${content.emotion}</h1>
              <p style="margin:8px 0 0;font-size:14px;color:#7b6f8e;font-family:'Helvetica Neue',sans-serif;font-style:italic;letter-spacing:0.5px;">[ ${content.romanization ? `${content.romanization} · ` : ''}${content.pronunciation} ]</p>
              <p style="margin:8px 0 0;font-size:12px;color:#4a4a5a;font-family:'Helvetica Neue',sans-serif;letter-spacing:1px;text-transform:uppercase;">${content.wordType}</p>
            </td>
          </tr>
          <tr>
            <td style="padding-bottom:40px;border-bottom:1px solid #2a2a35;">
              <p style="margin:0;font-size:16px;line-height:1.8;color:#b8aec8;">${content.description}</p>
            </td>
          </tr>

          <!-- Etymology & Cultural Context -->
          <tr>
            <td style="padding-top:40px;padding-bottom:16px;">
              <p style="margin:0;font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#7b6f8e;font-family:'Helvetica Neue',sans-serif;">origin &amp; culture</p>
            </td>
          </tr>
          <tr>
            <td style="padding-bottom:40px;border-bottom:1px solid #2a2a35;">
              <p style="margin:0 0 12px;font-size:15px;line-height:1.75;color:#b8aec8;">${content.etymology}</p>
              <p style="margin:0;font-size:15px;line-height:1.75;color:#b8aec8;">${content.culturalContext}</p>
            </td>
          </tr>

          <!-- Literary Example -->
          <tr>
            <td style="padding-top:40px;padding-bottom:16px;">
              <p style="margin:0;font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#7b6f8e;font-family:'Helvetica Neue',sans-serif;">found in literature</p>
            </td>
          </tr>
          <tr>
            <td style="padding-bottom:20px;">
              <p style="margin:0;font-size:15px;color:#e8e0f0;font-family:'Helvetica Neue',sans-serif;font-weight:500;">${content.literaryExample.work}</p>
              <p style="margin:4px 0 0;font-size:13px;color:#7b6f8e;font-family:'Helvetica Neue',sans-serif;">by ${content.literaryExample.author}</p>
            </td>
          </tr>
          <tr>
            <td style="padding:24px 28px;background-color:#1a1a24;border-left:3px solid #7b6f8e;">
              <p style="margin:0;font-size:17px;line-height:1.85;color:#d4c8e8;font-style:italic;">${content.literaryExample.excerpt}</p>
            </td>
          </tr>
          <tr>
            <td style="padding-top:20px;padding-bottom:40px;border-bottom:1px solid #2a2a35;">
              <p style="margin:0;font-size:15px;line-height:1.75;color:#b8aec8;">${content.literaryExample.analysis}</p>
            </td>
          </tr>

          <!-- Emotional Granularity Note -->
          <tr>
            <td style="padding-top:40px;padding-bottom:40px;border-bottom:1px solid #2a2a35;">
              <p style="margin:0 0 8px;font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#7b6f8e;font-family:'Helvetica Neue',sans-serif;">why this practice matters</p>
              <p style="margin:0;font-size:13px;line-height:1.75;color:#6a6178;font-family:'Helvetica Neue',sans-serif;">Research by neuroscientist <span style="color:#9b8aaa;">Lisa Feldman Barrett</span> shows that people with higher <em>emotional granularity</em> — the ability to distinguish and label emotions with precision — experience better emotional regulation, lower anxiety, and greater psychological resilience. The simple act of naming what you feel, specifically, changes how your brain processes it.</p>
              <p style="margin:10px 0 0;font-size:11px;color:#4a4a5a;font-family:'Helvetica Neue',sans-serif;">Barrett, L.F. et al. — <em>Knowing what you're feeling and knowing what to do about it.</em> Cognition &amp; Emotion, 2001.</p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding-top:32px;padding-bottom:40px;text-align:center;">
              <p style="margin:0 0 10px;font-size:12px;color:#4a4a5a;font-family:'Helvetica Neue',sans-serif;">EmoMail — a daily letter for emotional vocabulary</p>
              <p style="margin:0;font-size:12px;color:#4a4a5a;font-family:'Helvetica Neue',sans-serif;">Want to process what you're feeling? Try <a href="https://www.mindful-companion.com" style="color:#9b8aaa;text-decoration:none;">Mindful Companion</a> — an AI journaling app that offers validation and support.</p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function main() {
  const resend = new Resend(process.env.RESEND_API_KEY);
  const recipientEmails = (process.env.RECIPIENT_EMAIL ?? '')
    .split(',')
    .map((e) => e.trim())
    .filter(Boolean);
  const fromEmail = process.env.FROM_EMAIL ?? 'EmoMail <onboarding@resend.dev>';

  if (recipientEmails.length === 0) {
    throw new Error('RECIPIENT_EMAIL environment variable is required');
  }

  const pastEmotions = readHistory();
  console.log(`History: ${pastEmotions.length} word(s) used so far.`);

  console.log('Generating content...');
  const content = generateEmotionContent(pastEmotions);
  console.log(`Today's word: ${content.emotion}`);

  const date = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

  const html = buildEmailHtml(content, date);

  const subject = `EmoMail: ${content.emotion} — ${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;

  console.log(`Sending email to ${recipientEmails.length} recipient(s)...`);
  let sentCount = 0;
  for (const recipient of recipientEmails) {
    const { data, error } = await resend.emails.send({
      from: fromEmail,
      to: recipient,
      subject,
      html,
    });

    if (error) {
      console.error(`Failed to send to ${recipient}: ${JSON.stringify(error)}`);
      continue;
    }

    sentCount++;
    console.log(`Sent to ${recipient} — ID: ${data?.id}`);
    if (recipientEmails.indexOf(recipient) < recipientEmails.length - 1) {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }

  if (sentCount === 0) {
    throw new Error(`All ${recipientEmails.length} send(s) failed — not logging to history.`);
  }

  appendToHistory(content.emotion);
  console.log(`Logged "${content.emotion}" to history.`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
