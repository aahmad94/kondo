import {
  generateUnsubscribeToken,
  validateUnsubscribeToken,
} from '@/lib/email/unsubscribeToken';

const TEST_SECRET = 'test-unsubscribe-secret';

describe('unsubscribe tokens', () => {
  const originalSecret = process.env.UNSUBSCRIBE_SECRET;

  beforeEach(() => {
    process.env.UNSUBSCRIBE_SECRET = TEST_SECRET;
  });

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.UNSUBSCRIBE_SECRET;
    } else {
      process.env.UNSUBSCRIBE_SECRET = originalSecret;
    }
    jest.useRealTimers();
  });

  it('accepts a valid signed token', async () => {
    const token = await generateUnsubscribeToken('user-a', 'ja');
    await expect(validateUnsubscribeToken(token)).resolves.toEqual({
      userId: 'user-a',
      languageCode: 'ja',
    });
  });

  it('rejects a tampered payload', async () => {
    const token = await generateUnsubscribeToken('user-a', 'ja');
    const [payload, signature] = token.split('.');
    const tamperedPayload = Buffer.from('user-b:ja:1', 'utf8').toString('base64url');
    await expect(validateUnsubscribeToken(`${tamperedPayload}.${signature}`)).resolves.toBeNull();
    expect(payload).toBeTruthy();
  });

  it('rejects a tampered signature', async () => {
    const token = await generateUnsubscribeToken('user-a', 'ja');
    const [payload, signature] = token.split('.');
    const flipped = Buffer.from(signature, 'base64url');
    flipped[0] = flipped[0] ^ 0xff;
    await expect(
      validateUnsubscribeToken(`${payload}.${flipped.toString('base64url')}`),
    ).resolves.toBeNull();
  });

  it('rejects an old unsigned token', async () => {
    const unsigned = Buffer.from(`user-a:ja:${Date.now()}`).toString('base64');
    await expect(validateUnsubscribeToken(unsigned)).resolves.toBeNull();
  });

  it('rejects an expired signed token', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    const token = await generateUnsubscribeToken('user-a', 'all');

    jest.setSystemTime(new Date('2026-02-01T00:00:00.000Z'));
    await expect(validateUnsubscribeToken(token)).resolves.toBeNull();
  });

  it('throws on generate and returns null on validate when the secret is missing', async () => {
    delete process.env.UNSUBSCRIBE_SECRET;
    await expect(generateUnsubscribeToken('user-a')).rejects.toThrow('UNSUBSCRIBE_SECRET is not configured');
    await expect(validateUnsubscribeToken('anything.here')).resolves.toBeNull();
  });
});
