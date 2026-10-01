import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkFrontmatter from 'remark-frontmatter';

export interface ParsedMarkdown {
  frontmatter: Record<string, string>;
  content: string;
  blocks: BlockElement[];
}

export interface BlockElement {
  type: 'heading' | 'paragraph' | 'code' | 'list' | 'blockquote' | 'hr' | 'html';
  content: string;
  raw: string;
  depth?: number;
}

export function parseMarkdown(md: string): ParsedMarkdown {
  unified().use(remarkParse).use(remarkFrontmatter, ['yaml']).parse(md);

  const frontmatter: Record<string, string> = {};

  let inFrontmatter = false;
  for (const line of md.split('\n')) {
    if (line.trim() === '---') {
      inFrontmatter = !inFrontmatter;
      continue;
    }
    if (inFrontmatter) {
      const match = line.match(/^(\w+):\s*(.+)$/);
      if (match) frontmatter[match[1]] = match[2].trim();
    }
  }

  const fmEnd = md.indexOf('---', md.indexOf('---') + 3);
  const content = fmEnd >= 0 ? md.slice(fmEnd + 3).trim() : md;

  const blocks: BlockElement[] = [];
  const lines = content.split('\n');
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (line.startsWith('```')) {
      let codeContent = '';
      const lang = line.slice(3).trim();
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) {
        codeContent += lines[i] + '\n';
        i++;
      }
      i++;
      blocks.push({ type: 'code', content: codeContent.trim(), raw: line + '\n' + codeContent + '```' });
      continue;
    }

    if (/^#{1,6}\s/.test(line)) {
      const depth = line.match(/^(#{1,6})/)![1].length;
      blocks.push({ type: 'heading', content: line.replace(/^#{1,6}\s+/, ''), raw: line, depth });
      i++;
      continue;
    }

    if (/^[-*]\s/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s/.test(lines[i])) {
        items.push(lines[i]);
        i++;
      }
      blocks.push({ type: 'list', content: items.join('\n'), raw: items.join('\n') });
      continue;
    }

    if (line.trim() === '') { i++; continue; }

    const paraLines: string[] = [line];
    i++;
    while (
      i < lines.length && lines[i].trim() !== '' &&
      !lines[i].startsWith('```') && !/^#{1,6}\s/.test(lines[i]) &&
      !/^[-*]\s/.test(lines[i])
    ) {
      paraLines.push(lines[i]);
      i++;
    }
    blocks.push({ type: 'paragraph', content: paraLines.join('\n'), raw: paraLines.join('\n') });
  }

  return { frontmatter, content, blocks };
}
