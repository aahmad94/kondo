import { NextApiRequest, NextApiResponse } from 'next';
import { deleteBookmark } from '@/lib';
import { assertOwnedBookmark, requirePagesSessionUser } from '@/lib/user/session';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'DELETE') {
    return res.status(405).json({ message: 'Method not allowed' });
  }

  const userId = await requirePagesSessionUser(req, res);
  if (!userId) return;

  const { bookmarkId } = req.body;

  if (!bookmarkId) {
    return res.status(400).json({ message: 'Missing bookmarkId' });
  }

  try {
    const owned = await assertOwnedBookmark(userId, bookmarkId);
    if (!owned.ok) {
      return res.status(owned.status).json({ message: owned.error });
    }

    await deleteBookmark(userId, bookmarkId);
    res.status(200).json({ message: 'Bookmark deleted successfully' });
  } catch (error) {
    console.error('Error in deleteBookmark API:', error);
    res.status(500).json({ message: 'Error deleting bookmark' });
  }
}
