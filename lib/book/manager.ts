import fs from 'fs';
import path from 'path';

const BOOKS_DIR = path.join(process.cwd(), 'books');

export interface BookMetadata {
  title: string;
  description?: string;
  genre?: string;
  createdAt: string;
}

export interface ChapterMeta {
  id: string;
  order: number;
  title: string;
  filePath: string;
  summary?: string;
}

export function ensureBookDir(bookId: string): string {
  const bookDir = path.join(BOOKS_DIR, bookId);
  fs.mkdirSync(path.join(bookDir, 'chapters'), { recursive: true });
  fs.mkdirSync(path.join(bookDir, 'sessions'), { recursive: true });
  return bookDir;
}

export function getMetadata(bookId: string): BookMetadata {
  const metaPath = path.join(BOOKS_DIR, bookId, 'metadata.json');
  try {
    return JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
  } catch {
    return { title: 'Untitled', createdAt: new Date().toISOString() };
  }
}

export function writeMetadata(bookId: string, meta: Partial<BookMetadata>): void {
  const existing = getMetadata(bookId);
  const updated = { ...existing, ...meta };
  const metaPath = path.join(BOOKS_DIR, bookId, 'metadata.json');
  fs.writeFileSync(metaPath, JSON.stringify(updated, null, 2), 'utf-8');
}

export function getTOC(bookId: string): ChapterMeta[] {
  const chaptersDir = path.join(BOOKS_DIR, bookId, 'chapters');
  if (!fs.existsSync(chaptersDir)) return [];
  
  return fs.readdirSync(chaptersDir)
    .filter(f => f.endsWith('.md'))
    .sort()
    .map(f => {
      const content = fs.readFileSync(path.join(chaptersDir, f), 'utf-8');
      const titleMatch = content.match(/^#\s+(.+)$/m);
      return {
        id: f.replace('.md', ''),
        order: parseInt(f) || 0,
        title: titleMatch?.[1] || f.replace('.md', ''),
        filePath: path.join('chapters', f),
      };
    });
}

export function writeChapter(bookId: string, chapterId: string, content: string): void {
  ensureBookDir(bookId);
  const chapterPath = path.join(BOOKS_DIR, bookId, 'chapters', `${chapterId}.md`);
  fs.writeFileSync(chapterPath, content, 'utf-8');
}

export function readChapter(bookId: string, chapterId: string): string {
  const chapterPath = path.join(BOOKS_DIR, bookId, 'chapters', `${chapterId}.md`);
  return fs.readFileSync(chapterPath, 'utf-8');
}

export function insertChapter(bookId: string, afterChapterId: string, content: string): { newId: string; renumbered: Record<string, string> } {
  const chaptersDir = path.join(BOOKS_DIR, bookId, 'chapters');
  const files = fs.readdirSync(chaptersDir)
    .filter(f => f.endsWith('.md'))
    .sort();
  
  const afterIndex = files.findIndex(f => f === `${afterChapterId}.md`);
  if (afterIndex === -1) throw new Error(`Chapter ${afterChapterId} not found`);
  
  const renumbered: Record<string, string> = {};
  for (let i = files.length - 1; i > afterIndex; i--) {
    const oldFile = files[i];
    const newOrder = i + 2;
    const newFile = `${String(newOrder).padStart(2, '0')}.md`;
    fs.renameSync(path.join(chaptersDir, oldFile), path.join(chaptersDir, newFile));
    renumbered[oldFile.replace('.md', '')] = newFile.replace('.md', '');
  }
  
  const newFile = `${String(afterIndex + 2).padStart(2, '0')}.md`;
  fs.writeFileSync(path.join(chaptersDir, newFile), content, 'utf-8');
  
  return { newId: newFile.replace('.md', ''), renumbered };
}
