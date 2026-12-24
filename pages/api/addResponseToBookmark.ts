import { NextApiRequest, NextApiResponse } from 'next';
import { prisma } from '@/lib';
import { updateStreakOnActivity } from '@/lib/user/streakService';
import { migrateQuotaConsumption } from '@/lib/stripe/subscriptionService';
import { assertOwnedBookmark, requirePagesSessionUser } from '@/lib/user/session';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method === 'POST') {
    const userId = await requirePagesSessionUser(req, res);
    if (!userId) return;

    const { bookmarkId, gptResponseContent, cachedAudio, desktopBreakdownContent, mobileBreakdownContent, furigana, isFuriganaEnabled, isPhoneticEnabled, isKanaEnabled, responseType, tempResponseId, timezone } = req.body as {
      bookmarkId: string;
      gptResponseContent: string;
      cachedAudio?: { audio: string; mimeType: string } | null;
      desktopBreakdownContent?: string | null;
      mobileBreakdownContent?: string | null;
      furigana?: string | null;
      isFuriganaEnabled?: boolean | null;
      isPhoneticEnabled?: boolean | null;
      isKanaEnabled?: boolean | null;
      responseType?: string;
      tempResponseId?: string | null;
      timezone?: string;
    };

    try {
      if (!bookmarkId) {
        return res.status(400).json({ error: 'Bookmark ID is required' });
      }

      const owned = await assertOwnedBookmark(userId, bookmarkId);
      if (!owned.ok) {
        return res.status(owned.status).json({ error: owned.error });
      }

      const bookmark = owned.bookmark;

      // Create a new GPT response and link it to the bookmark using unchecked create
      const newResponse = await prisma.gPTResponse.create({
        data: {
          content: gptResponseContent,
          userId: userId,
          languageId: bookmark.languageId,
          bookmarks: {
            connect: { id: bookmarkId },
          },
          // Add cached data if available
          ...(cachedAudio && {
            audio: cachedAudio.audio,
            audioMimeType: cachedAudio.mimeType
          }),
          ...(desktopBreakdownContent && {
            breakdown: desktopBreakdownContent
          }),
          ...(mobileBreakdownContent && {
            mobileBreakdown: mobileBreakdownContent
          }),
          ...(furigana && {
            furigana: furigana
          }),
          ...(typeof isFuriganaEnabled === 'boolean' && {
            isFuriganaEnabled: isFuriganaEnabled
          }),
          ...(typeof isPhoneticEnabled === 'boolean' && {
            isPhoneticEnabled: isPhoneticEnabled
          }),
          ...(typeof isKanaEnabled === 'boolean' && {
            isKanaEnabled: isKanaEnabled
          }),
          ...(responseType && {
            responseType: responseType
          })
        },
      });

      // Update the bookmark's updatedAt field to reflect the interaction
      await prisma.bookmark.update({
        where: { id: bookmarkId },
        data: { updatedAt: new Date() }
      });

      // Carry forward any breakdown/TTS quota consumption that was recorded
      // against the in-memory temp id so dedup continues to work for the
      // newly persisted response. No-op when there are no rows to migrate.
      if (tempResponseId) {
        await migrateQuotaConsumption(userId, tempResponseId, newResponse.id);
      }

      // Update user's streak since they added a response to a deck
      const streakData = await updateStreakOnActivity(userId, timezone || 'UTC');

      res.status(200).json({ response: newResponse, streakData });
    } catch (error) {
      console.error('Error adding response to bookmark:', error);
      res.status(500).json({ error: 'Failed to add response to bookmark' });
    }
  } else {
    res.status(405).json({ message: 'Method not allowed' });
  }
}
