export interface Page {
  pageNum: number;
  chapterId: string;
  blocks: { type: string; content: string; raw: string; depth?: number }[];
  startOffset: number;
  endOffset: number;
}

const PAGE_WIDTH = 700;
const PAGE_HEIGHT = 900;
const CHAR_WIDTH_EST = 8;
const LINE_HEIGHT = 22;
const PADDING = 40;
const USABLE_WIDTH = PAGE_WIDTH - PADDING * 2;
const USABLE_HEIGHT = PAGE_HEIGHT - PADDING * 2;
const CHARS_PER_LINE = Math.floor(USABLE_WIDTH / CHAR_WIDTH_EST);
const LINES_PER_PAGE = Math.floor(USABLE_HEIGHT / LINE_HEIGHT);

export function paginateChapter(
  chapterId: string,
  blocks: { type: string; content: string; raw: string; depth?: number }[],
  startPage: number,
): Page[] {
  const pages: Page[] = [];
  let currentPageBlocks: Page['blocks'] = [];
  let currentLines = 0;
  let pageNum = startPage;

  function linesForBlock(block: typeof blocks[0]): number {
    const text = block.content;
    switch (block.type) {
      case 'heading': return 2 + Math.ceil(text.length / CHARS_PER_LINE);
      case 'code': return text.split('\n').length + 2;
      case 'list': return text.split('\n').length;
      default: return Math.max(1, Math.ceil(text.length / CHARS_PER_LINE));
    }
  }

  function flushPage() {
    if (currentPageBlocks.length === 0) return;
    pages.push({
      pageNum,
      chapterId,
      blocks: [...currentPageBlocks],
      startOffset: 0,
      endOffset: 0,
    });
    pageNum++;
    currentPageBlocks = [];
    currentLines = 0;
  }

  if (startPage > 1) flushPage();

  for (const block of blocks) {
    const blockLines = linesForBlock(block);

    if (currentLines + blockLines > LINES_PER_PAGE && currentLines > 0) {
      flushPage();
    }

    currentPageBlocks.push(block);
    currentLines += blockLines;

    if (block.type === 'code' && blockLines > LINES_PER_PAGE) {
      const codeLines = block.content.split('\n');
      let lineIdx = 0;
      while (lineIdx < codeLines.length) {
        const chunk = codeLines.slice(lineIdx, lineIdx + LINES_PER_PAGE - 2);
        if (currentPageBlocks.length === 0 || currentPageBlocks[currentPageBlocks.length - 1].type !== 'code') {
          currentPageBlocks.push({ type: 'code', content: chunk.join('\n'), raw: chunk.join('\n') });
        }
        lineIdx += LINES_PER_PAGE - 2;
        if (lineIdx < codeLines.length) flushPage();
      }
    }
  }

  flushPage();
  return pages;
}
