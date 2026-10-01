import { create } from 'zustand';

export interface ChapterMeta {
  id: string;
  order: number;
  title: string;
  filePath: string;
}

export interface SelectionContext {
  chapterId: string;
  startBlockIndex: number;
  endBlockIndex: number;
  sourceOffsetStart: number;
  sourceOffsetEnd: number;
  selectedText: string;
}

export interface PageData {
  pageNum: number;
  chapterId: string;
  htmlContent: string;
}

interface BookViewerState {
  bookId: string | null;
  chapters: ChapterMeta[];
  pages: PageData[];
  currentPageIndex: number;
  tocOpen: boolean;
  selectedText: string | null;
  selectionContext: SelectionContext | null;
  setBook: (bookId: string, chapters: ChapterMeta[]) => void;
  setPages: (pages: PageData[]) => void;
  goToPage: (index: number) => void;
  goToChapter: (chapterId: string) => void;
  nextPage: () => void;
  prevPage: () => void;
  toggleTOC: () => void;
  setSelection: (text: string, context: SelectionContext) => void;
  clearSelection: () => void;
}

export const useBookStore = create<BookViewerState>((set, get) => ({
  bookId: null,
  chapters: [],
  pages: [],
  currentPageIndex: 0,
  tocOpen: false,
  selectedText: null,
  selectionContext: null,

  setBook: (bookId, chapters) => set({ bookId, chapters }),
  setPages: (pages) => set({ pages }),
  goToPage: (index) => set({ currentPageIndex: Math.max(0, Math.min(index, get().pages.length - 1)) }),
  goToChapter: (chapterId) => {
    const { pages } = get();
    const idx = pages.findIndex(p => p.chapterId === chapterId);
    if (idx >= 0) set({ currentPageIndex: idx, tocOpen: false });
  },
  nextPage: () => {
    const { currentPageIndex, pages } = get();
    if (currentPageIndex < pages.length - 1) set({ currentPageIndex: currentPageIndex + 1 });
  },
  prevPage: () => {
    const { currentPageIndex } = get();
    if (currentPageIndex > 0) set({ currentPageIndex: currentPageIndex - 1 });
  },
  toggleTOC: () => set(s => ({ tocOpen: !s.tocOpen })),
  setSelection: (text, context) => set({ selectedText: text, selectionContext: context }),
  clearSelection: () => set({ selectedText: null, selectionContext: null }),
}));
