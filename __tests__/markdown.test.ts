import { describe, it, expect } from 'vitest';
import { parseMarkdown } from '@/lib/markdown';

describe('markdown parser', () => {
  it('parses simple markdown with heading and paragraphs', () => {
    const md = '# Hello\n\nThis is a paragraph.\n\nAnother paragraph.';
    const result = parseMarkdown(md);

    expect(result.blocks).toHaveLength(3);
    expect(result.blocks[0].type).toBe('heading');
    expect(result.blocks[0].content).toBe('Hello');
    expect(result.blocks[0].depth).toBe(1);
    expect(result.blocks[1].type).toBe('paragraph');
    expect(result.blocks[1].content).toBe('This is a paragraph.');
    expect(result.blocks[2].content).toBe('Another paragraph.');
  });

  it('parses frontmatter', () => {
    const md = '---\ntitle: My Book\nsummary: A summary\ntags: fiction, novel\n---\n\n# Chapter One\n\nContent.';
    const result = parseMarkdown(md);

    expect(result.frontmatter).toEqual({
      title: 'My Book',
      summary: 'A summary',
      tags: 'fiction, novel',
    });
    expect(result.content).toContain('# Chapter One');
  });

  it('parses code blocks', () => {
    const md = '# Code Example\n\n```typescript\nconst x = 1;\nconsole.log(x);\n```\n\nAfter code.';
    const result = parseMarkdown(md);

    const codeBlock = result.blocks.find(b => b.type === 'code');
    expect(codeBlock).toBeTruthy();
    expect(codeBlock!.content).toBe('const x = 1;\nconsole.log(x);');
  });

  it('parses unordered lists', () => {
    const md = '- Item one\n- Item two\n- Item three';
    const result = parseMarkdown(md);

    const listBlock = result.blocks.find(b => b.type === 'list');
    expect(listBlock).toBeTruthy();
    expect(listBlock!.content).toContain('Item one');
    expect(listBlock!.content).toContain('Item two');
    expect(listBlock!.content).toContain('Item three');
  });

  it('skips empty lines between blocks', () => {
    const md = '# Title\n\n\n\nParagraph text.';
    const result = parseMarkdown(md);

    expect(result.blocks).toHaveLength(2);
    expect(result.blocks[0].type).toBe('heading');
    expect(result.blocks[1].type).toBe('paragraph');
  });

  it('handles multi-line paragraphs', () => {
    const md = 'Line one\nLine two\nLine three\n\nNext paragraph.';
    const result = parseMarkdown(md);

    const firstPara = result.blocks.find(b => b.type === 'paragraph');
    expect(firstPara!.content).toBe('Line one\nLine two\nLine three');
  });

  it('handles headings at different levels', () => {
    const md = '# H1\n## H2\n### H3\n#### H4';
    const result = parseMarkdown(md);

    expect(result.blocks[0].depth).toBe(1);
    expect(result.blocks[1].depth).toBe(2);
    expect(result.blocks[2].depth).toBe(3);
    expect(result.blocks[3].depth).toBe(4);
  });

  it('handles empty input', () => {
    const result = parseMarkdown('');
    expect(result.blocks).toEqual([]);
    expect(result.content).toBe('');
  });
});
