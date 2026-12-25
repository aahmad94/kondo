'use client';

import React, { useRef, useState } from 'react';
import { WrenchIcon, PlusIcon, RectangleStackIcon, Bars3CenterLeftIcon, ChartBarIcon, EnvelopeIcon, ArrowDownTrayIcon, AcademicCapIcon, BuildingLibraryIcon, TableCellsIcon } from '@heroicons/react/24/solid';
import { useIsMobile } from '../hooks/useIsMobile';
import ContentModal from './ui/ContentModal';
import ConfirmationModal from './ui/ConfirmationModal';
import { DojoTipsList, StatsContent, AdditionalCommands, CommunityInstructions, CreateInstructions } from './ui/ContentModalItems';
import EmailSubscriptionModal from './EmailSubscriptionModal';

interface ChatBoxMenuBarProps {
  onNewReport: () => void;
  onFlashcardMode: () => void;
  flashcardCount: number;
  selectedLanguage: string;
  summaryTimestamp: Date | null;
  selectedDeck: { id: string | null, title: string | null };
  isFlashcardModalOpen?: boolean;
  onCreateNewContent: () => void;
  communityFilters?: { deckTitle?: string };
  onImportEntireBookmark?: () => void;
  onDeckSelect?: (id: string | null, title: string | null) => void;
  onDojoNavigation?: () => void;
  isDecksCollapsed: boolean;
}

