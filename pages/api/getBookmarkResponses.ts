import { NextApiRequest, NextApiResponse } from 'next';
import { prisma } from '@/lib';
import { assertOwnedBookmark, requirePagesSessionUser } from '@/lib/user/session';

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== 'GET') {
    return res.status(405).json({ message: 'Method not allowed' });
  }

  const userId = await requirePagesSessionUser(req, res);
  if (!userId) return;

  const { bookmarkId, page, limit } = req.query;

  if (!bookmarkId || typeof bookmarkId !== 'string') {
    return res.status(400).json({ message: 'Missing required parameters' });
  }

  // Parse pagination parameters with defaults
  const pageNum = page ? parseInt(page as string, 10) : 1;
  const limitNum = limit ? parseInt(limit as string, 10) : 20;
  const offset = (pageNum - 1) * limitNum;

  try {
    const owned = await assertOwnedBookmark(userId, bookmarkId);
    if (!owned.ok) {
      return res.status(owned.status).json({ message: owned.error });
    }

    const bookmarkInfo = owned.bookmark;

    // Get responses and total count
    const [responses, totalCount] = await Promise.all([
      prisma.gPTResponse.findMany({
        where: {
          userId,
          bookmarks: {
            some: {
              id: bookmarkId
            }
          },
          languageId: bookmarkInfo.languageId // Use the bookmark's languageId
        },
        select: {
          id: true,
          content: true,
          rank: true,
          isPaused: true,
          createdAt: true,
          updatedAt: true,
          furigana: true,
          isFuriganaEnabled: true,
          isPhoneticEnabled: true,
          isKanaEnabled: true,
          breakdown: true,
          mobileBreakdown: true,
          responseType: true,
          source: true,
          communityResponseId: true,
          note: true,
          communityResponse: {
            select: {
              id: true,
              isActive: true,
              creatorAlias: true
            }
          },
          originalCommunityPost: {
            select: {
              id: true,
              isActive: true
            }
          }
        },
        orderBy: {
          rank: 'asc'
        },
        skip: offset,
        take: limitNum
      }),
      prisma.gPTResponse.count({
        where: {
          userId,
          bookmarks: {
            some: {
              id: bookmarkId
            }
          },
          languageId: bookmarkInfo.languageId
        }
      })
    ]);

    const bookmarkDict: Record<string, string> = {
      [bookmarkInfo.id]: bookmarkInfo.title
    };

    const formattedResponses = responses.map(response => {
      // Determine if this response has been shared to community
      // For local responses: check if there's an active originalCommunityPost
      // For imported responses: they can't be shared (handled by source check in frontend)
      const isSharedToCommunity = response.source === 'local' && response.originalCommunityPost?.isActive === true;

      return {
        ...response,
        decks: bookmarkDict,
        isSharedToCommunity
      };
    });

    return res.status(200).json({
      responses: formattedResponses,
      totalCount,
      hasMore: offset + limitNum < totalCount
    });
  } catch (error) {
    console.error('Error fetching bookmark responses:', error);
    return res.status(500).json({ message: 'Error fetching bookmark responses' });
  }
}
