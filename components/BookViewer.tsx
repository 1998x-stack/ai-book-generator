'use client';

import { useEffect, useState, useCallback } from 'react';
import { useBookStore } from '@/lib/store';
import { BookOpen, List, ChevronLeft, ChevronRight, MessageSquare } from 'lucide-react';

export default function BookViewer() {
  const { pages, currentPageIndex, chapters, tocOpen, nextPage, prevPage, toggleTOC, goToChapter } = useBookStore();
  const [floatingSelection, setFloatingSelection] = useState<{ text: string; x: number; y: number } | null>(null);
  const hasContent = pages.length > 0;

  const handleSelectionChange = useCallback(() => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.toString().trim()) {
      setFloatingSelection(null);
      return;
    }

    const pageEl = document.querySelector('.book-page-content');
    if (!pageEl || !pageEl.contains(sel.anchorNode)) {
      setFloatingSelection(null);
      return;
    }

    const rect = sel.getRangeAt(0).getBoundingClientRect();
    setFloatingSelection({
      text: sel.toString().trim(),
      x: rect.left + rect.width / 2,
      y: rect.top - 40,
    });
  }, []);

  useEffect(() => {
    document.addEventListener('selectionchange', handleSelectionChange);
    return () => document.removeEventListener('selectionchange', handleSelectionChange);
  }, [handleSelectionChange]);

  const sendToChat = useCallback(() => {
    if (floatingSelection) {
      window.dispatchEvent(new CustomEvent('book-selection', {
        detail: { text: floatingSelection.text }
      }));
      setFloatingSelection(null);
      window.getSelection()?.removeAllRanges();
    }
  }, [floatingSelection]);

  return (
    <div className="relative flex flex-col h-full bg-panel-bg-deep">
      <div className="flex items-center justify-between px-3 py-2 border-b border-panel-border bg-panel-bg/80 shrink-0">
        <div className="flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-panel-muted" />
          <span className="text-xs text-panel-muted font-medium">
            {hasContent
              ? `Page ${currentPageIndex + 1} of ${pages.length}`
              : 'Book Viewer'}
          </span>
        </div>
        <button
          onClick={toggleTOC}
          className="p-1.5 text-panel-muted hover:text-panel-text hover:bg-white/5 rounded transition-colors"
        >
          <List className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex-1 flex items-center justify-center relative">
        {!hasContent ? (
          <div className="flex flex-col items-center gap-3">
            <BookOpen className="w-12 h-12 text-panel-muted/30" />
            <p className="text-sm text-panel-muted">Your book will appear here</p>
            <p className="text-xs text-panel-muted/60">Start a conversation to begin writing</p>
          </div>
        ) : (
          <>
            <div className="w-[700px] h-[900px] bg-white/5 border border-panel-border rounded shadow-2xl flex flex-col items-center justify-center book-page-content">
              <p className="text-panel-muted text-sm">
                {pages[currentPageIndex]?.chapterId || 'Page content'}
              </p>
              <p className="text-panel-muted/40 text-xs mt-2">Page {currentPageIndex + 1}</p>
            </div>

            <button
              onClick={prevPage}
              disabled={currentPageIndex === 0}
              className="absolute left-4 top-1/2 -translate-y-1/2 p-3 rounded-full bg-panel-surface/80 border border-panel-border text-panel-muted hover:text-panel-text hover:bg-panel-surface disabled:opacity-20 transition-all"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>

            <button
              onClick={nextPage}
              disabled={currentPageIndex >= pages.length - 1}
              className="absolute right-4 top-1/2 -translate-y-1/2 p-3 rounded-full bg-panel-surface/80 border border-panel-border text-panel-muted hover:text-panel-text hover:bg-panel-surface disabled:opacity-20 transition-all"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </>
        )}
      </div>

      {floatingSelection && (
        <button
          onClick={sendToChat}
          className="fixed z-30 flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-panel-accent text-white text-xs shadow-lg hover:bg-panel-accent-hover transition-colors animate-in fade-in"
          style={{ left: floatingSelection.x, top: floatingSelection.y, transform: 'translate(-50%, -100%)' }}
        >
          <MessageSquare className="w-3 h-3" />
          Send to Chat
        </button>
      )}

      {tocOpen && chapters.length > 0 && (
        <div className="absolute top-10 right-2 w-64 max-h-80 overflow-y-auto rounded-lg border border-panel-border bg-panel-bg shadow-2xl z-20">
          <div className="px-3 py-2 border-b border-panel-border/50 text-xs font-semibold text-panel-text">
            Table of Contents
          </div>
          {chapters.map((ch) => (
            <button
              key={ch.id}
              onClick={() => goToChapter(ch.id)}
              className="w-full text-left px-3 py-2 text-xs text-panel-muted hover:text-panel-text hover:bg-white/5 transition-colors"
            >
              {ch.order}. {ch.title}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