export default function ChatBoxMenuBar({ 
  onCreateNewContent,
  onNewReport, 
  onFlashcardMode, 
  flashcardCount,
  selectedLanguage,
  summaryTimestamp,
  selectedDeck,
  isFlashcardModalOpen = false,
  communityFilters,
  onImportEntireBookmark,
  onDeckSelect,
  onDojoNavigation,
  isDecksCollapsed
}: ChatBoxMenuBarProps) {
  const { isMobile } = useIsMobile();
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  
  // Content modal state - managed within ChatBoxMenuBar
  const [contentModalType, setContentModalType] = useState<'tips' | 'stats' | 'commands' | 'community' | 'create' | null>(null);
  
  // New report confirmation modal state
  const [showNewReportConfirmation, setShowNewReportConfirmation] = useState(false);
  
  // Email subscription modal state
  const [showEmailModal, setShowEmailModal] = useState(false);

  // CSV export state
  const [isExporting, setIsExporting] = useState(false);

  // Handle content modal types
  const handleContentModal = (type: 'tips' | 'stats' | 'commands' | 'community' | 'create', event?: React.MouseEvent<HTMLButtonElement>) => {
    if (type === 'commands' && event) {
      // Remove glow effect after first click
      const button = event.currentTarget;
      button.classList.remove('button-glow');
      button.classList.add('bg-card');
    }
    setContentModalType(type);
  };

  const closeContentModal = () => {
    setContentModalType(null);
  };
  
  // Handle new report confirmation
  const handleNewReportClick = () => {
    setShowNewReportConfirmation(true);
  };
  
  const handleNewReportConfirm = () => {
    setShowNewReportConfirmation(false);
    onNewReport();
  };
  
  const handleNewReportCancel = () => {
    setShowNewReportConfirmation(false);
  };
  
  // Handle email modal
  const handleEmailModalOpen = () => {
    setShowEmailModal(true);
  };
  
  const handleEmailModalClose = () => {
    setShowEmailModal(false);
  };

  // Handle Dojo button click
  const handleDojoClick = () => {
    if (onDojoNavigation) {
      // Use the specific dojo navigation handler that fetches the proper deck ID
      onDojoNavigation();
    } else if (onDeckSelect) {
      // Fallback to the old method if onDojoNavigation is not provided
      onDeckSelect(null, 'daily summary');
    }
  };

  // Handle CSV export of the selected deck
  const handleExportCsv = async () => {
    if (!selectedDeck.id || isExporting) return;

    setIsExporting(true);
    try {
      const res = await fetch(`/api/exportDeck?deckId=${encodeURIComponent(selectedDeck.id)}`);
      if (!res.ok) {
        throw new Error(`Export failed with status ${res.status}`);
      }

      // Pull the server-generated filename out of the Content-Disposition
      // header so the download matches the deck and date.
      const disposition = res.headers.get('Content-Disposition') || '';
      const filenameMatch = disposition.match(/filename="?([^"]+)"?/);
      const filename = filenameMatch ? filenameMatch[1] : `kondo-${selectedDeck.title || 'deck'}.csv`;

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error('Error exporting deck to CSV:', error);
    } finally {
      setIsExporting(false);
    }
  };

  // Handle Community button click
  const handleCommunityClick = () => {
    if (onDeckSelect) {
      onDeckSelect(null, 'community');
    }
  };


  // Determine which buttons to show based on selected deck
  const isDojo = selectedDeck.title === 'daily summary';
  const isCommunity = selectedDeck.title === 'community';
  const isRoot = selectedDeck.id === null && selectedDeck.title === null;
  const isOtherBookmark = !isRoot && !isDojo && !isCommunity; // Regular decks and other reserved decks
  
  // Check if we have a specific deck selected in community mode
  const isCommunityWithSelectedBookmark = isCommunity && communityFilters?.deckTitle;
  
  const showFlashcards = isDojo || isOtherBookmark; // Exclude community from flashcards
  const showDojoTips = isDojo;
  const showCommunityInstructions = isCommunity;
  const showCreateInstructions = isRoot; // Show instructions when in create view (root)
  const showNewReport = isDojo;
  const showEmailSubscription = isDojo; // Only show email button in Dojo
  const showStats = true; // Show stats in all modes
  const showImportEntireBookmark = isCommunityWithSelectedBookmark && onImportEntireBookmark;
  // CSV export is available anywhere responses are listed — regular decks,
  // dojo, and "all responses" (whose synthetic "all" id the API expands into
  // an every-deck export). Community is excluded: those aren't the user's.
  const showExportCsv = (isOtherBookmark || isDojo) && !!selectedDeck.id;

  return (
    <>
      <div className="bg-background border-b border-border py-2 mb-2">
        <div className="flex items-center">
          {/* Scrollable buttons container */}
          <div 
            ref={scrollContainerRef}
            className={`flex items-center gap-2 sm:gap-3 ${
              isMobile ? 'overflow-x-auto scrollbar-hide' : ''
            } flex-1 min-w-0`}
            style={{
              // Hide scrollbar but enable scrolling on mobile
              scrollbarWidth: 'none',
              msOverflowStyle: 'none',
              WebkitOverflowScrolling: 'touch'
            }}
          >
            <div className="flex items-center px-4 mx-4 gap-2 sm:gap-3 flex-shrink-0">
              {/* Import Entire Bookmark Button - 1st (Community with selected deck only) */}
              {showImportEntireBookmark && (
                <button
                  onClick={onImportEntireBookmark}
                  className="flex items-center gap-1 sm:gap-2 px-2 sm:px-3 py-1.5 text-sm bg-card hover:bg-primary text-purple-600 dark:text-purple-400 hover:text-primary-foreground rounded-sm transition-colors duration-200 whitespace-nowrap"
                >
                  <ArrowDownTrayIcon className="h-4 w-4 flex-shrink-0 text-purple-600 dark:text-purple-400" />
                  <span>import entire deck</span>
                </button>
              )}

              {/* Study Button - 1st - Show when flashcards available */}
              {showFlashcards && (
                <button
                  onClick={onFlashcardMode}
                  disabled={flashcardCount === 0}
                  className="flex items-center gap-1 sm:gap-2 px-2 sm:px-3 py-1.5 text-sm bg-card hover:bg-primary disabled:bg-muted disabled:text-muted-foreground disabled:cursor-not-allowed text-card-foreground hover:text-primary-foreground rounded-sm transition-colors duration-200 font-mono whitespace-nowrap"
                >
                  <RectangleStackIcon className="h-4 w-4 flex-shrink-0" />
                  <span>
                    study
                    {flashcardCount > 0 && (
                      <span className="ml-1">({flashcardCount})</span>
                    )}
                  </span>
                </button>
              )}

              {/* Create Button - 2nd - Show when sidebar collapsed and NOT in create mode (root) */}
              {isDecksCollapsed && !isRoot && (
                <button
                  onClick={onCreateNewContent}
                  className="flex items-center gap-1 sm:gap-2 px-2 sm:px-3 py-1.5 text-sm bg-card hover:bg-primary text-blue-400 hover:text-primary-foreground rounded-sm transition-colors duration-200 whitespace-nowrap"
                >
                  <WrenchIcon className="h-4 w-4 flex-shrink-0 text-blue-400" />
                  <span>create w/ AI</span>
                </button>
              )}

              {/* Community Button - 3rd - Show when sidebar collapsed and NOT already in community */}
              {isDecksCollapsed && !isCommunity && onDeckSelect && (
                <button
                  onClick={handleCommunityClick}
                  className="flex items-center gap-1 sm:gap-2 px-2 sm:px-3 py-1.5 text-sm bg-card hover:bg-primary text-purple-400 hover:text-primary-foreground rounded-sm transition-colors duration-200 whitespace-nowrap"
                >
                  <BuildingLibraryIcon className="h-4 w-4 flex-shrink-0 text-purple-400" />
                  <span>community</span>
                </button>
              )}

              {/* Dojo Button - 4th - Show when sidebar collapsed and NOT already in dojo */}
              {isDecksCollapsed && !isDojo && onDeckSelect && (
                <button
                  onClick={handleDojoClick}
                  className="flex items-center gap-1 sm:gap-2 px-2 sm:px-3 py-1.5 text-sm bg-card hover:bg-primary text-phrase-text hover:text-primary-foreground rounded-sm transition-colors duration-200 whitespace-nowrap"
                >
                  <AcademicCapIcon className="h-4 w-4 flex-shrink-0 text-phrase-text" />
                  <span>dojo</span>
                </button>
              )}

              {/* Generate New Report Button - Fourth (dojo only) */}
                            {showNewReport && (
                <button
                  onClick={handleNewReportClick}
                  className="flex items-center gap-1 sm:gap-2 px-2 sm:px-3 py-1.5 text-sm bg-card hover:bg-primary text-card-foreground hover:text-primary-foreground rounded-sm transition-colors duration-200 whitespace-nowrap"
                >
                  <PlusIcon className="h-4 w-4 flex-shrink-0" />
                  <span>refresh report</span>
                </button>
              )}

              {/* Email Subscription Button - Fifth (dojo only) */}
              {showEmailSubscription && (
                <button
                  onClick={handleEmailModalOpen}
                  className="flex items-center gap-1 sm:gap-2 px-2 sm:px-3 py-1.5 text-sm bg-card hover:bg-primary text-card-foreground hover:text-primary-foreground rounded-sm transition-colors duration-200 whitespace-nowrap"
                >
                  <EnvelopeIcon className="h-4 w-4 flex-shrink-0" />
                  <span>email updates</span>
                </button>
              )}

              {/* Dojo Tips Button */}
              {showDojoTips && (
                <button
                  onClick={() => handleContentModal('tips')}
                  className="flex items-center gap-1 sm:gap-2 px-2 sm:px-3 py-1.5 text-sm bg-card hover:bg-primary text-card-foreground hover:text-primary-foreground rounded-sm transition-colors duration-200 whitespace-nowrap"
                >
                  <Bars3CenterLeftIcon className="h-4 w-4 flex-shrink-0" />
                  <span>dojo tips</span>
                </button>
              )}

              {/* Community Instructions Button */}
              {showCommunityInstructions && (
                <button
                  onClick={() => handleContentModal('community')}
                  className="flex items-center gap-1 sm:gap-2 px-2 sm:px-3 py-1.5 text-sm bg-card hover:bg-primary text-card-foreground hover:text-primary-foreground rounded-sm transition-colors duration-200 whitespace-nowrap"
                >
                  <Bars3CenterLeftIcon className="h-4 w-4 flex-shrink-0" />
                  <span>instructions</span>
                </button>
              )}

              {/* Stats Button */}
              {showStats && (
                <button
                  onClick={() => handleContentModal('stats')}
                  className="flex items-center gap-1 sm:gap-2 px-2 sm:px-3 py-1.5 text-sm bg-card hover:bg-primary text-card-foreground hover:text-primary-foreground rounded-sm transition-colors duration-200 whitespace-nowrap"
                >
                  <ChartBarIcon className="h-4 w-4 flex-shrink-0" />
                  <span>stats</span>
                </button>
              )}

              {/* Create Instructions Button (root only) */}
              {showCreateInstructions && (
                <button
                  onClick={() => handleContentModal('create')}
                  className="flex items-center gap-1 sm:gap-2 px-2 sm:px-3 py-1.5 text-sm bg-card hover:bg-primary text-card-foreground hover:text-primary-foreground rounded-sm transition-colors duration-200 whitespace-nowrap"
                >
                  <Bars3CenterLeftIcon className="h-4 w-4 flex-shrink-0" />
                  <span>instructions</span>
                </button>
              )}

              {/* Export CSV Button - last (regular decks only) */}
              {showExportCsv && (
                <button
                  onClick={handleExportCsv}
                  disabled={isExporting}
                  className="flex items-center gap-1 sm:gap-2 px-2 sm:px-3 py-1.5 text-sm bg-card hover:bg-primary disabled:bg-muted disabled:text-muted-foreground disabled:cursor-not-allowed text-card-foreground hover:text-primary-foreground rounded-sm transition-colors duration-200 whitespace-nowrap"
                >
                  <TableCellsIcon className="h-4 w-4 flex-shrink-0" />
                  <span>{isExporting ? 'exporting...' : 'export CSV'}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Content Modals - managed within ChatBoxMenuBar */}
      {/* Tips Modal */}
      <ContentModal
        isOpen={contentModalType === 'tips'}
        onClose={closeContentModal}
        title="Dojo Tips"
        contentComponent={<DojoTipsList />}
      />

      {/* Community Instructions Modal */}
      <ContentModal
        isOpen={contentModalType === 'community'}
        onClose={closeContentModal}
        title="Community Feed Instructions"
        contentComponent={<CommunityInstructions />}
      />

      {/* Additional Commands Modal */}
      <ContentModal
        isOpen={contentModalType === 'commands'}
        onClose={closeContentModal}
        title="AI Commands"
        contentComponent={
          <AdditionalCommands 
            selectedLanguage={selectedLanguage}
          />
        }
      />

      {/* Create Instructions Modal */}
      <ContentModal
        isOpen={contentModalType === 'create'}
        onClose={closeContentModal}
        title="Create Instructions"
        contentComponent={<CreateInstructions />}
      />

      {/* Stats Modal */}
      <ContentModal
        isOpen={contentModalType === 'stats'}
        onClose={closeContentModal}
        title="Response Stats"
        contentComponent={
          <StatsContent 
            selectedLanguage={selectedLanguage}
          />
        }
      />
      
      {/* New Report Confirmation Modal */}
      <ConfirmationModal
        isOpen={showNewReportConfirmation}
        onClose={handleNewReportCancel}
        onConfirm={handleNewReportConfirm}
        title="Refresh Report"
        message="Reload today's dojo report? A new set of cards is generated overnight."
        confirmText="Yes"
        cancelText="Cancel"
        confirmButtonColor="blue"
      />

      {/* Email Subscription Modal */}
      <EmailSubscriptionModal
        isOpen={showEmailModal}
        onClose={handleEmailModalClose}
        selectedLanguage={selectedLanguage}
      />
    </>
  );
} 