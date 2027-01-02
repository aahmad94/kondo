/**
 * @jest-environment node
 */
import { convertTextToSpeech } from '../../../lib/gpt/GPTResponseService';
import { getCommunityAudio } from '../../../lib/community/communityAudioService';
import { gateDailyResponseFeature } from '../../../lib/stripe/subscriptionService';
import prisma from '../../../lib/database/prisma';
import {
  resetTtsAudioCacheForTests,
  TEMP_TTS_CACHE_TTL_MS,
} from '../../../lib/utils/ttsAudioCache';

jest.mock('../../../lib/stripe/subscriptionService', () => ({
  gateDailyResponseFeature: jest.fn(),
}));

jest.mock('../../../lib/database/prisma', () => ({
  __esModule: true,
  default: {
    gPTResponse: {
      findUnique: jest.fn(),
      updateMany: jest.fn(),
    },
    seedResponse: {
      findUnique: jest.fn(),
      updateMany: jest.fn(),
    },
    communityResponse: {
      findUnique: jest.fn(),
      updateMany: jest.fn(),
    },
  },
}));

const gateDailyResponseFeatureMock = gateDailyResponseFeature as jest.MockedFunction<typeof gateDailyResponseFeature>;
const prismaMock = prisma as unknown as {
  gPTResponse: { findUnique: jest.Mock; updateMany: jest.Mock };
  seedResponse: { findUnique: jest.Mock; updateMany: jest.Mock };
  communityResponse: { findUnique: jest.Mock; updateMany: jest.Mock };
};

const AUDIO_BYTES = Uint8Array.from([1, 2, 3, 4]);
const AUDIO_BASE64 = Buffer.from(AUDIO_BYTES).toString('base64');
const AUDIO_MIME = 'audio/mpeg';

