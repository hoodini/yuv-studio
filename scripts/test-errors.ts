// Failures reach people in their language, with no code in them, and customers are never told about keys.
// Run: npm run test:errors
import { friendly } from '../shared/errors';

let bad = 0;
const check = (ok: boolean, what: string, got?: unknown) => {
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'FAIL', what, ok ? '' : JSON.stringify(got));
};
const RAW: [string, string | undefined][] = [
  ['Local transcription needs Python with faster-whisper ("pip install faster-whisper", or set STUDIO_PYTHON).', 'transcription'],
  ['No transcription engine is available. Install faster-whisper for local transcription, or add an API key', 'transcription'],
  ['Add your Anthropic Claude API key in the AI tab settings', 'ai'],
  ['Anthropic Claude answered 401: invalid x-api-key', 'ai'],
  ['OpenAI answered 429: You exceeded your current quota, please check your plan and billing details', 'ai'],
  ['Groq answered 429: Rate limit reached', 'retry'],
  ['No voice of your own is set. Choose (or clone) your voice in the Voice tab first, or pick a male or female voice.', 'voice'],
  ['This is not a video, audio or image file (unknown format)', undefined],
  ['ffmpeg exited with code 1\n[mov,mp4 @ 0x55] moov atom not found', undefined],
  ['ffmpeg exited with code 234\nUnrecognized option', 'retry'],
  ['TypeError: Failed to fetch', 'retry'],
  ["Cannot read properties of undefined (reading 'clips')", 'retry'],
  ['The timeline is empty, there is nothing to export', undefined],
];
for (const [raw, fix] of RAW) {
  const he = friendly(raw, true);
  check(he.fix === fix, `the way out of: ${raw.slice(0, 60)}`, he);
  check(/[\u0590-\u05ff]/.test(he.text) && !/API|key|ffmpeg|Python|pip|code \d/i.test(he.text), '  Hebrew, no code', he.text);
  const en = friendly(raw, false).text;
  check(!/API key|ffmpeg|pip install|exited|undefined/i.test(en), '  English, no code', en);
  const member = friendly(raw, true, true);
  check(!/\u05de\u05e4\u05ea\u05d7/.test(member.text) && !['ai', 'transcription', 'voice'].includes(member.fix || ''), '  a customer is not sent to connect anything', member);
}
for (const [raw, label, url] of [
  ['Anthropic rejected the API key ending in 1QAA (AI agent tab). Without a key: choose GitHub Copilot or Codex there', 'Anthropic (Claude)', 'https://platform.claude.com/settings/keys'],
  ['Groq Whisper large-v3 answered 401: {"error":{"message":"Invalid API Key"}}', 'Groq', 'https://console.groq.com/keys'],
  ['Cartesia answered 401: Invalid API key. Check the API key.', 'Cartesia', 'https://play.cartesia.ai/keys'],
  ['OpenAI answered 429: You exceeded your current quota, please check your plan and billing details', 'OpenAI', 'https://platform.openai.com/settings/organization/billing'],
]) {
  const f = friendly(raw, true);
  check(f.page?.label === label && f.page?.url === url && f.text.includes(label), `names the service and leads to its page: ${label}`, f);
  check(!friendly(raw, true, true).page, '  a customer gets no such link');
}
check(friendly('Anthropic rejected the API key ending in 1QAA', true).text.includes('1QAA'), 'says which key it was');
check(!friendly('Groq answered 429: Rate limit reached', true).page, 'a busy service is not a bad key');
check(friendly('\u05db\u05ea\u05d1\u05d5 \u05e2\u05dc \u05de\u05d4 \u05d4\u05e1\u05e8\u05d8\u05d5\u05df', true).text.startsWith('\u05db\u05ea\u05d1\u05d5'), 'a Hebrew sentence stays as written');
console.log(bad ? `\n${bad} failed` : '\nAll passed');
process.exit(bad ? 1 : 0);
