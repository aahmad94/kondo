/**
 * @jest-environment node
 */
import path from 'path';

const mockReadFileSync = jest.fn();

jest.mock('fs', () => ({
  __esModule: true,
  default: {
    readFileSync: (...args: unknown[]) => mockReadFileSync(...args),
  },
  readFileSync: (...args: unknown[]) => mockReadFileSync(...args),
}));

describe('getPrompt', () => {
  beforeEach(() => {
    jest.resetModules();
    mockReadFileSync.mockReset();
  });

  it('reads a prompt file once across repeated calls', async () => {
    mockReadFileSync.mockReturnValue('cached prompt');
    const { getPrompt } = await import('../../../lib/gpt/promptLoader');

    expect(getPrompt('ja_gpt_prompt.txt')).toBe('cached prompt');
    expect(getPrompt('ja_gpt_prompt.txt')).toBe('cached prompt');

    expect(mockReadFileSync).toHaveBeenCalledTimes(1);
    expect(mockReadFileSync).toHaveBeenCalledWith(
      path.join(process.cwd(), 'prompts', 'ja_gpt_prompt.txt'),
      'utf8',
    );
  });

  it('throws when the prompt file is missing', async () => {
    const missing = Object.assign(new Error('ENOENT: no such file or directory'), {
      code: 'ENOENT',
    });
    mockReadFileSync.mockImplementation(() => {
      throw missing;
    });
    const { getPrompt } = await import('../../../lib/gpt/promptLoader');

    expect(() => getPrompt('missing_prompt.txt')).toThrow(missing);
    expect(mockReadFileSync).toHaveBeenCalledTimes(1);
  });
});
