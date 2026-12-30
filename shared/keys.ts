// Every service that needs a key: its name, how its errors name it, the page where its keys are made, and the page
// where its credit is topped up. One list, so a refused key can always say whose it was and lead to the right page.
export interface KeyPage {
  id: string;
  label: string;
  /** How the service shows up in an error. */
  match: RegExp;
  keyUrl: string;
  billingUrl?: string;
}
export const KEY_PAGES: KeyPage[] = [
  { id: 'anthropic', label: 'Anthropic (Claude)', match: /anthropic|claude/i, keyUrl: 'https://platform.claude.com/settings/keys', billingUrl: 'https://platform.claude.com/settings/billing' },
  { id: 'openrouter', label: 'OpenRouter', match: /openrouter/i, keyUrl: 'https://openrouter.ai/keys', billingUrl: 'https://openrouter.ai/settings/credits' },
  { id: 'openai', label: 'OpenAI', match: /openai(?!-compatible)/i, keyUrl: 'https://platform.openai.com/api-keys', billingUrl: 'https://platform.openai.com/settings/organization/billing' },
  { id: 'xai', label: 'xAI (Grok)', match: /\bxai\b|grok/i, keyUrl: 'https://console.x.ai' },
  { id: 'groq', label: 'Groq', match: /groq/i, keyUrl: 'https://console.groq.com/keys' },
  { id: 'together', label: 'Together AI', match: /together ai/i, keyUrl: 'https://api.together.ai/settings/api-keys' },
  { id: 'elevenlabs', label: 'ElevenLabs', match: /elevenlabs/i, keyUrl: 'https://elevenlabs.io/app/settings/api-keys' },
  { id: 'cartesia', label: 'Cartesia', match: /cartesia/i, keyUrl: 'https://play.cartesia.ai/keys' },
  { id: 'pexels', label: 'Pexels', match: /pexels/i, keyUrl: 'https://www.pexels.com/api/' },
  { id: 'pixabay', label: 'Pixabay', match: /pixabay/i, keyUrl: 'https://pixabay.com/api/docs/' },
];
/** The service an error speaks of: the one named first. */
export function serviceIn(text: string): KeyPage | undefined {
  let best: KeyPage | undefined;
  let at = Infinity;
  for (const p of KEY_PAGES) {
    const i = text.search(p.match);
    if (i >= 0 && i < at) ((at = i), (best = p));
  }
  return best;
}
