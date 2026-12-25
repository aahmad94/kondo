import 'server-only';
import OpenAI from 'openai';
import {
  DEFAULT_LLM_MODEL,
  LLM_REQUEST_TIMEOUT_MS,
  XAI_BASE_URL,
} from './aiConfig';

let openai: OpenAI | null = null;

function getOpenAIClient(): OpenAI {
  const apiKey = process.env.XAI_API_KEY;
  if (!apiKey) {
    throw new Error('XAI_API_KEY is not configured');
  }
  if (!openai) {
    // Lazy so importing this module (via breakdown/furigana services) does
    // not construct the SDK at build time.
    openai = new OpenAI({
      apiKey,
      baseURL: XAI_BASE_URL,
      timeout: LLM_REQUEST_TIMEOUT_MS,
      maxRetries: 1,
    });
  }
  return openai;
}

export type ChatMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string;
};

/**
 * In-process xAI completion used by `/api/openai` and by server-side
 * breakdown/furigana generation. Callers must already have authorized the
 * request; this helper does not check a session.
 */
export async function completeChat(
  messages: ChatMessage[],
  options?: { temperature?: number; maxTokens?: number },
): Promise<string | null> {
  const completion = await getOpenAIClient().chat.completions.create({
    model: DEFAULT_LLM_MODEL,
    messages,
    temperature: options?.temperature ?? 0.7,
    max_tokens: options?.maxTokens ?? 800,
  });

  return completion.choices[0]?.message?.content?.trim() || null;
}
