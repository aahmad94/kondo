import { NextApiRequest, NextApiResponse } from 'next';
import { generateUserSummary } from '@/lib';
import { requirePagesSessionUser } from '@/lib/user/session';

export const config = {
  maxDuration: 60,
};

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ message: 'Method not allowed' });
  }

  const userId = await requirePagesSessionUser(req, res);
  if (!userId) return;

  try {
    // Public callers cannot force a rebuild or fan out across languages.
    // generateUserSummary returns today's summary when it exists, and builds
    // at most once per UTC day when today's summary is missing or stale.
    const data = await generateUserSummary(userId, false, false);

    const { allResponses: responses, createdAt } = data;

    if (!responses || responses.length === 0) {
      return res.status(200).json({ success: false, responses: [] });
    }

    return res.status(200).json({ success: true, responses, createdAt });
  } catch (error) {
    console.error('Error generating daily summary:', error);
    return res.status(500).json({ message: 'Error generating daily summary' });
  }
}
