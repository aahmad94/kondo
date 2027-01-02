import { normalizeFuriganaHtml } from './furiganaHtml';

/**
 * User-message framing for a single clarification batch. The furigana
 * system prompt file is unchanged; this only lists the phrases to convert.
 */
export function buildFuriganaBatchUserMessage(phrases: string[]): string {
  const numbered = phrases.map((phrase, index) => `${index + 1}/ ${phrase}`).join('\n');
  return [
    'Convert each numbered Japanese phrase below to furigana.',
    `Return exactly ${phrases.length} lines, one per phrase, in the same order.`,
    'Use this format for every line:',
    '1/ <ruby markup for phrase 1>',
    '2/ <ruby markup for phrase 2>',
    'Do not add explanations, blank lines, or extra phrases.',
    '',
    numbered,
  ].join('\n');
}

/**
 * Parse a batched furigana reply back into one ruby fragment per phrase.
 * Returns null when the payload cannot be mapped cleanly so callers can fall back.
 */
export function parseFuriganaBatchResult(
  raw: string | null | undefined,
  expectedCount: number,
): string[] | null {
  if (!raw || expectedCount <= 0) return null;

  let text = raw.trim();
  if (!text) return null;

  const fenced = text.match(/```[a-zA-Z]*\s*([\s\S]*?)```/);
  if (fenced) text = fenced[1].trim();

  return (
    parseJsonArray(text, expectedCount) ||
    parseNumberedLines(text, expectedCount) ||
    parseRubyLines(text, expectedCount)
  );
}

function parseJsonArray(text: string, expectedCount: number): string[] | null {
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start === -1 || end <= start) return null;

  try {
    const parsed = JSON.parse(text.slice(start, end + 1));
    if (!Array.isArray(parsed)) return null;
    return normalizeBatchItems(
      parsed.map((item) => (typeof item === 'string' ? item : '')),
      expectedCount,
    );
  } catch {
    return null;
  }
}

function parseNumberedLines(text: string, expectedCount: number): string[] | null {
  const items: string[] = [];
  const linePattern = /^\s*(\d+)\s*[\/:.)-]\s*(.+)$/;

  for (const line of text.split(/\r?\n/)) {
    const match = line.match(linePattern);
    if (!match) continue;
    const index = Number(match[1]);
    if (index !== items.length + 1) return null;
    items.push(match[2].trim());
  }

  return normalizeBatchItems(items, expectedCount);
}

function parseRubyLines(text: string, expectedCount: number): string[] | null {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return normalizeBatchItems(lines, expectedCount);
}

function normalizeBatchItems(items: string[], expectedCount: number): string[] | null {
  if (items.length !== expectedCount) return null;

  const normalized: string[] = [];
  for (const item of items) {
    const ruby = normalizeFuriganaHtml(item);
    if (!ruby) return null;
    normalized.push(ruby);
  }
  return normalized;
}
