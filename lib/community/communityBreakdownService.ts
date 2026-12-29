import 'server-only';
import prisma from '../database/prisma';
import { gateDailyResponseFeature } from '../stripe/subscriptionService';
import { ensureBreakdownPair } from '../gpt/ensureBreakdownPair';

/**
 * Gets or generates breakdown for a community response with caching.
 *
 * Quota: counts at most once per (userId, communityResponseId) per UTC day,
 * and only when a model call actually runs. Cache hits and table-derived
 * mobile fills do not consume quota. Throws QuotaExceededError if the user
 * is maxed out today.
 */
export async function getCommunityBreakdown(
  communityResponseId: string,
  isMobile?: boolean,
  userId?: string,
) {
  if (!communityResponseId) {
    throw new Error('Community response ID is required');
  }

  const { commit: commitQuota } = await gateDailyResponseFeature('breakdown', userId, communityResponseId);

  try {
    // First, check if we already have the breakdown cached
    const existingCommunityResponse = await prisma.communityResponse.findUnique({
      where: { id: communityResponseId },
      select: {
        breakdown: true,
        mobileBreakdown: true,
        content: true,
        language: { select: { code: true } }
      }
    });

    if (!existingCommunityResponse) {
      throw new Error('Community response not found');
    }

    // Both viewports already cached: return the requested one. No model
    // call, so daily breakdown quota is not consumed here. The client-side
    // /api/stripe/check-and-record-usage path still records a view when it
    // short-circuits this endpoint.
    if (existingCommunityResponse.breakdown && existingCommunityResponse.mobileBreakdown) {
      const requestedBreakdown = isMobile ? existingCommunityResponse.mobileBreakdown : existingCommunityResponse.breakdown;
      return {
        breakdown: requestedBreakdown,
        desktopBreakdown: existingCommunityResponse.breakdown,
        mobileBreakdown: existingCommunityResponse.mobileBreakdown
      };
    }

    const combinedContent = communityBreakdownInput(existingCommunityResponse.content);
    // One desktop model call fills both viewports. Mobile text is derived
    // from the desktop table; the mobile prompt is only a parse fallback.
    const pair = await ensureBreakdownPair({
      combinedContent,
      languageCode: existingCommunityResponse.language.code,
      desktop: existingCommunityResponse.breakdown,
      mobile: existingCommunityResponse.mobileBreakdown,
    });

    await prisma.communityResponse.update({
      where: { id: communityResponseId },
      data: {
        breakdown: pair.desktop,
        mobileBreakdown: pair.mobile,
      }
    });

    // Count quota only when a model call actually ran.
    if (pair.usedLlm) {
      await commitQuota();
    }

    return {
      breakdown: isMobile ? pair.mobile : pair.desktop,
      desktopBreakdown: pair.desktop,
      mobileBreakdown: pair.mobile
    };
  } catch (error) {
    console.error('Error getting community breakdown:', error);
    throw error;
  }
}

function communityBreakdownInput(content: string): string {
  const match = content.match(/1\/\s*([\s\S]*?)\s*2\//);
  if (!match || !match[1]) {
    throw new Error('Could not extract content for breakdown');
  }

  const extractedContent = match[1].trim();
  const numbers = [...content.matchAll(/(\d+)\//g)].map(match => parseInt(match[1]));
  const lastNumber = Math.max(...numbers);
  const lastLineRegex = new RegExp(`${lastNumber}/\\s*([^\\r\\n]*)`);
  const lastLineMatch = content.match(lastLineRegex);
  const originalUserInput = lastLineMatch ? lastLineMatch[1].trim() : '';
  return extractedContent + '\n' + originalUserInput;
}
