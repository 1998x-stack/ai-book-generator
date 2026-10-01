import { currentJsonlPath, agentSessions } from '@/lib/session-store';
import { getTOC } from '@/lib/book/manager';
import { loadKG } from '@/lib/book/kg-engine';
import { CONFIG } from '@/lib/config';
import { v4 as uuidv4 } from 'uuid';
import fs from 'fs/promises';
import path from 'path';

export async function POST(
  request: Request,
  { params }: { params: { id: string } }
) {
  const bookId = params.id;
  if (!CONFIG.validation.uuidPattern.test(bookId)) {
    return Response.json({ error: 'Invalid book ID' }, { status: 400 });
  }

  try {
    const body = await request.json().catch(() => ({}));
    const oldSessionId = body.oldSessionId as string | undefined;
    if (oldSessionId) {
      agentSessions.delete(oldSessionId);
    }

    const newSessionId = uuidv4();

    try {
      const currentPath = currentJsonlPath(bookId);
      const archiveName = `ses_${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`;
      const archivePath = path.join(path.dirname(currentPath), archiveName);
      await fs.rename(currentPath, archivePath);
    } catch {}

    const toc = getTOC(bookId);
    const kg = loadKG(bookId);

    return Response.json({
      sessionId: newSessionId,
      bookState: {
        chapterCount: toc.length,
        chapters: toc.map(ch => ({ id: ch.id, title: ch.title })),
        kgEntityCount: kg.entities.length,
        kgRelationCount: kg.relations.length,
      },
    });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : 'Session creation failed' },
      { status: 500 }
    );
  }
}
