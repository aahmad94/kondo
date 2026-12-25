import { NextApiRequest, NextApiResponse } from 'next';
import { createGPTResponse } from '@/lib';
import { assertOwnedBookmark, requirePagesSessionUser } from '@/lib/user/session';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method === 'POST') {
    const userId = await requirePagesSessionUser(req, res);
    if (!userId) return;

    const { content, bookmarkId, responseType } = req.body as {
      content: string;
      bookmarkId?: string;
      responseType?: string;
    };

    try {
      if (bookmarkId) {
        const owned = await assertOwnedBookmark(userId, bookmarkId);
        if (!owned.ok) {
          return res.status(owned.status).json({ error: owned.error });
        }
      }

      const result = await createGPTResponse(content, userId, bookmarkId, responseType);
      res.status(200).json(result);
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Failed to create GPT response' });
    }
  } else {
    res.status(405).json({ message: 'Method not allowed' });
  }
}
