import fs from 'fs';
import path from 'path';

const promptCache = new Map<string, string>();

/**
 * Load a prompt from `prompts/` once per process.
 * Missing files throw the same `fs.readFileSync` error as before.
 */
export function getPrompt(name: string): string {
  const cached = promptCache.get(name);
  if (cached !== undefined) {
    return cached;
  }

  const promptPath = path.join(process.cwd(), 'prompts', name);
  const content = fs.readFileSync(promptPath, 'utf8');
  promptCache.set(name, content);
  return content;
}
