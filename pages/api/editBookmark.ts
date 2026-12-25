import { NextApiRequest, NextApiResponse } from 'next';
import { checkBookmarkExists, prisma } from '@/lib';
import { assertOwnedBookmark, requirePagesSessionUser } from '@/lib/user/session';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method === 'PUT') {
    const userId = await requirePagesSessionUser(req, res);
    if (!userId) return;

    const { id, title } = req.body as {
      id: string;
      title: string;
    };

    try {
      if (!id) {
        return res.status(400).json({ error: 'Bookmark ID is required' });
      }

      const owned = await assertOwnedBookmark(userId, id);
      if (!owned.ok) {
        return res.status(owned.status).json({ error: owned.error });
      }

      const existingBookmark = owned.bookmark;

      // Check if a bookmark with the new title already exists for this user and language
      const titleExists = await checkBookmarkExists(userId, title, existingBookmark.languageId);

      if (titleExists) {
        return res.status(400).json({ error: 'A bookmark with this title already exists' });
      }

      // Update the bookmark
      const updatedBookmark = await prisma.bookmark.update({
        where: { id },
        data: {
          title,
          updatedAt: new Date()
        }
      });

      res.status(200).json(updatedBookmark);
    } catch (error) {
      console.error('Error updating bookmark:', error);
      res.status(500).json({ error: 'Failed to update bookmark' });
    }
  } else {
    res.status(405).json({ message: 'Method not allowed' });
  }
}
