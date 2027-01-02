'use client';

import React, { useState, useEffect } from 'react';
import { addFurigana, containsKanji, extractJapaneseFromLine, calculatePlaceholderDimensions, normalizeFuriganaHtml } from '@/lib/utils';
import FuriganaText from './FuriganaText';

interface StandardResponseProps {
  items: string[];
  selectedLanguage?: string;
  responseId?: string | null;
  cachedFurigana?: string | null;
  onFuriganaGenerated?: (furigana: string) => void;
  isFuriganaEnabled?: boolean;
  isPhoneticEnabled?: boolean;
  isKanaEnabled?: boolean;
  responseType?: 'clarification' | 'response' | 'instruction';
  hideContent?: boolean;
  containerWidth?: number;
  isFlashcard?: boolean;
  allowFuriganaGeneration?: boolean;
}

// Component for placeholder lines when content is hidden
const PlaceholderLine = ({ 
  text, 
  fontSize = 'base', 
  className = "", 
  style = {},
  divWidthRem,
  script = 'latin',
  isFlashcard = false
}: { 
  text: string;
  fontSize?: 'sm' | 'base' | 'lg' | 'xl';
  className?: string;
  style?: React.CSSProperties;
  divWidthRem?: number;
  script?: 'latin' | 'hiragana' | 'katakana' | 'kanji' | 'chinese' | 'furigana';
  isFlashcard?: boolean;
}) => {
  const dimensions = calculatePlaceholderDimensions(text, fontSize, divWidthRem, script);
  return (
    <div 
      className={`rounded ${className} ${isFlashcard ? 'mx-auto' : ''}`} 
      style={{ 
        backgroundColor: 'rgb(30 58 138 / 0.2)', 
        width: dimensions.width,
        height: dimensions.height,
        ...style 
      }} 
    />
  );
};

