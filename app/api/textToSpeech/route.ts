import { NextResponse } from 'next/server';
import { convertTextToSpeech } from '@/lib';
import { getCommunityAudio } from '@/lib/community';
import { requireSessionUser, resolveStudyResource } from '@/lib/user/session';
import { enforceAppRateLimit } from '@/lib/rateLimitHttp';
import {
  isQuotaExceededError,
  quotaExceededResponse,
} from '@/lib/stripe/subscriptionService';

export const maxDuration = 60;

// Quota note: TTS counting (and the up-front "have you maxed out today?"
// check) lives inside the service layer (`convertTextToSpeech` /
// `getCommunityAudio`). That layer dedups via the `QuotaConsumption` table
// so each (user, responseId) counts at most once per UTC day, regardless of
// how many times the play button is pressed.
export async function POST(request: Request) {
  try {
    const limited = await enforceAppRateLimit(request, 'tts');
    if (limited) return limited;

    const userId = await requireSessionUser();
    if (!userId) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized' },
        { status: 401 }
      );
    }

    const { text, language, responseId } = await request.json();

    if (!text || !language) {
      return NextResponse.json(
        { error: 'Text and language are required' },
        { status: 400 }
      );
    }

    let result;

    const hasResponseId = responseId && responseId !== 'null' && responseId !== 'undefined';
    const isTempResponseId = hasResponseId && responseId.includes('temp');

    // For temp ids we skip the community/gpt lookup (the row doesn't exist
    // in either table) but still forward the id to the service so per-day
    // dedup works against the stable client-side temp id.
    if (hasResponseId && !isTempResponseId) {
      const resource = await resolveStudyResource(userId, responseId);
      if ('ok' in resource && resource.ok === false) {
        return NextResponse.json(
          { success: false, error: resource.error },
          { status: resource.status }
        );
      }

      if ('kind' in resource && resource.kind === 'community') {
        result = await getCommunityAudio(responseId, text, language, userId);
      } else if ('kind' in resource && resource.kind === 'gpt') {
        result = await convertTextToSpeech(text, language, responseId, userId);
      } else {
        result = await convertTextToSpeech(text, language, undefined, userId);
      }
    } else {
      result = await convertTextToSpeech(text, language, hasResponseId ? responseId : undefined, userId);
    }

    return NextResponse.json({
      success: true,
      audio: result.audio,
      mimeType: result.mimeType
    });
  } catch (error: any) {
    if (isQuotaExceededError(error)) {
      return NextResponse.json(
        quotaExceededResponse(error.quotaType, error.quota),
        { status: 429 },
      );
    }
    console.error('Error in text-to-speech API:', error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || 'Failed to convert text to speech'
      },
      { status: 500 }
    );
  }
}
