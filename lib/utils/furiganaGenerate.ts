import fs from 'fs';
import path from 'path';
import { completeChat } from '@/lib/gpt/completeChat';
import { normalizeFuriganaHtml } from './furiganaHtml';

/**
 * The language study prompt tells the model to answer as numbered 1/ 2/ 3/ 4/
 * lines. That prompt must not be the system message here, or the reply is a
 * plain-text study card instead of ruby markup.
 */
export async function generateFuriganaMarkup(japaneseText: string): Promise<string> {
  const promptPath = path.join(process.cwd(), 'prompts', 'furigana_prompt.txt');
  const systemPrompt = fs.readFileSync(promptPath, 'utf-8');

  const result = await completeChat([
    { role: 'system', content: systemPrompt },
    { role: 'user', content: japaneseText },
  ]);

  const normalized = normalizeFuriganaHtml(typeof result === 'string' ? result : '');
  if (!normalized) {
    throw new Error('Furigana model returned an unusable result');
  }
  return normalized;
}
