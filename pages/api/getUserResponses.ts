import { NextApiRequest, NextApiResponse } from 'next';
import { getAllUserResponsesByLanguage } from '@/lib';
import { requirePagesSessionUser } from '@/lib/user/session';

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== 'GET') {
    return res.status(405).json({ message: 'Method not allowed' });
  }

  const userId = await requirePagesSessionUser(req, res);
  if (!userId) return;

  const { page, limit } = req.query;

  // Parse pagination parameters with defaults. Cap page size so a client
  // cannot request an unbounded number of rows (including breakdown blobs).
  const pageNum = page ? parseInt(page as string, 10) : 1;
  const parsedLimit = limit ? parseInt(limit as string, 10) : 20;
  const limitNum = Math.min(parsedLimit, 50);

  try {
    const result = await getAllUserResponsesByLanguage(userId, pageNum, limitNum);
    return res.status(200).json(result);
  } catch (error) {
    console.error('Error fetching user responses:', error);
    return res.status(500).json({ message: 'Error fetching user responses' });
  }
}