export default function StandardResponse({ items, selectedLanguage = 'ja', responseId, cachedFurigana, onFuriganaGenerated, isFuriganaEnabled = false, isPhoneticEnabled = true, isKanaEnabled = true, responseType = 'response', hideContent = false, containerWidth = 20, isFlashcard = false, allowFuriganaGeneration = false }: StandardResponseProps) {
  // Auto-enable furigana for clarifications in Japanese
  const shouldShowFurigana = isFuriganaEnabled || (responseType === 'clarification' && selectedLanguage === 'ja');
  // Auto-hide kana (hiragana/katakana line 2) for Japanese clarifications (furigana already shows reading)
  const shouldShowKana = isKanaEnabled && !(responseType === 'clarification' && selectedLanguage === 'ja');
  const [furiganaText, setFuriganaText] = useState<string>(() => normalizeFuriganaHtml(cachedFurigana) ?? '');
  const [isLoading, setIsLoading] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  // Extract the content from each numbered item (removing the "1/", "2/", etc.)
  const processedItems = items.map(item => {
    const match = item.match(/^\s*\d+\/\s*(.*)$/);
    return match ? match[1].trim() : item.trim();
  });

  // Check if this is a Japanese 4-line standard response that needs furigana
  const isJapaneseFourLine = selectedLanguage === 'ja' && processedItems.length === 4;
  const shouldUseFurigana = isJapaneseFourLine && containsKanji(processedItems[0]) && shouldShowFurigana;

  // Helper function to get phonetic line index based on language
  const getPhoneticLineIndex = (language: string, itemsLength: number) => {
    if (itemsLength < 3) return -1; // No phonetic line for 2-item responses
    
    switch (language) {
      case 'ja': return itemsLength === 4 ? 2 : -1; // 3rd line (index 2) for 4-line Japanese
      case 'zh': return itemsLength >= 3 ? 1 : -1; // 2nd line (index 1) for Chinese
      case 'ko': return itemsLength >= 3 ? 1 : -1; // 2nd line (index 1) for Korean
      case 'ar': return itemsLength === 3 ? 1 : -1; // 2nd line (index 1) for 3-line Arabic
      case 'ur': return itemsLength === 3 ? 1 : -1; // 2nd line (index 1) for 3-line Urdu
      case 'th': return itemsLength >= 3 ? 1 : -1; // 2nd line (index 1) for Thai RTGS
      default: return -1;
    }
  };

  const phoneticLineIndex = getPhoneticLineIndex(selectedLanguage, processedItems.length);

  // Notify parent when furigana changes
  useEffect(() => {
    if (furiganaText && onFuriganaGenerated) {
      onFuriganaGenerated(furiganaText);
    }
  }, [furiganaText, onFuriganaGenerated]);

  // Sync furigana text with cached furigana prop changes and reset when content changes
  useEffect(() => {
    const safeCached = normalizeFuriganaHtml(cachedFurigana);
    if (safeCached) {
      setFuriganaText(safeCached);
    } else {
      setFuriganaText('');
      setRetryCount(0); // Reset retry count when content changes
    }
  }, [cachedFurigana, processedItems[0], processedItems[1]]);

  useEffect(() => {
    const generateFurigana = async () => {
      if (!shouldUseFurigana) return;
      // Clarification cards batch furigana in the parent after toggle/expand.
      if (responseType === 'clarification') return;
      // Do not generate on mount. Cached ruby still renders from the sync effect.
      if (!allowFuriganaGeneration) return;
      
      // Cached study-card text is not ruby, so it must be generated again.
      const safeCached = normalizeFuriganaHtml(cachedFurigana);
      if (safeCached || furiganaText) {
        return;
      }

      // Add a small random delay to stagger requests
      const delay = Math.random() * 100; // 0-100ms random delay
      await new Promise(resolve => setTimeout(resolve, delay));

      setIsLoading(true);
      try {
        const japaneseText = processedItems[0];
        const hiraganaText = processedItems[1];
        
        const furiganaResult = await addFurigana(japaneseText, hiraganaText, responseId || undefined);
        const safeFurigana = normalizeFuriganaHtml(furiganaResult);
        if (!safeFurigana) {
          throw new Error('Furigana result was not ruby markup');
        }
        setFuriganaText(safeFurigana);
        setRetryCount(0); // Reset retry count on success
      } catch (error) {
        console.error('Error generating furigana:', error);
        // Retry once after the first failure, then show the original text.
        if (retryCount < 1) {
          console.log(`Retrying furigana generation (attempt ${retryCount + 1})`);
          setTimeout(() => {
            setRetryCount(prev => prev + 1);
          }, 1000 * (retryCount + 1));
        } else {
          setFuriganaText(''); 
        }
      } finally {
        setIsLoading(false);
      }
    };

    generateFurigana();
  }, [shouldUseFurigana, processedItems[0], processedItems[1], retryCount, responseId, cachedFurigana, furiganaText, allowFuriganaGeneration, responseType]);

  // If this is a Japanese 4-line response, render the enhanced version
  if (isJapaneseFourLine) {
    return (
      <div className={`${isFlashcard ? 'min-h-[160px]' : ''} flex flex-col justify-center ${isFlashcard ? 'items-center' : ''}`} style={{ color: 'hsl(var(--phrase-text))' }}>
        <div className={`space-y-2 ${isFlashcard ? 'text-center' : ''}`}>
          {/* First line - Japanese text with or without furigana */}
          {hideContent ? (
            <PlaceholderLine 
              text={processedItems[0]} 
              fontSize="xl" 
              divWidthRem={containerWidth} 
              script={shouldUseFurigana && (furiganaText || cachedFurigana) ? "furigana" : "kanji"} 
              isFlashcard={isFlashcard}
            />
          ) : (
            <div className="text-xl font-medium">
              {shouldUseFurigana && furiganaText && !isLoading ? (
                <FuriganaText furiganaHtml={furiganaText} fontSize="1.25rem" />
              ) : (
                <span className={shouldUseFurigana && isLoading ? 'furigana-loading' : ''}>
                  {processedItems[0]}
                </span>
              )}
            </div>
          )}

          {/* Second line - Hiragana/katakana reading (show/hide based on kana toggle) */}
          {shouldShowKana && (
            hideContent ? (
              <PlaceholderLine text={processedItems[1]} fontSize="sm" divWidthRem={containerWidth} script="hiragana" isFlashcard={isFlashcard} />
            ) : (
              <div className="text-sm opacity-85">
                {processedItems[1]}
              </div>
            )
          )}

          {/* Third line - Romaji pronunciation */}
          {isPhoneticEnabled && (
            hideContent ? (
              <PlaceholderLine text={processedItems[2]} fontSize="sm" divWidthRem={containerWidth} isFlashcard={isFlashcard} />
            ) : (
              <div className="text-sm opacity-70 italic" style={{ color: 'hsl(var(--phrase-text))' }}>
                {processedItems[2]}
              </div>
            )
          )}

          {/* Fourth line - English translation (always show - this is the native language) */}
          <span className={`${isFlashcard ? 'block' : 'inline-block'} text-sm p-2 rounded`} style={{ color: 'hsl(var(--translation-text))', backgroundColor: 'hsl(var(--translation-bg))' }}>
            {processedItems[3]}
          </span>
        </div>
      </div>
    );
  }

  // Original rendering logic for non-Japanese or non-4-line cases
  return (
    <div className={`${isFlashcard ? 'min-h-[160px]' : ''} flex flex-col justify-center ${isFlashcard ? 'items-center' : ''}`} style={{ color: 'hsl(var(--phrase-text))' }}>
      <div className={`space-y-2 ${isFlashcard ? 'text-center' : ''}`}>
        {/* First line - larger text for Japanese 4-line responses, regular for others */}
        {hideContent ? (
          <PlaceholderLine 
            text={processedItems[0]} 
            fontSize="xl" 
            divWidthRem={containerWidth} 
            script={selectedLanguage === 'zh' ? 'chinese' : 'latin'} 
            isFlashcard={isFlashcard}
          />
        ) : (
          <div 
            className={`font-medium ${isJapaneseFourLine ? 'text-xl' : (selectedLanguage === 'ar' || selectedLanguage === 'ur') ? '' : 'text-lg'}`}
            style={selectedLanguage === 'ar' || selectedLanguage === 'ur' ? { 
              fontSize: '1.575rem', 
              lineHeight: '2.2rem'
            } : selectedLanguage === 'th' ? {
              fontSize: '1.25rem',
              lineHeight: '2rem'
            } : selectedLanguage === 'ko' ? { 
              fontSize: '1.125rem', 
              lineHeight: '1.75rem'
            } : undefined}
          >
            {processedItems[0]}
          </div>
        )}

        {/* Second line - subtle or blue depending on number of items */}
        {processedItems.length === 2 ? (
          // For 2-item responses, second line is always the native language (always show)
          <span className={`${isFlashcard ? 'block' : 'inline-block'} text-sm p-2 rounded`} style={{ color: 'hsl(var(--translation-text))', backgroundColor: 'hsl(var(--translation-bg))' }}>
            {processedItems[1]}
          </span>
        ) : processedItems.length === 3 ? (
          // For 3-item responses, check if line 1 is phonetic and hide logic
          phoneticLineIndex === 1 && !isPhoneticEnabled ? null : (
            hideContent ? (
              <PlaceholderLine text={processedItems[1]} fontSize="sm" divWidthRem={containerWidth} isFlashcard={isFlashcard} />
            ) : (
              <div className="text-sm opacity-80">
                {processedItems[1]}
              </div>
            )
          )
        ) : processedItems.length === 4 ? (
          // For 4-item responses, check if line 1 is phonetic and hide logic
          phoneticLineIndex === 1 && !isPhoneticEnabled ? null : (
            hideContent ? (
              <PlaceholderLine text={processedItems[1]} fontSize="sm" divWidthRem={containerWidth} isFlashcard={isFlashcard} />
            ) : (
              <div className="text-sm opacity-80">
                {processedItems[1]}
              </div>
            )
          )
        ) : null}

        {/* Third line - italic (for 4 items), or blue (for 3 items) */}
        {processedItems.length === 3 ? (
          // For 3-item responses, third line is the native language (always show)
          <span className={`${isFlashcard ? 'block' : 'inline-block'} text-sm p-2 rounded`} style={{ color: 'hsl(var(--translation-text))', backgroundColor: 'hsl(var(--translation-bg))' }}>
            {processedItems[2]}
          </span>
        ) : processedItems.length === 4 ? (
          // For 4-item responses, check if line 2 is phonetic and hide logic
          phoneticLineIndex === 2 && !isPhoneticEnabled ? null : (
            hideContent ? (
              <PlaceholderLine text={processedItems[2]} fontSize="sm" divWidthRem={containerWidth} isFlashcard={isFlashcard} />
            ) : (
              <div className="text-sm opacity-60 italic">
                {processedItems[2]}
              </div>
            )
          )
        ) : null}

        {/* Fourth line - blue (for 4 items) - always show as this is native language */}
        {processedItems.length === 4 && (
          <span className={`${isFlashcard ? 'block' : 'inline-block'} text-sm p-2 rounded`} style={{ color: 'hsl(var(--translation-text))', backgroundColor: 'hsl(var(--translation-bg))' }}>
            {processedItems[3]}
          </span>
        )}
      </div>
    </div>
  );
} 