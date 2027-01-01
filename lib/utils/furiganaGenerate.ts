import fs from 'fs';
import path from 'path';
import { completeChat } from '@/lib/gpt/completeChat';
import { buildFuriganaBatchUserMessage, parseFuriganaBatchResult } from './furiganaBatch';
import { normalizeFuriganaHtml } from './furiganaHtml';

function readFuriganaPrompt(): string {
  const promptPath = path.join(process.cwd(), 'prompts', 'furigana_prompt.txt');
  return fs.readFileSync(promptPath, 'utf-8');
}

/**
 * The language study prompt tells the model to answer as numbered 1/ 2/ 3/ 4/
 * lines. That prompt must not be the system message here, or the reply is a
 * plain-text study card instead of ruby markup.
 */
export async function generateFuriganaMarkup(japaneseText: string): Promise<string> {
  const systemPrompt = readFuriganaPrompt();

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

/**
 * Convert every clarification expression in one completion. If the batched
 * reply cannot be parsed per block, fall back to the existing single-phrase path.
 */
export async function generateFuriganaMarkupBatch(phrases: string[]): Promise<string[]> {
  if (phrases.length === 0) return [];
  if (phrases.length === 1) {
    return [await generateFuriganaMarkup(phrases[0])];
  }

  const systemPrompt = [
    readFuriganaPrompt(),
    '',
    'When the user message lists multiple phrases, return one converted line per phrase in the same order. Keep every other rule above.',
  ].join('\n');

  try {
    const result = await completeChat([
      { role: 'system', content: systemPrompt },
      { role: 'user', content: buildFuriganaBatchUserMessage(phrases) },
    ]);
    const parsed = parseFuriganaBatchResult(
      typeof result === 'string' ? result : '',
      phrases.length,
    );
    if (parsed) return parsed;
  } catch (error) {
    console.error('Batch furigana generation failed, falling back to per-block calls:', error);
  }

  return Promise.all(phrases.map((phrase) => generateFuriganaMarkup(phrase)));
}
