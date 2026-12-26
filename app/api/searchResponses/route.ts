import { NextResponse } from 'next/server';
import { requireSessionUser } from '@/lib/user/session';
import { enforceAppRateLimit } from '@/lib/rateLimitHttp';
import { fuzzySearchResponses } from '@/lib/database';

export async function GET(request: Request) {
  try {
    const userId = await requireSessionUser();
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const limited = await enforceAppRateLimit(request, 'search', userId);
    if (limited) return limited;

    const { searchParams } = new URL(request.url);
    const query = searchParams.get('query');
    const languageCode = searchParams.get('languageCode');

    if (!query || !languageCode) {
      return NextResponse.json({ error: 'Missing required parameters' }, { status: 400 });
    }

    const results = await fuzzySearchResponses(query, userId, languageCode);
    return NextResponse.json(results);
  } catch (error) {
    console.error('Error in search API:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
