/**
 * @jest-environment node
 */

jest.mock('../../../lib/database/prisma', () => ({
  __esModule: true,
  default: {
    communityResponse: {
      findMany: jest.fn(),
      updateMany: jest.fn(),
    },
    communityImport: {
      findMany: jest.fn(),
      createMany: jest.fn(),
    },
    bookmark: {
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    gPTResponse: {
      create: jest.fn(),
      createManyAndReturn: jest.fn(),
    },
    $transaction: jest.fn(),
  },
}))

jest.mock('../../../lib/user/aliasService', () => ({
  hasPublicAlias: jest.fn(),
}))

jest.mock('../../../lib/bookmarks/bookmarkService', () => ({
  createBookmark: jest.fn(),
  checkBookmarkExists: jest.fn(),
}))

jest.mock('../../../lib/user/languageService', () => ({
  getUserLanguageId: jest.fn(),
}))

jest.mock('../../../lib/user/streakService', () => ({
  updateStreakOnActivity: jest.fn(),
}))

import { importEntireCommunityBookmark } from '../../../lib/community/communityService'
import prisma from '../../../lib/database/prisma'
import { getUserLanguageId } from '../../../lib/user/languageService'
import { updateStreakOnActivity } from '../../../lib/user/streakService'

const mockPrisma = jest.mocked(prisma)
const mockGetUserLanguageId = jest.mocked(getUserLanguageId)
const mockUpdateStreakOnActivity = jest.mocked(updateStreakOnActivity)

const userId = 'user-importer'
const languageId = 'lang-ja'
const bookmarkTitle = 'Travel phrases'
const streakData = {
  currentStreak: 2,
  maxStreak: 4,
  lastActivityDate: new Date('2026-01-01T00:00:00.000Z'),
  isNewStreak: false,
  wasStreakBroken: false,
}

function communityCard(overrides: Record<string, unknown> = {}) {
  return {
    id: 'community-1',
    creatorUserId: 'user-creator',
    content: 'こんにちは',
    breakdown: 'hello',
    mobileBreakdown: 'hello',
    furigana: 'konnichiwa',
    audio: 'audio-blob-1',
    audioMimeType: 'audio/mpeg',
    responseType: 'response',
    creator: { alias: 'sensei' },
    language: { id: languageId, code: 'ja' },
    ...overrides,
  }
}

describe('importEntireCommunityBookmark', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockGetUserLanguageId.mockResolvedValue(languageId)
    mockUpdateStreakOnActivity.mockResolvedValue(streakData)
    mockPrisma.$transaction.mockImplementation(async (callback: any) => callback(mockPrisma))
    mockPrisma.communityImport.findMany.mockResolvedValue([])
    mockPrisma.communityImport.createMany.mockResolvedValue({ count: 0 })
    mockPrisma.communityResponse.updateMany.mockResolvedValue({ count: 0 })
    mockPrisma.bookmark.update.mockResolvedValue({ id: 'bookmark-1' } as any)
    ;(mockPrisma.gPTResponse.createManyAndReturn as jest.Mock).mockImplementation(async ({ data }: any) =>
      data.map((row: any, index: number) => ({
        id: `imported-${index + 1}`,
        ...row,
      }))
    )
  })

  it('batch-creates imported cards, import rows, and a grouped importCount update', async () => {
    const cards = [
      communityCard({ id: 'community-1', content: 'one', audio: 'audio-1' }),
      communityCard({ id: 'community-2', content: 'two', audio: 'audio-2', responseType: 'clarification' }),
    ]
    const bookmark = { id: 'bookmark-1', title: bookmarkTitle, userId, languageId }

    mockPrisma.communityResponse.findMany.mockResolvedValue(cards as any)
    mockPrisma.bookmark.findFirst.mockResolvedValue(null)
    mockPrisma.bookmark.create.mockResolvedValue(bookmark as any)

    const result = await importEntireCommunityBookmark(userId, bookmarkTitle, undefined, 'UTC')

    expect(result).toEqual({
      success: true,
      response: expect.objectContaining({ id: 'imported-1', content: 'one', communityResponseId: 'community-1' }),
      bookmark,
      wasBookmarkCreated: true,
      importedCount: 2,
      streakData,
    })
    expect(mockPrisma.communityResponse.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          bookmarkTitle,
          languageId,
          isActive: true,
        },
        take: 50,
        orderBy: { id: 'asc' },
      })
    )
    expect(mockPrisma.gPTResponse.create).not.toHaveBeenCalled()
    expect(mockPrisma.gPTResponse.createManyAndReturn).toHaveBeenCalledTimes(1)
    expect(mockPrisma.gPTResponse.createManyAndReturn).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          content: 'one',
          userId,
          languageId,
          source: 'imported',
          communityResponseId: 'community-1',
          audio: 'audio-1',
          isFuriganaEnabled: false,
          isKanaEnabled: true,
        }),
        expect.objectContaining({
          content: 'two',
          communityResponseId: 'community-2',
          audio: 'audio-2',
          isFuriganaEnabled: true,
          isKanaEnabled: false,
        }),
      ],
    })
    expect(mockPrisma.bookmark.update).toHaveBeenCalledWith({
      where: { id: 'bookmark-1' },
      data: {
        responses: {
          connect: [{ id: 'imported-1' }, { id: 'imported-2' }],
        },
        updatedAt: expect.any(Date),
      },
    })
    expect(mockPrisma.communityImport.createMany).toHaveBeenCalledWith({
      data: [
        {
          userId,
          communityResponseId: 'community-1',
          importedResponseId: 'imported-1',
          importedBookmarkId: 'bookmark-1',
          wasBookmarkCreated: true,
        },
        {
          userId,
          communityResponseId: 'community-2',
          importedResponseId: 'imported-2',
          importedBookmarkId: 'bookmark-1',
          wasBookmarkCreated: false,
        },
      ],
    })
    expect(mockPrisma.communityResponse.updateMany).toHaveBeenCalledTimes(1)
    expect(mockPrisma.communityResponse.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['community-1', 'community-2'] } },
      data: { importCount: { increment: 1 } },
    })
    expect(mockUpdateStreakOnActivity).toHaveBeenCalledWith(userId, 'UTC')
  })

  it('loads large decks in pages and imports each page in a batch', async () => {
    const firstPage = Array.from({ length: 50 }, (_, index) =>
      communityCard({
        id: `community-${String(index + 1).padStart(2, '0')}`,
        content: `card-${index + 1}`,
      })
    )
    const secondPage = [
      communityCard({ id: 'community-51', content: 'card-51' }),
    ]
    const bookmark = { id: 'bookmark-existing', title: bookmarkTitle, userId, languageId }

    mockPrisma.communityResponse.findMany
      .mockResolvedValueOnce(firstPage as any)
      .mockResolvedValueOnce(secondPage as any)
    mockPrisma.bookmark.findFirst.mockResolvedValue(bookmark as any)
    ;(mockPrisma.gPTResponse.createManyAndReturn as jest.Mock).mockImplementation(async ({ data }: any) =>
      data.map((row: any) => ({
        id: `imported-${row.communityResponseId}`,
        ...row,
      }))
    )

    const result = await importEntireCommunityBookmark(userId, bookmarkTitle)

    expect(result.success).toBe(true)
    expect(result.importedCount).toBe(51)
    expect(result.wasBookmarkCreated).toBe(false)
    expect(result.bookmark).toEqual(bookmark)
    expect(mockPrisma.communityResponse.findMany).toHaveBeenCalledTimes(2)
    expect(mockPrisma.communityResponse.findMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ take: 50 })
    )
    expect(mockPrisma.communityResponse.findMany).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        take: 50,
        skip: 1,
        cursor: { id: 'community-50' },
      })
    )
    expect(mockPrisma.gPTResponse.createManyAndReturn).toHaveBeenCalledTimes(2)
    expect(mockPrisma.communityImport.createMany).toHaveBeenCalledTimes(2)
    expect(mockPrisma.communityResponse.updateMany).toHaveBeenCalledTimes(2)
    expect(mockPrisma.bookmark.create).not.toHaveBeenCalled()
  })

  it('skips the importer\'s own cards and cards that were already imported', async () => {
    mockPrisma.communityResponse.findMany.mockResolvedValue([
      communityCard({ id: 'own-card', creatorUserId: userId }),
      communityCard({ id: 'already-imported' }),
      communityCard({ id: 'fresh-card', content: 'fresh' }),
    ] as any)
    mockPrisma.communityImport.findMany.mockResolvedValue([
      { communityResponseId: 'already-imported' },
    ] as any)
    mockPrisma.bookmark.findFirst.mockResolvedValue({
      id: 'bookmark-1',
      title: bookmarkTitle,
      userId,
      languageId,
    } as any)

    const result = await importEntireCommunityBookmark(userId, bookmarkTitle)

    expect(result.success).toBe(true)
    expect(result.importedCount).toBe(1)
    expect(mockPrisma.gPTResponse.createManyAndReturn).toHaveBeenCalledWith({
      data: [expect.objectContaining({ communityResponseId: 'fresh-card', content: 'fresh' })],
    })
    expect(mockPrisma.communityResponse.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['fresh-card'] } },
      data: { importCount: { increment: 1 } },
    })
  })

  it('imports into a target bookmark without creating a new one', async () => {
    const targetBookmark = { id: 'target-bookmark', title: 'My deck', userId, languageId }
    mockPrisma.communityResponse.findMany.mockResolvedValue([communityCard()] as any)
    mockPrisma.bookmark.findFirst.mockResolvedValue(targetBookmark as any)

    const result = await importEntireCommunityBookmark(userId, bookmarkTitle, 'target-bookmark')

    expect(result.success).toBe(true)
    expect(result.bookmark).toEqual(targetBookmark)
    expect(result.wasBookmarkCreated).toBe(false)
    expect(mockPrisma.bookmark.findFirst).toHaveBeenCalledWith({
      where: { id: 'target-bookmark', userId },
    })
    expect(mockPrisma.bookmark.create).not.toHaveBeenCalled()
    expect(mockPrisma.communityImport.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          importedBookmarkId: 'target-bookmark',
          wasBookmarkCreated: false,
        }),
      ],
    })
  })

  it('returns the existing empty-deck and already-imported errors', async () => {
    mockPrisma.communityResponse.findMany.mockResolvedValueOnce([])

    await expect(importEntireCommunityBookmark(userId, bookmarkTitle)).resolves.toEqual({
      success: false,
      error: 'No responses found for this bookmark',
    })

    mockPrisma.communityResponse.findMany.mockResolvedValueOnce([
      communityCard({ creatorUserId: userId }),
    ] as any)

    await expect(importEntireCommunityBookmark(userId, bookmarkTitle)).resolves.toEqual({
      success: false,
      error: 'All responses from this bookmark have already been imported or are your own',
    })
    expect(mockPrisma.$transaction).not.toHaveBeenCalled()
    expect(mockUpdateStreakOnActivity).not.toHaveBeenCalled()
  })

  it('returns the generic failure when the target bookmark is missing', async () => {
    mockPrisma.communityResponse.findMany.mockResolvedValue([communityCard()] as any)
    mockPrisma.bookmark.findFirst.mockResolvedValue(null)

    await expect(
      importEntireCommunityBookmark(userId, bookmarkTitle, 'missing-bookmark')
    ).resolves.toEqual({
      success: false,
      error: 'Failed to import bookmark. Please try again.',
    })
    expect(mockPrisma.gPTResponse.createManyAndReturn).not.toHaveBeenCalled()
  })
})
