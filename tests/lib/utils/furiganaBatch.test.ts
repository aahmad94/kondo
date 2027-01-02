/**
 * @jest-environment node
 */

import {
  buildFuriganaBatchUserMessage,
  parseFuriganaBatchResult,
} from '../../../lib/utils/furiganaBatch';
import { completeChat } from '../../../lib/gpt/completeChat';
import { generateFuriganaMarkupBatch } from '../../../lib/utils/furiganaGenerate';

jest.mock('../../../lib/gpt/completeChat', () => ({
  completeChat: jest.fn(),
}));

const completeChatMock = completeChat as jest.MockedFunction<typeof completeChat>;

const RUBY_A = '<ruby>今日<rp>(</rp><rt>きょう</rt><rp>)</rp></ruby>';
const RUBY_B = '<ruby>学校<rp>(</rp><rt>がっこう</rt><rp>)</rp></ruby>に<ruby>行<rp>(</rp><rt>い</rt><rp>)</rp></ruby>く';

describe('parseFuriganaBatchResult', () => {
  it('parses numbered ruby lines in order', () => {
    const raw = `1/ ${RUBY_A}\n2/ ${RUBY_B}`;
    expect(parseFuriganaBatchResult(raw, 2)).toEqual([RUBY_A, RUBY_B]);
  });

  it('parses a JSON array of ruby fragments', () => {
    const raw = JSON.stringify([RUBY_A, RUBY_B]);
    expect(parseFuriganaBatchResult(raw, 2)).toEqual([RUBY_A, RUBY_B]);
  });

  it('unwraps a markdown fence before parsing', () => {
    const raw = '```html\n1/ ' + RUBY_A + '\n2/ ' + RUBY_B + '\n```';
    expect(parseFuriganaBatchResult(raw, 2)).toEqual([RUBY_A, RUBY_B]);
  });

  it('returns null when the block count does not match', () => {
    expect(parseFuriganaBatchResult(`1/ ${RUBY_A}`, 2)).toBeNull();
  });

  it('returns null when a line is not usable ruby', () => {
    expect(parseFuriganaBatchResult('1/ 今日\n2/ ' + RUBY_B, 2)).toBeNull();
  });
});

describe('buildFuriganaBatchUserMessage', () => {
  it('lists every phrase in one user message', () => {
    const message = buildFuriganaBatchUserMessage(['今日', '学校に行く']);
    expect(message).toContain('1/ 今日');
    expect(message).toContain('2/ 学校に行く');
    expect(message).toContain('exactly 2 lines');
  });
});

describe('generateFuriganaMarkupBatch', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('uses one completion for multiple phrases', async () => {
    completeChatMock.mockResolvedValue(`1/ ${RUBY_A}\n2/ ${RUBY_B}`);

    await expect(generateFuriganaMarkupBatch(['今日', '学校に行く'])).resolves.toEqual([
      RUBY_A,
      RUBY_B,
    ]);
    expect(completeChatMock).toHaveBeenCalledTimes(1);
  });

  it('falls back to one call per phrase when batch parsing fails', async () => {
    completeChatMock
      .mockResolvedValueOnce('not ruby')
      .mockResolvedValueOnce(RUBY_A)
      .mockResolvedValueOnce(RUBY_B);

    await expect(generateFuriganaMarkupBatch(['今日', '学校に行く'])).resolves.toEqual([
      RUBY_A,
      RUBY_B,
    ]);
    expect(completeChatMock).toHaveBeenCalledTimes(3);
  });
});
