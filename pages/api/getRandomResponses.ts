import { NextApiRequest, NextApiResponse } from 'next';
import { prisma } from '@/lib';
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

  try {
    const randomResponses = await prisma.gPTResponse.findMany({
      where: {
        userId: userId,
      },
      take: 7,
      orderBy: {
        createdAt: 'desc',
      },
      select: {
        id: true,
        content: true,
        createdAt: true,
        updatedAt: true,
        furigana: true,
        isFuriganaEnabled: true,
        isPhoneticEnabled: true,
        isKanaEnabled: true,
        responseType: true
      },
    });

    return res.status(200).json(randomResponses);
  } catch (error) {
    console.error('Error fetching random responses:', error);
    return res.status(500).json({ message: 'Error fetching random responses' });
  }
}
