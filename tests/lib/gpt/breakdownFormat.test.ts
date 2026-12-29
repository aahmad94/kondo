import { tableToMobileBreakdown } from '@/lib/gpt/breakdownFormat';

describe('tableToMobileBreakdown', () => {
  it('converts a Japanese table, including kana, romaji, and verb roots', () => {
    const table = [
      '| Kanji | Kana | Romaji | Function | Root |',
      '|-------|------|--------|----------|------|',
      '| 猫 | ねこ | neko | cat (noun) | - |',
      '| が | が | ga | subject marker (particle) | - |',
      '| 食べる | たべる | taberu | eat (verb, present tense) | 食べる (taberu) |',
    ].join('\n');

    expect(tableToMobileBreakdown(table, 'ja')).toBe(
      [
        '**猫** (ねこ, neko) - cat (noun)',
        '**が** (ga) - subject marker (particle)',
        '**食べる** (たべる, taberu) - eat (verb, present tense) - root: 食べる (taberu)',
      ].join('\n\n'),
    );
  });

  it('converts a Chinese table with pinyin and verb roots', () => {
    const table = [
      '| Chars | Pinyin | Function | Root |',
      '|-------|--------|----------|------|',
      '| 我 | wǒ | I (pronoun) | - |',
      '| 吃 | chī | eat (verb) | 吃 (chī) |',
      '| 了 | le | completion marker (particle) | - |',
    ].join('\n');

    expect(tableToMobileBreakdown(table, 'zh')).toBe(
      [
        '**我** (wǒ) - I (pronoun)',
        '**吃** (chī) - eat (verb) - root: 吃 (chī)',
        '**了** (le) - completion marker (particle)',
      ].join('\n\n'),
    );
  });

  it('converts a Korean table with romanization', () => {
    const table = [
      '| Hangul | Romanization | Function | Root |',
      '|--------|--------------|----------|------|',
      '| 집 | jip | house (noun) | - |',
      '| 을 | eul | object marker (particle) | - |',
      '| 먹어요 | meogeoyo | eat (verb, informal polite present) | 먹 (meok) |',
    ].join('\n');

    expect(tableToMobileBreakdown(table, 'ko')).toBe(
      [
        '**집** (jip) - house (noun)',
        '**을** (eul) - object marker (particle)',
        '**먹어요** (meogeoyo) - eat (verb, informal polite present) - root: 먹 (meok)',
      ].join('\n\n'),
    );
  });

  it('converts a Thai table with romanization and politeness particles', () => {
    const table = [
      '| Thai | Romanization | Function | Root |',
      '|------|--------------|----------|------|',
      '| ฉัน | chăn | I (pronoun) | - |',
      '| กิน | kin | eat (verb) | กิน (kin) |',
      '| ข้าว | khâao | rice (noun) | - |',
      '| ครับ | khráp | polite particle (male/neutral) | - |',
    ].join('\n');

    expect(tableToMobileBreakdown(table, 'th')).toBe(
      [
        '**ฉัน** (chăn) - I (pronoun)',
        '**กิน** (kin) - eat (verb) - root: กิน (kin)',
        '**ข้าว** (khâao) - rice (noun)',
        '**ครับ** (khráp) - polite particle (male/neutral)',
      ].join('\n\n'),
    );
  });

  it('converts a Vietnamese table without a reading column', () => {
    const table = [
      '| Vietnamese | Function | Root |',
      '|------------|----------|------|',
      '| tôi | I (pronoun) | - |',
      '| ăn | eat (verb) | ăn |',
      '| cơm | rice (noun) | - |',
    ].join('\n');

    expect(tableToMobileBreakdown(table, 'vi')).toBe(
      [
        '**tôi** - I (pronoun)',
        '**ăn** - eat (verb) - root: ăn',
        '**cơm** - rice (noun)',
      ].join('\n\n'),
    );
  });

  it('converts an Arabic table with transliteration', () => {
    const table = [
      '| Arabic | Transliteration | Function | Root |',
      '|--------|-----------------|----------|------|',
      '| البيت | al-bayt | the house (noun, masculine, definite) | - |',
      '| كبير | kabīr | big (adjective, masculine singular) | - |',
    ].join('\n');

    expect(tableToMobileBreakdown(table, 'ar')).toBe(
      [
        '**البيت** (al-bayt) - the house (noun, masculine, definite)',
        '**كبير** (kabīr) - big (adjective, masculine singular)',
      ].join('\n\n'),
    );
  });

  it('converts an Urdu table with transliteration', () => {
    const table = [
      '| Urdu | Transliteration | Function | Root |',
      '|------|-----------------|----------|------|',
      '| گھر | ghar | house (noun, masculine) | - |',
      '| میں | mein | in (preposition) | - |',
      '| کھایا | khaya | ate (verb, third person masculine singular past) | کھا (kha) |',
    ].join('\n');

    expect(tableToMobileBreakdown(table, 'ur')).toBe(
      [
        '**گھر** (ghar) - house (noun, masculine)',
        '**میں** (mein) - in (preposition)',
        '**کھایا** (khaya) - ate (verb, third person masculine singular past) - root: کھا (kha)',
      ].join('\n\n'),
    );
  });

  it('converts a Spanish table without a reading column', () => {
    const table = [
      '| Spanish | Function | Root |',
      '|---------|----------|------|',
      '| casa | house (noun, feminine singular) | - |',
      '| come | eats (verb, third person singular present) | comer |',
      '| de | of (preposition) | - |',
    ].join('\n');

    expect(tableToMobileBreakdown(table, 'es')).toBe(
      [
        '**casa** - house (noun, feminine singular)',
        '**come** - eats (verb, third person singular present) - root: comer',
        '**de** - of (preposition)',
      ].join('\n\n'),
    );
  });

  it('reads a fenced table and ignores surrounding prose', () => {
    const table = [
      'Here is the breakdown:',
      '```markdown',
      '| Spanish | Function | Root |',
      '| --- | --- | --- |',
      '| hola | hello (interjection) | - |',
      '```',
    ].join('\n');

    expect(tableToMobileBreakdown(table, 'es')).toBe('**hola** - hello (interjection)');
  });

  it('returns null when the text has no table rows', () => {
    expect(tableToMobileBreakdown('**猫** (ねこ, neko) - cat (noun)', 'ja')).toBeNull();
    expect(tableToMobileBreakdown('', 'ja')).toBeNull();
  });
});
