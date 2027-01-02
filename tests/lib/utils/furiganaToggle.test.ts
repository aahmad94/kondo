/**
 * @jest-environment node
 */

import {
  furiganaToggleLabel,
  hasRenderableFurigana,
  isFuriganaDisplayed,
} from '../../../lib/utils/furiganaHtml';

const RUBY = '<ruby>本<rp>(</rp><rt>ほん</rt><rp>)</rp></ruby>';
const CLARIFICATION = JSON.stringify([RUBY, RUBY]);

describe('furigana toggle display state', () => {
  it('does not treat a new Japanese card with furigana default-on as displayed', () => {
    expect(isFuriganaDisplayed(true, null)).toBe(false);
    expect(furiganaToggleLabel(isFuriganaDisplayed(true, null))).toBe('Show furigana');
  });

  it('shows Hide furigana only when enabled ruby is actually renderable', () => {
    expect(hasRenderableFurigana(RUBY)).toBe(true);
    expect(isFuriganaDisplayed(true, RUBY)).toBe(true);
    expect(furiganaToggleLabel(true)).toBe('Hide furigana');
  });

  it('keeps cached furigana hidden when the card preference is off', () => {
    expect(isFuriganaDisplayed(false, RUBY)).toBe(false);
    expect(furiganaToggleLabel(false)).toBe('Show furigana');
  });

  it('auto-shows cached clarification arrays when furigana is enabled', () => {
    expect(isFuriganaDisplayed(true, CLARIFICATION, 'clarification')).toBe(true);
    expect(isFuriganaDisplayed(true, null, 'clarification')).toBe(false);
  });

  it('rejects unusable cached study-card text', () => {
    const studyCard = '1/ 本\n2/ ほん\n3/ hon\n4/ book';
    expect(hasRenderableFurigana(studyCard)).toBe(false);
    expect(isFuriganaDisplayed(true, studyCard)).toBe(false);
  });
});
