import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import {
  ensureBookDir, getMetadata, writeMetadata, getTOC,
  writeChapter, readChapter, insertChapter,
} from '@/lib/book/manager';

const TEST_BOOK = 'test-book-001';
const testDir = path.join(process.cwd(), 'books', TEST_BOOK);

function cleanup() {
  if (fs.existsSync(testDir)) {
    fs.rmSync(testDir, { recursive: true, force: true });
  }
}

beforeEach(cleanup);
afterEach(cleanup);

describe('book/manager', () => {
  describe('ensureBookDir', () => {
    it('creates book directory structure', () => {
      const dir = ensureBookDir(TEST_BOOK);
      expect(fs.existsSync(dir)).toBe(true);
      expect(fs.existsSync(path.join(dir, 'chapters'))).toBe(true);
      expect(fs.existsSync(path.join(dir, 'sessions'))).toBe(true);
    });
  });

  describe('getMetadata / writeMetadata', () => {
    it('returns default metadata for non-existent book', () => {
      const meta = getMetadata(TEST_BOOK);
      expect(meta.title).toBe('Untitled');
      expect(meta.createdAt).toBeTruthy();
    });

    it('writes and reads metadata', () => {
      ensureBookDir(TEST_BOOK);
      writeMetadata(TEST_BOOK, { title: 'Test Book', genre: 'fiction' });
      const meta = getMetadata(TEST_BOOK);
      expect(meta.title).toBe('Test Book');
      expect(meta.genre).toBe('fiction');
    });

    it('preserves existing fields on partial update', () => {
      ensureBookDir(TEST_BOOK);
      writeMetadata(TEST_BOOK, { title: 'First', genre: 'fiction' });
      writeMetadata(TEST_BOOK, { description: 'A great book' });
      const meta = getMetadata(TEST_BOOK);
      expect(meta.title).toBe('First');
      expect(meta.genre).toBe('fiction');
      expect(meta.description).toBe('A great book');
    });
  });

  describe('writeChapter / readChapter', () => {
    it('writes and reads a chapter', () => {
      ensureBookDir(TEST_BOOK);
      const content = '# Chapter One\n\nHello world.';
      writeChapter(TEST_BOOK, '01', content);
      const read = readChapter(TEST_BOOK, '01');
      expect(read).toBe(content);
    });

    it('overwrites existing chapter', () => {
      ensureBookDir(TEST_BOOK);
      writeChapter(TEST_BOOK, '01', 'original');
      writeChapter(TEST_BOOK, '01', 'updated');
      expect(readChapter(TEST_BOOK, '01')).toBe('updated');
    });
  });

  describe('getTOC', () => {
    it('returns empty array for empty book', () => {
      ensureBookDir(TEST_BOOK);
      expect(getTOC(TEST_BOOK)).toEqual([]);
    });

    it('returns sorted chapters with titles', () => {
      ensureBookDir(TEST_BOOK);
      writeChapter(TEST_BOOK, '01', '# Chapter One\nContent');
      writeChapter(TEST_BOOK, '02', '# Second Chapter\nMore content');
      writeChapter(TEST_BOOK, '03', 'No heading chapter');

      const toc = getTOC(TEST_BOOK);
      expect(toc).toHaveLength(3);
      expect(toc[0].title).toBe('Chapter One');
      expect(toc[1].title).toBe('Second Chapter');
      expect(toc[2].title).toBe('03');
    });
  });

  describe('insertChapter', () => {
    it('inserts between existing chapters and renumbers', () => {
      ensureBookDir(TEST_BOOK);
      writeChapter(TEST_BOOK, '01', '# Ch1\nFirst');
      writeChapter(TEST_BOOK, '02', '# Ch2\nSecond');
      writeChapter(TEST_BOOK, '03', '# Ch3\nThird');

      const result = insertChapter(TEST_BOOK, '01', '# Ch1.5\nInserted');

      expect(result.newId).toBe('02');
      expect(result.renumbered).toHaveProperty('02');
      expect(result.renumbered).toHaveProperty('03');

      const toc = getTOC(TEST_BOOK);
      expect(toc).toHaveLength(4);
      expect(toc[0].title).toBe('Ch1');
      expect(toc[1].title).toBe('Ch1.5');
      expect(toc[2].title).toBe('Ch2');
      expect(toc[3].title).toBe('Ch3');
    });

    it('throws for non-existent afterChapterId', () => {
      ensureBookDir(TEST_BOOK);
      expect(() => insertChapter(TEST_BOOK, '99', '# Content')).toThrow('Chapter 99 not found');
    });
  });
});
