import { NextApiRequest, NextApiResponse } from 'next';
import { prisma } from '@/lib';
import { assertOwnedGptResponse, requirePagesSessionUser } from '@/lib/user/session';

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== 'DELETE') {
    return res.status(405).json({ message: 'Method not allowed' });
  }

  const userId = await requirePagesSessionUser(req, res);
  if (!userId) return;

  if (!req.body) {
    return res.status(400).json({ message: 'Request body is required' });
  }

  const { gptResponseId, bookmarks } = req.body;

  if (!gptResponseId) {
    return res.status(400).json({ message: 'GPT Response ID is required' });
  }

  try {
    const owned = await assertOwnedGptResponse(userId, gptResponseId);
    if (!owned.ok) {
      return res.status(owned.status).json({ message: owned.error });
    }

    const bookmarkIds = bookmarks && typeof bookmarks === 'object'
      ? Object.keys(bookmarks)
      : [];

    if (bookmarkIds.length > 0) {
      const ownedBookmarks = await prisma.bookmark.findMany({
        where: { id: { in: bookmarkIds }, userId },
        select: { id: true },
      });
      if (ownedBookmarks.length !== bookmarkIds.length) {
        return res.status(403).json({ message: 'Forbidden' });
      }
    }

    // Use transaction to ensure atomicity
    await prisma.$transaction(async (tx) => {
      // Check if this is an imported response and get community import info
      const communityImport = await tx.communityImport.findUnique({
        where: { importedResponseId: gptResponseId },
        include: { communityResponse: true }
      });

      // Disconnect all bookmarks first
      if (bookmarkIds.length > 0) {
        await tx.gPTResponse.update({
          where: { id: gptResponseId },
          data: {
            bookmarks: {
              disconnect: bookmarkIds.map(id => ({ id }))
            }
          }
        });

        // Update all affected bookmarks' updatedAt field to reflect the interaction
        await tx.bookmark.updateMany({
          where: {
            id: {
              in: bookmarkIds
            },
            userId,
          },
          data: { updatedAt: new Date() }
        });
      }

      // If this was an imported response, decrement the import count on the community response
      if (communityImport) {
        await tx.communityResponse.update({
          where: { id: communityImport.communityResponseId },
          data: {
            importCount: {
              decrement: 1
            }
          }
        });
      }

      // Delete the response itself (this will cascade delete the CommunityImport due to the schema)
      await tx.gPTResponse.delete({
        where: { id: gptResponseId }
      });
    });

    return res.status(200).json({ message: 'Response deleted successfully' });
  } catch (error) {
    console.error('Error deleting response:', error);
    return res.status(500).json({ message: 'Error deleting response' });
  }
}
