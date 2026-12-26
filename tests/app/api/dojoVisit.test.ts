/**
 * @jest-environment node
 */
import { requireSessionUser } from '../../../lib/user/session';
import { updateStreakOnActivity } from '../../../lib/user/streakService';
import { POST } from '../../../app/api/dojo-visit/route';

jest.mock('../../../lib/user/session', () => ({
  requireSessionUser: jest.fn(),
}));

jest.mock('../../../lib/user/streakService', () => ({
  updateStreakOnActivity: jest.fn(),
}));

const requireSessionUserMock = requireSessionUser as jest.MockedFunction<typeof requireSessionUser>;
const updateStreakOnActivityMock = updateStreakOnActivity as jest.MockedFunction<typeof updateStreakOnActivity>;

describe('POST /api/dojo-visit', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns 401 when there is no session', async () => {
    requireSessionUserMock.mockResolvedValue(null);

    const response = await POST(
      new Request('http://localhost/api/dojo-visit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: 'someone-else', timezone: 'UTC' }),
      }),
    );

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: 'Unauthorized' });
    expect(updateStreakOnActivityMock).not.toHaveBeenCalled();
  });

  it('updates the session user and ignores a body userId', async () => {
    requireSessionUserMock.mockResolvedValue('session-user');
    updateStreakOnActivityMock.mockResolvedValue({
      currentStreak: 2,
      maxStreak: 4,
      lastActivityDate: new Date(),
      isNewStreak: false,
      wasStreakBroken: false,
    });

    const response = await POST(
      new Request('http://localhost/api/dojo-visit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: 'someone-else', timezone: 'Asia/Tokyo' }),
      }),
    );

    expect(response.status).toBe(200);
    expect(updateStreakOnActivityMock).toHaveBeenCalledWith('session-user', 'Asia/Tokyo');
  });
});
