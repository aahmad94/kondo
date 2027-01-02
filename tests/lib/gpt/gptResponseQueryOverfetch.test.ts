/**
 * @jest-environment node
 */
import * as GPTResponseService from '../../../lib/gpt/GPTResponseService';
import {
  getUserResponseStats,
  toggleResponsePause,
  updateFuriganaEnabled,
  updateKanaEnabled,
  updatePhoneticEnabled,
} from '../../../lib/gpt/GPTResponseService';
import prisma from '../../../lib/database/prisma';

jest.mock('../../../lib/database/prisma', () => ({
  __esModule: true,
  default: {
    gPTResponse: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      groupBy: jest.fn(),
      count: jest.fn(),
    },
  },
}));

const prismaMock = prisma as unknown as {
  gPTResponse: {
    findMany: jest.Mock;
    findUnique: jest.Mock;
    update: jest.Mock;
    groupBy: jest.Mock;
    count: jest.Mock;
  };
};

describe('GPT response query overfetch fixes', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('getUserResponseStats', () => {
    it('aggregates ranks with groupBy and keeps the existing stats shape', async () => {
      prismaMock.gPTResponse.groupBy.mockResolvedValue([
        { rank: 1, _count: { _all: 2 } },
        { rank: 2, _count: { _all: 1 } },
        { rank: 3, _count: { _all: 1 } },
        { rank: null, _count: { _all: 1 } },
      ]);

      const stats = await getUserResponseStats('user-1', 'ja');

      expect(prismaMock.gPTResponse.findMany).not.toHaveBeenCalled();
      expect(prismaMock.gPTResponse.groupBy).toHaveBeenCalledWith({
        by: ['rank'],
        where: {
          userId: 'user-1',
          language: { code: 'ja' },
        },
        _count: { _all: true },
      });
      expect(stats).toEqual({
        total: 5,
        rank1: { count: 2, percentage: 40 },
        rank2: { count: 1, percentage: 20 },
        rank3: { count: 1, percentage: 20 },
      });
    });

    it('returns zeroed stats when the user has no responses', async () => {
      prismaMock.gPTResponse.groupBy.mockResolvedValue([]);

      await expect(getUserResponseStats('user-1', 'es')).resolves.toEqual({
        total: 0,
        rank1: { count: 0, percentage: 0 },
        rank2: { count: 0, percentage: 0 },
        rank3: { count: 0, percentage: 0 },
      });
    });

    it('rounds percentages the same way as the previous in-memory counts', async () => {
      prismaMock.gPTResponse.groupBy.mockResolvedValue([
        { rank: 1, _count: { _all: 1 } },
        { rank: 2, _count: { _all: 1 } },
        { rank: 3, _count: { _all: 1 } },
      ]);

      const stats = await getUserResponseStats('user-1', 'ja');

      expect(stats.rank1.percentage).toBe(33);
      expect(stats.rank2.percentage).toBe(33);
      expect(stats.rank3.percentage).toBe(33);
    });
  });

  describe('toggle helpers', () => {
    const existenceSelect = {
      where: { id: 'resp-1' },
      select: { id: true },
    };

    it('checks pause existence with id only, then updates', async () => {
      prismaMock.gPTResponse.findUnique.mockResolvedValue({ id: 'resp-1' });
      prismaMock.gPTResponse.update.mockResolvedValue({ id: 'resp-1', isPaused: true });

      await expect(toggleResponsePause('resp-1', true)).resolves.toEqual({
        id: 'resp-1',
        isPaused: true,
      });

      expect(prismaMock.gPTResponse.findUnique).toHaveBeenCalledWith(existenceSelect);
      expect(prismaMock.gPTResponse.update).toHaveBeenCalledWith({
        where: { id: 'resp-1' },
        data: { isPaused: true },
        select: { id: true, isPaused: true },
      });
    });

    it('throws Response not found for a missing pause target without updating', async () => {
      prismaMock.gPTResponse.findUnique.mockResolvedValue(null);

      await expect(toggleResponsePause('missing', false)).rejects.toThrow('Response not found');
      expect(prismaMock.gPTResponse.update).not.toHaveBeenCalled();
    });

    it('checks furigana existence with id only, then updates', async () => {
      prismaMock.gPTResponse.findUnique.mockResolvedValue({ id: 'resp-1' });
      prismaMock.gPTResponse.update.mockResolvedValue({ id: 'resp-1', isFuriganaEnabled: true });

      await expect(updateFuriganaEnabled('resp-1', true)).resolves.toEqual({
        id: 'resp-1',
        isFuriganaEnabled: true,
      });

      expect(prismaMock.gPTResponse.findUnique).toHaveBeenCalledWith(existenceSelect);
      expect(prismaMock.gPTResponse.update).toHaveBeenCalledWith({
        where: { id: 'resp-1' },
        data: { isFuriganaEnabled: true },
        select: { id: true, isFuriganaEnabled: true },
      });
    });

    it('checks phonetic existence with id only, then updates', async () => {
      prismaMock.gPTResponse.findUnique.mockResolvedValue({ id: 'resp-1' });
      prismaMock.gPTResponse.update.mockResolvedValue({ id: 'resp-1', isPhoneticEnabled: false });

      await expect(updatePhoneticEnabled('resp-1', false)).resolves.toEqual({
        id: 'resp-1',
        isPhoneticEnabled: false,
      });

      expect(prismaMock.gPTResponse.findUnique).toHaveBeenCalledWith(existenceSelect);
      expect(prismaMock.gPTResponse.update).toHaveBeenCalledWith({
        where: { id: 'resp-1' },
        data: { isPhoneticEnabled: false },
        select: { id: true, isPhoneticEnabled: true },
      });
    });

    it('checks kana existence with id only, then updates', async () => {
      prismaMock.gPTResponse.findUnique.mockResolvedValue({ id: 'resp-1' });
      prismaMock.gPTResponse.update.mockResolvedValue({ id: 'resp-1', isKanaEnabled: false });

      await expect(updateKanaEnabled('resp-1', false)).resolves.toEqual({
        id: 'resp-1',
        isKanaEnabled: false,
      });

      expect(prismaMock.gPTResponse.findUnique).toHaveBeenCalledWith(existenceSelect);
      expect(prismaMock.gPTResponse.update).toHaveBeenCalledWith({
        where: { id: 'resp-1' },
        data: { isKanaEnabled: false },
        select: { id: true, isKanaEnabled: true },
      });
    });

    it.each([
      ['furigana', updateFuriganaEnabled],
      ['phonetic', updatePhoneticEnabled],
      ['kana', updateKanaEnabled],
    ] as const)('throws Response not found for a missing %s target', async (_label, updater) => {
      prismaMock.gPTResponse.findUnique.mockResolvedValue(null);

      await expect(updater('missing', true)).rejects.toThrow('Response not found');
      expect(prismaMock.gPTResponse.update).not.toHaveBeenCalled();
    });

    it('still skips the database for temporary furigana, phonetic, and kana ids', async () => {
      await expect(updateFuriganaEnabled('temp-1', true)).resolves.toEqual({
        id: 'temp-1',
        isFuriganaEnabled: true,
      });
      await expect(updatePhoneticEnabled('temp-1', false)).resolves.toEqual({
        id: 'temp-1',
        isPhoneticEnabled: false,
      });
      await expect(updateKanaEnabled('temp-1', false)).resolves.toEqual({
        id: 'temp-1',
        isKanaEnabled: false,
      });

      expect(prismaMock.gPTResponse.findUnique).not.toHaveBeenCalled();
      expect(prismaMock.gPTResponse.update).not.toHaveBeenCalled();
    });
  });

  it('does not export the unused unbounded getUserResponses helper', () => {
    expect(GPTResponseService).not.toHaveProperty('getUserResponses');
  });
});
