/**
 * Derive the mobile breakdown list from a desktop markdown table.
 *
 * Desktop prompts ask for a table. Mobile prompts ask for blank-line
 * separated entries such as `**Word** (reading) - translation (role)`.
 * Converting in code means one model call can fill both cached fields.
 *
 * Root / base-form values from the table are kept as a trailing
 * `- root: ...` so the mobile list still shows them. Placeholder roots
 * (`-`, empty) are omitted.
 */

export type BreakdownLanguage =
  | 'ja'
  | 'zh'
  | 'ko'
  | 'th'
  | 'vi'
  | 'ar'
  | 'ur'
  | 'es';

type ColumnRole =
  | 'word'
  | 'kana'
  | 'romaji'
  | 'pinyin'
  | 'romanization'
  | 'transliteration'
  | 'function'
  | 'root';

const HEADER_ROLES: Record<string, ColumnRole> = {
  kanji: 'word',
  kana: 'kana',
  romaji: 'romaji',
  chars: 'word',
  character: 'word',
  characters: 'word',
  pinyin: 'pinyin',
  hangul: 'word',
  romanization: 'romanization',
  thai: 'word',
  vietnamese: 'word',
  arabic: 'word',
  urdu: 'word',
  spanish: 'word',
  transliteration: 'transliteration',
  function: 'function',
  root: 'root',
};

const POSITIONAL_COLUMNS: Record<BreakdownLanguage, ColumnRole[]> = {
  ja: ['word', 'kana', 'romaji', 'function', 'root'],
  zh: ['word', 'pinyin', 'function', 'root'],
  ko: ['word', 'romanization', 'function', 'root'],
  th: ['word', 'romanization', 'function', 'root'],
  vi: ['word', 'function', 'root'],
  ar: ['word', 'transliteration', 'function', 'root'],
  ur: ['word', 'transliteration', 'function', 'root'],
  es: ['word', 'function', 'root'],
};

const PLACEHOLDER_ROOT = /^(?:[-—–−]|n\/?a|none|null)?$/i;

function isBreakdownLanguage(value: string): value is BreakdownLanguage {
  return value in POSITIONAL_COLUMNS;
}

function stripCodeFence(text: string): string {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:markdown|md)?\s*\n([\s\S]*?)\n```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}

function splitRow(line: string): string[] {
  let row = line.trim();
  if (row.startsWith('|')) row = row.slice(1);
  if (row.endsWith('|')) row = row.slice(0, -1);

  const cells: string[] = [];
  let current = '';
  for (let i = 0; i < row.length; i += 1) {
    const char = row[i];
    if (char === '\\' && row[i + 1] === '|') {
      current += '|';
      i += 1;
      continue;
    }
    if (char === '|') {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += char;
  }
  cells.push(current.trim());
  return cells;
}

function isSeparatorRow(cells: string[]): boolean {
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell.replace(/\s/g, '')));
}

function looksLikeTableLine(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.includes('|') && !trimmed.startsWith('```');
}

function normalizeHeader(cell: string): string {
  return cell.replace(/\*\*/g, '').trim().toLowerCase();
}

function headerRoles(cells: string[]): Array<ColumnRole | null> | null {
  const roles = cells.map((cell) => HEADER_ROLES[normalizeHeader(cell)] ?? null);
  if (!roles.includes('word') || !roles.includes('function')) return null;
  return roles;
}

function cellFor(cells: string[], roles: Array<ColumnRole | null>, role: ColumnRole): string {
  const index = roles.indexOf(role);
  if (index < 0) return '';
  return (cells[index] ?? '').replace(/\*\*/g, '').trim();
}

function readingFor(
  language: BreakdownLanguage | null,
  cells: string[],
  roles: Array<ColumnRole | null>,
  word: string,
): string {
  const kana = cellFor(cells, roles, 'kana');
  const romaji = cellFor(cells, roles, 'romaji');
  const pinyin = cellFor(cells, roles, 'pinyin');
  const romanization = cellFor(cells, roles, 'romanization');
  const transliteration = cellFor(cells, roles, 'transliteration');

  if (language === 'ja' || kana || romaji) {
    if (kana && romaji && kana !== word) return `${kana}, ${romaji}`;
    if (romaji) return romaji;
    if (kana && kana !== word) return kana;
    return '';
  }

  return pinyin || romanization || transliteration;
}

function formatEntry(
  language: BreakdownLanguage | null,
  cells: string[],
  roles: Array<ColumnRole | null>,
): string | null {
  const word = cellFor(cells, roles, 'word');
  const functionText = cellFor(cells, roles, 'function');
  if (!word || !functionText) return null;

  const reading = readingFor(language, cells, roles, word);
  const head = reading ? `**${word}** (${reading})` : `**${word}**`;
  let line = `${head} - ${functionText}`;

  const root = cellFor(cells, roles, 'root');
  if (root && !PLACEHOLDER_ROOT.test(root)) {
    line += ` - root: ${root}`;
  }
  return line;
}

/**
 * Convert a desktop breakdown table into the mobile list format.
 * Returns null when the text has no usable table rows, so callers can
 * fall back to the mobile LLM prompt.
 */
export function tableToMobileBreakdown(table: string, languageCode: string): string | null {
  if (!table || !table.trim()) return null;

  const language = isBreakdownLanguage(languageCode) ? languageCode : null;
  const lines = stripCodeFence(table)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => looksLikeTableLine(line));

  if (lines.length === 0) return null;

  const rows = lines.map(splitRow).filter((cells) => cells.some((cell) => cell.length > 0));
  if (rows.length === 0) return null;

  const separatorIndex = rows.findIndex(isSeparatorRow);
  let roles: Array<ColumnRole | null> | null = null;
  let dataRows: string[][] = [];

  if (separatorIndex > 0) {
    roles = headerRoles(rows[separatorIndex - 1]);
    dataRows = rows.slice(separatorIndex + 1).filter((cells) => !isSeparatorRow(cells));
  } else {
    const firstHeader = headerRoles(rows[0]);
    if (firstHeader) {
      roles = firstHeader;
      dataRows = rows.slice(1).filter((cells) => !isSeparatorRow(cells));
    } else {
      dataRows = rows.filter((cells) => !isSeparatorRow(cells));
    }
  }

  if (!roles) {
    if (!language) return null;
    roles = POSITIONAL_COLUMNS[language];
  }

  const entries = dataRows
    .map((cells) => formatEntry(language, cells, roles as Array<ColumnRole | null>))
    .filter((entry): entry is string => Boolean(entry));

  if (entries.length === 0) return null;
  return entries.join('\n\n');
}
