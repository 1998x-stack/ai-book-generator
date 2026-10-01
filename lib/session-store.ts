import type { AgentSession, AgentMessage } from '@/lib/agent';
import { mkdir, writeFile, readFile } from 'fs/promises';
import { existsSync } from 'fs';
import path from 'path';

export const agentSessions = new Map<string, AgentSession>();

const BOOKS_DIR = path.join(process.cwd(), 'books');

export function jsonlPath(bookId: string, sessionId: string): string {
  return path.join(BOOKS_DIR, bookId, 'sessions', `${sessionId}.jsonl`);
}

export async function persistSession(
  bookId: string,
  sessionId: string,
  messages: AgentMessage[],
): Promise<void> {
  const lines = messages
    .filter((m) => m.role !== 'system')
    .map((m) => JSON.stringify(m));
  if (lines.length === 0) return;

  const filePath = jsonlPath(bookId, sessionId);
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, lines.join('\n') + '\n', 'utf-8');
}

export async function readJsonl(bookId: string, sessionId: string): Promise<AgentMessage[]> {
  const filePath = jsonlPath(bookId, sessionId);
  try {
    const content = await readFile(filePath, 'utf-8');
    return content
      .split('\n')
      .filter((line) => line.trim())
      .map((line) => JSON.parse(line) as AgentMessage);
  } catch {
    return [];
  }
}

export function jsonlExists(bookId: string, sessionId: string): boolean {
  return existsSync(jsonlPath(bookId, sessionId));
}

export function currentJsonlPath(bookId: string): string {
  return path.join(BOOKS_DIR, bookId, 'sessions', 'current.jsonl');
}
