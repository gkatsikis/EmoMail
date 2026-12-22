import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { buildEmailHtml, generateEmotionContent } from './index';

const word = (emotion: string, romanization = '') => ({
  emotion,
  romanization,
  pronunciation: 'nay-how',
  wordType: 'noun',
  description: 'd',
  etymology: 'e',
  culturalContext: 'c',
  literaryExample: { work: 'w', author: 'a', excerpt: '<b>x</b> & y', analysis: 'z' },
});

// Puts a fake `claude` first on PATH that returns the given results in order
// and records the environment it was given.
function fakeClaude(results: object[]): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'emomail-test-'));
  results.forEach((r, i) => fs.writeFileSync(path.join(dir, `${i + 1}.json`), JSON.stringify(r)));
  fs.writeFileSync(
    path.join(dir, 'claude'),
    `#!/bin/sh
cat > /dev/null
env > "${dir}/env"
n=$(( $(cat "${dir}/n" 2>/dev/null || echo 0) + 1 ))
echo $n > "${dir}/n"
cat "${dir}/$n.json"
`,
    { mode: 0o755 }
  );
  process.env.PATH = `${dir}:${process.env.PATH}`;
  process.env.CLAUDE_CODE_OAUTH_TOKEN = 'test-token';
  return dir;
}

test('retries repeats, including romanized ones, and isolates the run', () => {
  process.env.ANTHROPIC_API_KEY = 'must-not-leak';
  const dir = fakeClaude([
    { structured_output: word('Pena  Ajena') },
    { structured_output: word('幽玄', 'yūgen') },
    { structured_output: word('内耗', 'nèihào') },
  ]);
  assert.equal(generateEmotionContent(['pena ajena', 'yugen']).emotion, '内耗');
  const env = fs.readFileSync(path.join(dir, 'env'), 'utf-8');
  assert.match(env, /CLAUDE_CODE_OAUTH_TOKEN=test-token/);
  assert.doesNotMatch(env, /must-not-leak|RESEND_API_KEY|RECIPIENT_EMAIL/);
});

test('fails after three bad runs', () => {
  const failed = { is_error: true, result: 'usage limit reached' };
  fakeClaude([failed, failed, failed]);
  assert.throws(() => generateEmotionContent([]), /usage limit reached/);
});

test('refuses to run without a token', () => {
  fakeClaude([{ structured_output: word('内耗') }]);
  delete process.env.CLAUDE_CODE_OAUTH_TOKEN;
  assert.throws(() => generateEmotionContent([]), /CLAUDE_CODE_OAUTH_TOKEN/);
});

test('email shows romanization and escapes model text', () => {
  const html = buildEmailHtml(word('内耗', 'nèihào'), 'today');
  assert.ok(html.includes('[ nèihào · nay-how ]'));
  assert.ok(html.includes('&lt;b&gt;x&lt;/b&gt; &amp; y'));
  assert.ok(html.includes('word of the day'));
  assert.ok(buildEmailHtml(word('farginen'), 'today').includes('[ nay-how ]'));
});
