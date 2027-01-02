/**
 * @jest-environment node
 */

jest.mock('../../../lib/database/prisma', () => ({
  __esModule: true,
  default: {
    gPTResponse: {
      findMany: jest.fn(),
      deleteMany: jest.fn(),
    },
    communityResponse: {
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    bookmark: {
      deleteMany: jest.fn(),
    },
    $transaction: jest.fn(),
  },
}))

jest.mock('../../../lib/user/languageService', () => ({
  getUserLanguageId: jest.fn(),
}))

import { deleteBookmark } from '../../../lib/bookmarks/bookmarkService'
import prisma from '../../../lib/database/prisma'

const mockPrisma = jest.mocked(prisma)

describe('deleteBookmark importCount updates', () => {
  const userId = 'user-123'
  const bookmarkId = 'bookmark-1'

  beforeEach(() => {
    jest.clearAllMocks()
    mockPrisma.$transaction.mockImplementation(async (callback: any) => callback(mockPrisma))
    mockPrisma.gPTResponse.deleteMany.mockResolvedValue({ count: 2 })
    mockPrisma.bookmark.deleteMany.mockResolvedValue({ count: 1 })
    mockPrisma.communityResponse.updateMany.mockResolvedValue({ count: 2 })
  })

  it('decrements importCount once for all imported cards in the deck', async () => {
    mockPrisma.gPTResponse.findMany.mockResolvedValue([
      { id: 'resp-1', communityImport: { communityResponseId: 'community-1' } },
      { id: 'resp-2', communityImport: { communityResponseId: 'community-2' } },
      { id: 'resp-3', communityImport: null },
    ] as any)

    const result = await deleteBookmark(userId, bookmarkId)

    expect(result).toEqual({ count: 1 })
    expect(mockPrisma.gPTResponse.findMany).toHaveBeenCalledWith({
      where: {
        bookmarks: {
          some: {
            id: bookmarkId,
            userId,
          },
        },
      },
      include: {
        communityImport: true,
      },
    })
    expect(mockPrisma.communityResponse.update).not.toHaveBeenCalled()
    expect(mockPrisma.communityResponse.updateMany).toHaveBeenCalledTimes(1)
    expect(mockPrisma.communityResponse.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['community-1', 'community-2'] } },
      data: { importCount: { decrement: 1 } },
    })
    expect(mockPrisma.gPTResponse.deleteMany).toHaveBeenCalledWith({
      where: {
        bookmarks: {
          some: {
            id: bookmarkId,
            userId,
          },
        },
      },
    })
    expect(mockPrisma.bookmark.deleteMany).toHaveBeenCalledWith({
      where: {
        id: bookmarkId,
        userId,
      },
    })
  })

  it('does not update importCount when the deck has no imported cards', async () => {
    mockPrisma.gPTResponse.findMany.mockResolvedValue([
      { id: 'resp-1', communityImport: null },
    ] as any)

    await deleteBookmark(userId, bookmarkId)

    expect(mockPrisma.communityResponse.updateMany).not.toHaveBeenCalled()
    expect(mockPrisma.communityResponse.update).not.toHaveBeenCalled()
    expect(mockPrisma.gPTResponse.deleteMany).toHaveBeenCalled()
    expect(mockPrisma.bookmark.deleteMany).toHaveBeenCalled()
  })
})
