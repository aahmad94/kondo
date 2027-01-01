/**
 * @jest-environment node
 */

import prisma from '../../../lib/database/prisma';
import {
  cacheFuriganaIfAllowed,
  resolveFuriganaResource,
} from '../../../lib/utils/furiganaAccess';

jest.mock('../../../lib/database/prisma', () => ({
  __esModule: true,
  default: {
    gPTResponse: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    communityResponse: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
  },
}));

const prismaMock = prisma as unknown as {
  gPTResponse: { findUnique: jest.Mock; update: jest.Mock };
  communityResponse: { findUnique: jest.Mock; update: jest.Mock };
};

describe('resolveFuriganaResource', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('allows the owner to read and write a GPT row', async () => {
    prismaMock.communityResponse.findUnique.mockResolvedValue(null);
    prismaMock.gPTResponse.findUnique.mockResolvedValue({
      id: 'gpt-1',
      userId: 'session-user',
      furigana: '<ruby>本<rt>ほん</rt></ruby>',
      responseType: 'response',
    });

    await expect(resolveFuriganaResource('session-user', 'gpt-1')).resolves.toEqual({
      ok: true,
      kind: 'gpt',
      canWrite: true,
      furigana: '<ruby>本<rt>ほん</rt></ruby>',
      responseType: 'response',
    });
    expect(prismaMock.gPTResponse.findUnique).toHaveBeenCalledTimes(1);
  });

  it('returns 403 when the GPT row belongs to another user', async () => {
    prismaMock.communityResponse.findUnique.mockResolvedValue(null);
    prismaMock.gPTResponse.findUnique.mockResolvedValue({
      id: 'gpt-2',
      userId: 'other-user',
      furigana: null,
      responseType: 'response',
    });

    await expect(resolveFuriganaResource('session-user', 'gpt-2')).resolves.toEqual({
      ok: false,
      status: 403,
      error: 'Forbidden',
    });
  });

  it('lets a signed-in user read a community row without write access', async () => {
    prismaMock.communityResponse.findUnique.mockResolvedValue({
      id: 'community-1',
      creatorUserId: 'creator-user',
      furigana: null,
      responseType: 'clarification',
    });
    prismaMock.gPTResponse.findUnique.mockResolvedValue(null);

    await expect(resolveFuriganaResource('session-user', 'community-1')).resolves.toEqual({
      ok: true,
      kind: 'community',
      canWrite: false,
      furigana: null,
      responseType: 'clarification',
    });
  });

  it('lets the community creator write cached furigana', async () => {
    prismaMock.communityResponse.findUnique.mockResolvedValue({
      id: 'community-1',
      creatorUserId: 'session-user',
      furigana: null,
      responseType: 'response',
    });
    prismaMock.gPTResponse.findUnique.mockResolvedValue(null);

    await expect(resolveFuriganaResource('session-user', 'community-1')).resolves.toMatchObject({
      ok: true,
      kind: 'community',
      canWrite: true,
    });
  });
});

describe('cacheFuriganaIfAllowed', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('does not write another user\'s community row', async () => {
    await cacheFuriganaIfAllowed(
      {
        ok: true,
        kind: 'community',
        canWrite: false,
        furigana: null,
        responseType: 'response',
      },
      'community-1',
      '<ruby>本<rt>ほん</rt></ruby>',
    );

    expect(prismaMock.communityResponse.update).not.toHaveBeenCalled();
    expect(prismaMock.gPTResponse.update).not.toHaveBeenCalled();
  });

  it('writes furigana onto the owner GPT row', async () => {
    prismaMock.gPTResponse.update.mockResolvedValue({});

    await cacheFuriganaIfAllowed(
      {
        ok: true,
        kind: 'gpt',
        canWrite: true,
        furigana: null,
        responseType: 'response',
      },
      'gpt-1',
      '<ruby>本<rt>ほん</rt></ruby>',
    );

    expect(prismaMock.gPTResponse.update).toHaveBeenCalledWith({
      where: { id: 'gpt-1' },
      data: { furigana: '<ruby>本<rt>ほん</rt></ruby>' },
    });
  });
});
