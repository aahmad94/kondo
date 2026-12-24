import { NextApiRequest, NextApiResponse } from 'next';
import { updateKanaEnabled } from '@/lib';
import { assertOwnedGptResponse, requirePagesSessionUser } from '@/lib/user/session';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const userId = await requirePagesSessionUser(req, res);
  if (!userId) return;

  try {
    const { responseId, isKanaEnabled } = req.body;

    if (!responseId) {
      return res.status(400).json({ error: 'Response ID is required' });
    }

    if (typeof isKanaEnabled !== 'boolean') {
      return res.status(400).json({ error: 'isKanaEnabled must be a boolean' });
    }

    if (!String(responseId).includes('temp')) {
      const owned = await assertOwnedGptResponse(userId, responseId);
      if (!owned.ok) {
        return res.status(owned.status).json({ error: owned.error });
      }
    }

    const updatedResponse = await updateKanaEnabled(responseId, isKanaEnabled);
    res.status(200).json(updatedResponse);
  } catch (error: any) {
    console.error('Error updating kana enabled state:', error);
    res.status(500).json({ error: error.message || 'Failed to update kana enabled state' });
  }
}
