import { describe, it, expect } from 'vitest';
import { paginateChapter } from '@/lib/pagination/engine';

describe('pagination engine', () => {
  it('paginates short content into single page', () => {
    const blocks = [
      { type: 'heading' as const, content: 'Chapter One', raw: '# Chapter One', depth: 1 },
      { type: 'paragraph' as const, content: 'Short chapter.', raw: 'Short chapter.' },
    ];
    const pages = paginateChapter('01', blocks, 1);
    expect(pages).toHaveLength(1);
    expect(pages[0].chapterId).toBe('01');
    expect(pages[0].pageNum).toBe(1);
    expect(pages[0].blocks).toHaveLength(2);
  });

  it('forces page break at chapter start (non-first chapter)', () => {
    const blocks = [
      { type: 'paragraph' as const, content: 'Content.', raw: 'Content.' },
    ];
    const pages = paginateChapter('02', blocks, 3);
    expect(pages).toHaveLength(1);
    expect(pages[0].pageNum).toBe(3);
  });

  it('returns multiple pages for long content', () => {
    const blocks: { type: string; content: string; raw: string; depth?: number }[] = [];
    for (let i = 0; i < 100; i++) {
      blocks.push({
        type: 'paragraph',
        content: `This is paragraph number ${i} with enough text to fill lines on a page.`,
        raw: `Paragraph ${i}`,
      });
    }

    const pages = paginateChapter('01', blocks, 1);
    expect(pages.length).toBeGreaterThan(1);
    expect(pages[0].pageNum).toBe(1);
    expect(pages[1].pageNum).toBe(2);
    for (const page of pages) {
      expect(page.chapterId).toBe('01');
    }
  });

  it('handles empty blocks array', () => {
    const pages = paginateChapter('01', [], 1);
    expect(pages).toHaveLength(0);
  });

  it('handles code blocks that exceed page size', () => {
    const codeLines = Array.from({ length: 100 }, (_, i) => `line ${i} of code`);
    const blocks = [{
      type: 'code' as const,
      content: codeLines.join('\n'),
      raw: '```\n' + codeLines.join('\n') + '\n```',
    }];

    const pages = paginateChapter('01', blocks, 1);
    expect(pages.length).toBeGreaterThan(1);
    expect(pages[0].blocks.some(b => b.type === 'code')).toBe(true);
  });

  it('preserves block order across pages', () => {
    const blocks = [
      { type: 'heading' as const, content: 'H1', raw: '# H1', depth: 1 },
      { type: 'paragraph' as const, content: 'P1', raw: 'P1' },
      { type: 'heading' as const, content: 'H2', raw: '## H2', depth: 2 },
      { type: 'paragraph' as const, content: 'P2', raw: 'P2' },
    ];

    const pages = paginateChapter('01', blocks, 1);
    const allBlocks = pages.flatMap(p => p.blocks);
    expect(allBlocks[0].type).toBe('heading');
    expect(allBlocks[1].type).toBe('paragraph');
  });
});
