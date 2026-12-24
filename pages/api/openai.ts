import { NextApiRequest, NextApiResponse } from 'next';
import { getServerSession } from 'next-auth';
import fs from 'fs';
import path from 'path';
import { authOptions } from './auth/[...nextauth]';
import {
  checkResponseQuota,
  incrementResponseUsage,
  quotaExceededResponse,
} from '@/lib/stripe/subscriptionService';
import { completeChat } from '@/lib/gpt/completeChat';
import { completionFailureResponse } from '@/lib/gpt/completionFailure';
import {
  THAI_RANDOM_ENGLISH_RETRY,
  thaiTopiclessRandomMissingEnglish,
} from '@/lib/gpt/thaiRandomFormat';

export const config = {
  maxDuration: 60,
};

/** Study prompts are short cards; quoted follow-ups still fit well under this. */
const MAX_USER_PROMPT_CHARS = 8000;

const getPromptFromFile = (languageCode: string): string | null => {
  if (!/^[a-z]{2}$/.test(languageCode)) return null;
  const promptPath = path.join(process.cwd(), 'prompts', `${languageCode}_gpt_prompt.txt`);
  if (!fs.existsSync(promptPath)) return null;
  return fs.readFileSync(promptPath, 'utf8');
};

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== 'POST') {
    return res.status(405).json({ message: 'Method not allowed' });
  }

  try {
    const session = await getServerSession(req, res, authOptions);
    const userId = (session as any)?.userId || (session?.user as any)?.id;

    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    if (!process.env.XAI_API_KEY) {
      return res.status(503).json({ message: 'XAI_API_KEY is not configured' });
    }

    const quota = await checkResponseQuota(userId);
    if (!quota.allowed) {
      return res.status(429).json(quotaExceededResponse('responses', quota));
    }

    const {
      prompt,
      languageCode = 'ja',
      responseType = 'response',
    } = req.body ?? {};

    if (typeof prompt !== 'string' || !prompt.trim()) {
      return res.status(400).json({ message: 'Prompt is required' });
    }

    if (prompt.length > MAX_USER_PROMPT_CHARS) {
      return res.status(400).json({ message: 'Prompt is too long' });
    }

    // Browser callers pick a language; the server loads the matching study
    // prompt. Client-supplied systemPrompt is ignored so this route cannot
    // be used as a general-purpose LLM proxy.
    const systemPrompt = getPromptFromFile(typeof languageCode === 'string' ? languageCode : 'ja');
    if (!systemPrompt) {
      return res.status(400).json({ message: 'Unsupported language' });
    }

    let result = await completeChat([
      { role: 'system', content: systemPrompt },
      { role: 'user', content: prompt },
    ]);
    if (!result) {
      return res.status(502).json({ message: 'The language model returned an empty response. Try again.' });
    }

    // Topicless Thai "random" sometimes copies the Thai sentence onto line 3.
    // One corrective pass asks for the English sentence. Keep the first card
    // if that pass fails, so a format miss does not become a hard error.
    const studyLanguage = typeof languageCode === 'string' ? languageCode : 'ja';
    if (studyLanguage === 'th' && thaiTopiclessRandomMissingEnglish(prompt, result)) {
      try {
        const retried = await completeChat(
          [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: prompt },
            { role: 'assistant', content: result },
            { role: 'user', content: THAI_RANDOM_ENGLISH_RETRY },
          ],
          { temperature: 0.2 },
        );
        if (retried) result = retried;
      } catch (retryError) {
        const details = retryError as { status?: number; code?: string; message?: string };
        console.error('Thai random English retry failed', {
          status: details?.status,
          code: details?.code,
          message: details?.message,
        });
      }
    }

    // Count this generation toward the user's weekly response quota.
    // Done after a successful completion so failed calls don't count.
    await incrementResponseUsage(userId);

    return res.status(200).json({ result, responseType });
  } catch (error) {
    const failure = completionFailureResponse(error);
    const details = error as { status?: number; code?: string; message?: string };
    console.error('Completion failed', {
      status: details?.status,
      code: details?.code,
      message: details?.message,
    });
    return res.status(failure.status).json({ message: failure.message });
  }
}
