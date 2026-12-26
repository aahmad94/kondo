import { NextResponse } from 'next/server';
import { requireSessionUser } from '@/lib/user/session';
import { updateStreakOnActivity, type StreakData } from '@/lib/user/streakService';

export async function POST(request: Request) {
  try {
    const userId = await requireSessionUser();
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const timezone = typeof body?.timezone === 'string' && body.timezone ? body.timezone : 'UTC';

    // Bind the streak update to the session. Ignore any body userId.
    const streakData: StreakData = await updateStreakOnActivity(userId, timezone);

    return NextResponse.json({
      success: true,
      streakData
    });
  } catch (error: any) {
    console.error('Error tracking Dojo visit:', error);
    return NextResponse.json(
      { error: error.message || 'Failed to track Dojo visit' },
      { status: 500 }
    );
  }
}