function elevenLabsOkResponse() {
  return {
    ok: true,
    blob: async () => new Blob([AUDIO_BYTES], { type: AUDIO_MIME }),
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

async function waitForFetch(fetchMock: jest.Mock) {
  for (let i = 0; i < 50; i += 1) {
    if (fetchMock.mock.calls.length > 0) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error('Timed out waiting for ElevenLabs fetch');
}

describe('TTS cache stampede protection', () => {
  const fetchMock = jest.fn();
  const commit = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    resetTtsAudioCacheForTests();
    global.fetch = fetchMock as unknown as typeof fetch;
    commit.mockResolvedValue(undefined);
    gateDailyResponseFeatureMock.mockResolvedValue({ commit });
    fetchMock.mockResolvedValue(elevenLabsOkResponse());
  });

  it('coalesces two simultaneous GPT cache misses into one ElevenLabs call', async () => {
    const stored = { audio: null as string | null, audioMimeType: null as string | null };
    prismaMock.gPTResponse.findUnique.mockImplementation(async () => ({
      audio: stored.audio,
      audioMimeType: stored.audioMimeType,
      source: 'local',
      seedResponseId: null,
    }));
    prismaMock.gPTResponse.updateMany.mockImplementation(async ({ data }) => {
      if (stored.audio == null) {
        stored.audio = data.audio;
        stored.audioMimeType = data.audioMimeType;
        return { count: 1 };
      }
      return { count: 0 };
    });

    const gate = deferred<void>();
    fetchMock.mockImplementation(async () => {
      await gate.promise;
      return elevenLabsOkResponse();
    });

    const first = convertTextToSpeech('こんにちは', 'ja', 'resp-1', 'user-1');
    const second = convertTextToSpeech('こんにちは', 'ja', 'resp-1', 'user-1');
    await waitForFetch(fetchMock);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    gate.resolve();

    const [a, b] = await Promise.all([first, second]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(a).toEqual({ audio: AUDIO_BASE64, mimeType: AUDIO_MIME });
    expect(b).toEqual(a);
    expect(prismaMock.gPTResponse.updateMany).toHaveBeenCalledTimes(1);
    expect(prismaMock.gPTResponse.updateMany).toHaveBeenCalledWith({
      where: { id: 'resp-1', audio: null },
      data: { audio: AUDIO_BASE64, audioMimeType: AUDIO_MIME },
    });
  });

  it('returns the stored clip when another writer wins the DB race', async () => {
    prismaMock.gPTResponse.findUnique
      .mockResolvedValueOnce({
        audio: null,
        audioMimeType: null,
        source: 'local',
        seedResponseId: null,
      })
      .mockResolvedValueOnce({
        audio: null,
        audioMimeType: null,
      })
      .mockResolvedValueOnce({
        audio: 'winner-audio',
        audioMimeType: AUDIO_MIME,
      });
    prismaMock.gPTResponse.updateMany.mockResolvedValue({ count: 0 });

    const result = await convertTextToSpeech('こんにちは', 'ja', 'resp-race', 'user-1');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ audio: 'winner-audio', mimeType: AUDIO_MIME });
  });

  it('coalesces simultaneous unsaved TTS requests into one ElevenLabs call', async () => {
    const gate = deferred<void>();
    fetchMock.mockImplementation(async () => {
      await gate.promise;
      return elevenLabsOkResponse();
    });

    const first = convertTextToSpeech('unsaved line', 'ja', undefined, 'user-1');
    const second = convertTextToSpeech('unsaved line', 'ja', undefined, 'user-1');
    await waitForFetch(fetchMock);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    gate.resolve();

    const [a, b] = await Promise.all([first, second]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(a).toEqual({ audio: AUDIO_BASE64, mimeType: AUDIO_MIME });
    expect(b).toEqual(a);
  });

  it('reuses short-lived cache for repeats without a persisted responseId', async () => {
    const first = await convertTextToSpeech('unsaved line', 'ja', undefined, 'user-1');
    const second = await convertTextToSpeech('unsaved line', 'ja', undefined, 'user-1');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(second).toEqual(first);
    expect(prismaMock.gPTResponse.updateMany).not.toHaveBeenCalled();
  });

  it('reuses short-lived cache for temp response ids that have no DB row', async () => {
    prismaMock.gPTResponse.findUnique.mockResolvedValue(null);

    const first = await convertTextToSpeech('temp line', 'es', 'temp-abc', 'user-1');
    const second = await convertTextToSpeech('temp line', 'es', 'temp-abc', 'user-1');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(second).toEqual(first);
  });

  it('expires the short-lived cache after the TTL', async () => {
    const nowSpy = jest.spyOn(Date, 'now');
    nowSpy.mockReturnValue(1_000_000);

    await convertTextToSpeech('ttl line', 'ja', undefined, 'user-1');
    nowSpy.mockReturnValue(1_000_000 + TEMP_TTS_CACHE_TTL_MS + 1);
    await convertTextToSpeech('ttl line', 'ja', undefined, 'user-1');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    nowSpy.mockRestore();
  });

  it('coalesces concurrent seed-copy misses onto one catalog write', async () => {
    const catalog = { audio: null as string | null, audioMimeType: null as string | null };
    prismaMock.gPTResponse.findUnique.mockImplementation(async ({ where }) => ({
      audio: null,
      audioMimeType: null,
      source: 'seed',
      seedResponseId: 'seed-1',
      id: where.id,
    }));
    prismaMock.seedResponse.findUnique.mockImplementation(async () => ({
      audio: catalog.audio,
      audioMimeType: catalog.audioMimeType,
    }));
    prismaMock.seedResponse.updateMany.mockImplementation(async ({ data }) => {
      if (catalog.audio == null) {
        catalog.audio = data.audio;
        catalog.audioMimeType = data.audioMimeType;
        return { count: 1 };
      }
      return { count: 0 };
    });

    const gate = deferred<void>();
    fetchMock.mockImplementation(async () => {
      await gate.promise;
      return elevenLabsOkResponse();
    });

    const first = convertTextToSpeech('seed line', 'ja', 'copy-a', 'user-1');
    const second = convertTextToSpeech('seed line', 'ja', 'copy-b', 'user-2');
    await waitForFetch(fetchMock);
    gate.resolve();

    const [a, b] = await Promise.all([first, second]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(a).toEqual(b);
    expect(prismaMock.seedResponse.updateMany).toHaveBeenCalledTimes(1);
    expect(prismaMock.gPTResponse.updateMany).not.toHaveBeenCalled();
  });

  it('coalesces two simultaneous community cache misses into one ElevenLabs call', async () => {
    const stored = { audio: null as string | null, audioMimeType: null as string | null };
    prismaMock.communityResponse.findUnique.mockImplementation(async () => ({
      audio: stored.audio,
      audioMimeType: stored.audioMimeType,
    }));
    prismaMock.communityResponse.updateMany.mockImplementation(async ({ data }) => {
      if (stored.audio == null) {
        stored.audio = data.audio;
        stored.audioMimeType = data.audioMimeType;
        return { count: 1 };
      }
      return { count: 0 };
    });

    const gate = deferred<void>();
    fetchMock.mockImplementation(async () => {
      await gate.promise;
      return elevenLabsOkResponse();
    });

    const first = getCommunityAudio('community-1', 'community line', 'ja', 'user-1');
    const second = getCommunityAudio('community-1', 'community line', 'ja', 'user-2');
    await waitForFetch(fetchMock);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    gate.resolve();

    const [a, b] = await Promise.all([first, second]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(a).toEqual({ audio: AUDIO_BASE64, mimeType: AUDIO_MIME });
    expect(b).toEqual(a);
    expect(prismaMock.communityResponse.updateMany).toHaveBeenCalledWith({
      where: { id: 'community-1', audio: null },
      data: { audio: AUDIO_BASE64, audioMimeType: AUDIO_MIME },
    });
  });
});
