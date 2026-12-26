/**
 * @jest-environment node
 */
import prisma from '../../../lib/database/prisma';
import { fuzzySearchResponses } from '../../../lib/database/searchService';

jest.mock('../../../lib/database/prisma', () => ({
  __esModule: true,
  default: {
    $queryRaw: jest.fn(),
    gPTResponse: {
      findMany: jest.fn(),
    },
  },
}));

const queryRawMock = prisma.$queryRaw as jest.Mock;
const findManyMock = prisma.gPTResponse.findMany as jest.Mock;

describe('fuzzySearchResponses', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('passes the session user id into the SQL functions and drops rows that user does not own', async () => {
    queryRawMock
      .mockResolvedValueOnce([
        {
          id: 'owned',
          content: 'mine',
          rank: 1,
          createdat: '2026-01-01T00:00:00.000Z',
          ispaused: false,
          bookmarks: {},
        },
        {
          id: 'foreign',
          content: 'not mine',
          rank: 1,
          createdat: '2026-01-01T00:00:00.000Z',
          ispaused: false,
          bookmarks: {},
        },
      ]);

    findManyMock.mockResolvedValue([
      {
        id: 'owned',
        source: 'local',
        communityResponseId: null,
        communityResponse: null,
        originalCommunityPost: null,
      },
    ]);

    const results = await fuzzySearchResponses('hello', 'session-user', 'ja');

    expect(queryRawMock).toHaveBeenCalledTimes(1);
    const sql = queryRawMock.mock.calls[0][0] as TemplateStringsArray;
    expect(sql.join('')).toContain('fuzzy_search_responses');
    expect(queryRawMock.mock.calls[0].slice(1)).toEqual(['hello', 'session-user', 'ja']);
    expect(findManyMock).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: { in: ['owned', 'foreign'] }, userId: 'session-user' },
    }));
    expect(results).toHaveLength(1);
    expect(results[0].id).toBe('owned');
  });
});
