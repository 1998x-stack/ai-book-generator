import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import { toolRegistry } from '@/lib/agent/tools';

const TEST_BOOK = 'test-tools-book';
const testDir = path.join(process.cwd(), 'books', TEST_BOOK);

function cleanup() {
  if (fs.existsSync(testDir)) {
    fs.rmSync(testDir, { recursive: true, force: true });
  }
}

function getTool(name: string) {
  return toolRegistry.find(t => t.definition.name === name)!;
}

beforeEach(() => {
  cleanup();
  fs.mkdirSync(path.join(testDir, 'chapters'), { recursive: true });
  fs.mkdirSync(path.join(testDir, 'sessions'), { recursive: true });
});

afterEach(cleanup);

describe('tool handlers', () => {
  describe('read_file', () => {
    it('reads file content', async () => {
      const filePath = path.join(testDir, 'test.txt');
      fs.writeFileSync(filePath, 'hello world');
      const tool = getTool('read_file');
      const result = await tool.handler({ path: 'test.txt' }, testDir);
      expect(result).toContain('hello world');
    });

    it('handles offset and limit', async () => {
      const filePath = path.join(testDir, 'lines.txt');
      fs.writeFileSync(filePath, 'line1\nline2\nline3\nline4\nline5');
      const tool = getTool('read_file');
      const result = await tool.handler({ path: 'lines.txt', offset: 2, limit: 2 }, testDir);
      expect(result).toContain('line2');
      expect(result).toContain('line3');
    });
  });

  describe('write_file', () => {
    it('writes new file', async () => {
      const tool = getTool('write_file');
      const result = await tool.handler({ path: 'new.txt', content: 'fresh content' }, testDir);
      expect(result).toContain('Successfully wrote');
      expect(fs.readFileSync(path.join(testDir, 'new.txt'), 'utf-8')).toBe('fresh content');
    });

    it('refuses to overwrite without flag', async () => {
      fs.writeFileSync(path.join(testDir, 'existing.txt'), 'old');
      const tool = getTool('write_file');
      await expect(
        tool.handler({ path: 'existing.txt', content: 'new' }, testDir)
      ).rejects.toThrow('already exists');
    });

    it('overwrites with overwrite flag', async () => {
      fs.writeFileSync(path.join(testDir, 'overwrite.txt'), 'old');
      const tool = getTool('write_file');
      await tool.handler({ path: 'overwrite.txt', content: 'new', overwrite: true }, testDir);
      expect(fs.readFileSync(path.join(testDir, 'overwrite.txt'), 'utf-8')).toBe('new');
    });
  });

  describe('edit_file', () => {
    it('replaces exact text match', async () => {
      fs.writeFileSync(path.join(testDir, 'edit.txt'), 'before after end');
      const tool = getTool('edit_file');
      const result = await tool.handler({
        path: 'edit.txt', old_str: 'after', new_str: 'middle',
      }, testDir);
      expect(result).toContain('Successfully edited');
      expect(fs.readFileSync(path.join(testDir, 'edit.txt'), 'utf-8')).toBe('before middle end');
    });

    it('rejects ambiguous matches', async () => {
      fs.writeFileSync(path.join(testDir, 'dup.txt'), 'dup dup dup');
      const tool = getTool('edit_file');
      await expect(
        tool.handler({ path: 'dup.txt', old_str: 'dup', new_str: 'x' }, testDir)
      ).rejects.toThrow('matched 3 times');
    });
  });

  describe('list_directory', () => {
    it('lists directory contents', async () => {
      fs.writeFileSync(path.join(testDir, 'chapters', '01.md'), '');
      const tool = getTool('list_directory');
      const result = await tool.handler({ path: 'chapters' }, testDir);
      expect(result).toContain('01.md');
    });
  });

  describe('write_chapter', () => {
    it('writes a chapter file', async () => {
      const tool = getTool('write_chapter');
      const result = await tool.handler({
        chapterId: '01', title: 'Intro', content: '# Intro\nContent',
      }, testDir);
      expect(result).toContain('written successfully');
      const content = fs.readFileSync(path.join(testDir, 'chapters', '01.md'), 'utf-8');
      expect(content).toBe('# Intro\nContent');
    });
  });

  describe('edit_chapter', () => {
    it('replaces text in a chapter', async () => {
      fs.writeFileSync(path.join(testDir, 'chapters', '01.md'), '# Ch1\nOld text here.');
      const tool = getTool('edit_chapter');
      const result = await tool.handler({
        chapterId: '01', oldText: 'Old text', newText: 'New text',
      }, testDir);
      expect(result).toContain('edited successfully');
      const content = fs.readFileSync(path.join(testDir, 'chapters', '01.md'), 'utf-8');
      expect(content).toBe('# Ch1\nNew text here.');
    });

    it('returns error when text not found', async () => {
      fs.writeFileSync(path.join(testDir, 'chapters', '01.md'), '# Content');
      const tool = getTool('edit_chapter');
      const result = await tool.handler({
        chapterId: '01', oldText: 'nonexistent', newText: 'x',
      }, testDir);
      expect(result).toContain('Error');
    });
  });

  describe('insert_page', () => {
    it('inserts chapter between existing ones', async () => {
      fs.writeFileSync(path.join(testDir, 'chapters', '01.md'), '# One');
      fs.writeFileSync(path.join(testDir, 'chapters', '02.md'), '# Two');
      const tool = getTool('insert_page');
      const result = await tool.handler({
        afterChapterId: '01', content: '# One point five',
      }, testDir);
      expect(result).toContain('inserted');
      expect(fs.existsSync(path.join(testDir, 'chapters', '02.md'))).toBe(true);
    });
  });

  describe('get_context_window', () => {
    it('returns context with adjacent chapters', async () => {
      fs.writeFileSync(path.join(testDir, 'chapters', '01.md'), '# Ch1\nFirst chapter.');
      fs.writeFileSync(path.join(testDir, 'chapters', '02.md'), '# Ch2\nSecond chapter.');
      fs.writeFileSync(path.join(testDir, 'chapters', '03.md'), '# Ch3\nThird chapter.');
      const tool = getTool('get_context_window');
      const result = await tool.handler({ chapterId: '02' }, testDir);
      expect(result).toContain('Ch1');
      expect(result).toContain('Ch2');
      expect(result).toContain('Ch3');
      expect(result).toContain('Knowledge Graph Summary');
    });
  });

  describe('path validation', () => {
    it('rejects path traversal', async () => {
      const tool = getTool('read_file');
      await expect(
        tool.handler({ path: '../outside.txt' }, testDir)
      ).rejects.toThrow('traversal');
    });
  });
});
