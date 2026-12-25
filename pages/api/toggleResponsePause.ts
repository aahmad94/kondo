import { NextApiRequest, NextApiResponse } from 'next';
import { toggleResponsePause } from '@/lib';
import { assertOwnedGptResponse, requirePagesSessionUser } from '@/lib/user/session';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ message: 'Method not allowed' });
  }

  const userId = await requirePagesSessionUser(req, res);
  if (!userId) return;

  try {
    const { responseId, isPaused } = req.body;

    if (!responseId || typeof responseId !== 'string') {
      return res.status(400).json({
        success: false,
        message: 'Response ID is required'
      });
    }

    if (!responseId.includes('temp')) {
      const owned = await assertOwnedGptResponse(userId, responseId);
      if (!owned.ok) {
        return res.status(owned.status).json({
          success: false,
          message: owned.error
        });
      }
    }

    const updatedResponse = await toggleResponsePause(responseId, isPaused);
    return res.status(200).json({
      success: true,
      isPaused: updatedResponse.isPaused
    });
  } catch (error: any) {
    if (error.message === 'Response not found') {
      return res.status(404).json({
        success: false,
        message: error.message
      });
    }
    if (error.message === 'Response ID is required' || error.message === 'isPaused must be a boolean value') {
      return res.status(400).json({
        success: false,
        message: error.message
      });
    }
    return res.status(500).json({
      success: false,
      message: 'Error toggling response pause state'
    });
  }
}
