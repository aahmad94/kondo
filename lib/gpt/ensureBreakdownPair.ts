import 'server-only';
import fs from 'fs';
import path from 'path';
import { completeChat } from './completeChat';
import { tableToMobileBreakdown } from './breakdownFormat';

export type BreakdownPair = {
  desktop: string;
  mobile: string;
  usedLlm: boolean;
};

function loadBreakdownPrompt(languageCode: string, mobile: boolean): string {
  const suffix = mobile ? 'mobile_breakdown' : 'breakdown';
  const promptPath = path.join(process.cwd(), 'prompts', `${languageCode}_gpt_${suffix}_prompt.txt`);
  return fs.readFileSync(promptPath, 'utf8');
}

async function generateBreakdownText(
  languageCode: string,
  combinedContent: string,
  mobile: boolean,
): Promise<string> {
  const systemPrompt = loadBreakdownPrompt(languageCode, mobile);
  const result = await completeChat([
    { role: 'system', content: systemPrompt },
    { role: 'user', content: combinedContent },
  ]);
  if (!result) {
    throw new Error('Failed to generate breakdown');
  }
  return result;
}

/**
 * Fill desktop and mobile breakdowns with at most one desktop model call.
 *
 * Mobile text is derived from the desktop table. The mobile prompt is used
 * only when that table cannot be parsed and no mobile text is already cached.
 * An existing mobile-only row is replaced when a newly generated desktop
 * table converts cleanly; if conversion fails, the old mobile text is kept.
 */
export async function ensureBreakdownPair(options: {
  combinedContent: string;
  languageCode: string;
  desktop?: string | null;
  mobile?: string | null;
}): Promise<BreakdownPair> {
  const cachedDesktop = options.desktop?.trim() ? options.desktop : null;
  const cachedMobile = options.mobile?.trim() ? options.mobile : null;

  if (cachedDesktop && cachedMobile) {
    return { desktop: cachedDesktop, mobile: cachedMobile, usedLlm: false };
  }

  let desktop = cachedDesktop;
  let usedLlm = false;

  if (!desktop) {
    desktop = await generateBreakdownText(options.languageCode, options.combinedContent, false);
    usedLlm = true;
  }

  const derived = tableToMobileBreakdown(desktop, options.languageCode);
  if (derived) {
    return { desktop, mobile: derived, usedLlm };
  }

  if (cachedMobile) {
    return { desktop, mobile: cachedMobile, usedLlm };
  }

  const mobile = await generateBreakdownText(options.languageCode, options.combinedContent, true);
  return { desktop, mobile, usedLlm: true };
}
