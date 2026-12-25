import { NextApiRequest, NextApiResponse } from 'next';
import { updatePhoneticEnabled } from '@/lib';
import { assertOwnedGptResponse, requirePagesSessionUser } from '@/lib/user/session';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ message: 'Method not allowed' });
  }

  try {
    const userId = await requirePagesSessionUser(req, res);
    if (!userId) return;

    const { responseId, isPhoneticEnabled } = req.body;

    if (!responseId) {
      return res.status(400).json({ error: 'Response ID is required' });
    }

    if (typeof isPhoneticEnabled !== 'boolean') {
      return res.status(400).json({ error: 'isPhoneticEnabled must be a boolean' });
    }

    if (!String(responseId).includes('temp')) {
      const owned = await assertOwnedGptResponse(userId, responseId);
      if (!owned.ok) {
        return res.status(owned.status).json({ error: owned.error });
      }
    }

    const updatedResponse = await updatePhoneticEnabled(responseId, isPhoneticEnabled);

    res.status(200).json(updatedResponse);
  } catch (error) {
    console.error('Error updating phonetic enabled state:', error);
    res.status(500).json({ error: 'Failed to update phonetic enabled state' });
  }
}
