import { createAgent } from '@/lib/agent/factory';
import type { StreamEvent } from '@/lib/agent/types';
import { agentSessions, persistSession, readJsonl, jsonlExists } from '@/lib/session-store';
import { ensureBookDir, getMetadata, getTOC, readChapter } from '@/lib/book/manager';
import { loadKG, getKGSummary, saveKG, mergeKGIncremental } from '@/lib/book/kg-engine';
import { CONFIG } from '@/lib/config';
import OpenAI from 'openai';

const UUID_RE = CONFIG.validation.uuidPattern;
const MAX_MESSAGE_LENGTH = CONFIG.agent.maxMessageLength;

interface ChatRequest {
  bookId: string;
  sessionId: string;
  message: string;
  stream?: boolean;
  config: {
    provider: string;
    apiKey: string;
    model: string;
    baseUrl: string;
  };
}

function buildSystemPrompt(bookId: string, isRestoring: boolean): string {
  const meta = getMetadata(bookId);
  const toc = getTOC(bookId);
  const kg = loadKG(bookId);

  const parts: string[] = [
    'You are an expert book writing assistant. You help authors draft, refine, and structure books.',
    '',
    `## Current Book: ${meta.title || 'Untitled'}`,
    meta.description ? `Description: ${meta.description}` : '',
    meta.genre ? `Genre: ${meta.genre}` : '',
    '',
    '## Your Tools',
    'write_chapter, edit_chapter, insert_page, build_knowledge_graph, get_context_window, write_todo,',
    'read_file, write_file, edit_file, list_directory, grep_file',
    '',
    '## Writing Rules',
    '- Every chapter MUST have frontmatter with title, summary, tags',
    '- After writing a chapter, ALWAYS call build_knowledge_graph',
    '- Before writing new content, call get_context_window for context',
    '- When user selects text for refinement, use edit_chapter',
    '- Chapters stored in books/{bookId}/chapters/ as numbered .md files',
    '- Use edit_file for precise changes; write_file only for new files',
    '- Knowledge graph consistency: every entity in text MUST appear in KG',
    '',
  ].filter(Boolean);

  if (toc.length > 0) {
    parts.push('## Table of Contents');
    for (const ch of toc) {
      parts.push(`${ch.order}. ${ch.title}`);
    }
    parts.push('');
  }

  if (kg.entities.length > 0) {
    parts.push(`## Knowledge Graph: ${kg.entities.length} entities, ${kg.relations.length} relations`);
    parts.push(getKGSummary(kg));
    parts.push('');
  }

  if (isRestoring) {
    parts.push('## Session Restoration');
    parts.push('You are continuing an existing book. Read recent chapters and the KG before writing.');
    parts.push('Do NOT restart from scratch.');
    parts.push('');
  }

  return parts.join('\n');
}

function buildKGSubagentPrompt(chapterContent: string, existingKG: string): string {
  return [
    'Analyze the following book chapter and extract structured knowledge graph data.',
    '',
    '## Chapter Content',
    chapterContent.slice(0, 8000),
    '',
    '## Existing Knowledge Graph (for deduplication)',
    existingKG.slice(0, 4000),
    '',
    '## Output Format (JSON only, no markdown)',
    '{',
    '  "newEntities": [',
    '    { "type": "character|location|concept|event|organization|item|technology", "name": "...", "properties": {}, "aliases": [] }',
    '  ],',
    '  "newRelations": [',
    '    { "from": "EntityNameA", "to": "EntityNameB", "type": "lives_in|knows|creates|opposes|leads_to|part_of", "description": "..." }',
    '  ],',
    '  "timelineEvents": [',
    '    { "event": "event description", "chapterId": "current" }',
    '  ],',
    '  "updatedEntities": [',
    '    { "name": "existing entity name", "newAlias": "...", "newProperty": {} }',
    '  ]',
    '}',
    '',
    'Rules:',
    '- Only NEW entities/relations; skip duplicates already in the existing KG',
    '- At least 1 property per new entity',
    '- Output ONLY the JSON object, no markdown fences',
  ].join('\n');
}

export async function POST(request: Request) {
  let requestConfig: ChatRequest['config'] | undefined;
  try {
    const body: ChatRequest = await request.json();
    requestConfig = body.config;
    const { bookId, sessionId, message } = body;

    if (!bookId || !sessionId || !message || !requestConfig?.apiKey) {
      return Response.json(
        { error: 'Missing required fields: bookId, sessionId, message, and config.apiKey' },
        { status: 400 }
      );
    }

    if (!UUID_RE.test(bookId) || !UUID_RE.test(sessionId)) {
      return Response.json({ error: 'Invalid ID format' }, { status: 400 });
    }

    if (message.length > MAX_MESSAGE_LENGTH) {
      return Response.json(
        { error: `Message too long (max ${MAX_MESSAGE_LENGTH} characters)` },
        { status: 400 }
      );
    }

    const bookDir = ensureBookDir(bookId);
    let isRestoring = jsonlExists(bookId, sessionId);

    let agent = agentSessions.get(sessionId);

    if (!agent) {
      const systemPrompt = buildSystemPrompt(bookId, isRestoring);

      agent = createAgent(
        {
          provider: 'deepseek',
          apiKey: requestConfig.apiKey,
          model: requestConfig.model || CONFIG.providers.deepseek.defaultModel,
          baseUrl: requestConfig.baseUrl || CONFIG.providers.deepseek.defaultBaseUrl,
        },
        systemPrompt,
        bookDir,
      );

      agentSessions.set(sessionId, agent);

      if (isRestoring) {
        const history = await readJsonl(bookId, sessionId);
        agent.loadHistory(history);
      }
    }

    if (body.stream) {
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        async start(controller) {
          let closed = false;
          const send = (event: Record<string, unknown>) => {
            if (closed) return;
            try {
              controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
            } catch {
              closed = true;
            }
          };

          try {
            await agent.sendMessageStream(message, async (event: StreamEvent) => {
              try {
                if (event.type === 'tool_call' && event.name === 'build_knowledge_graph') {
                  send(event);
                  try {
                    const chapterId = (event.arguments as Record<string, unknown>)?.chapterId as string;
                    if (chapterId) {
                      const chapterContent = readChapter(bookId, chapterId);
                      const existingKG = loadKG(bookId);
                      const kgPrompt = buildKGSubagentPrompt(chapterContent, JSON.stringify(existingKG, null, 2));

                      const kgClient = new OpenAI({
                        apiKey: requestConfig!.apiKey,
                        baseURL: requestConfig!.baseUrl || CONFIG.providers.deepseek.defaultBaseUrl,
                      });

                      const kgResponse = await kgClient.chat.completions.create({
                        model: CONFIG.providers.deepseek.fallbackModel,
                        messages: [
                          { role: 'system', content: 'You extract structured knowledge graphs from text. Output ONLY valid JSON, no markdown wrapping.' },
                          { role: 'user', content: kgPrompt },
                        ],
                        temperature: 0.3,
                      });

                      const kgText = kgResponse.choices[0]?.message?.content || '{}';
                      const jsonMatch = kgText.match(/\{[\s\S]*\}/);
                      if (jsonMatch) {
                        const update = JSON.parse(jsonMatch[0]);
                        const merged = mergeKGIncremental(existingKG, update, chapterId);
                        saveKG(bookId, merged);
                        send({
                          type: 'kg_update',
                          entities: merged.entities.length,
                          relations: merged.relations.length,
                        });
                      }
                    }
                  } catch (kgErr) {
                    send({ type: 'kg_update', entities: 0, relations: 0, error: String(kgErr) });
                  }
                  return;
                }

                if (
                  event.type === 'tool_result' &&
                  (event.name === 'write_chapter' || event.name === 'edit_chapter' || event.name === 'insert_page')
                ) {
                  send(event);
                  const toc = getTOC(bookId);
                  send({ type: 'toc_update', chapters: toc });
                  if (event.name === 'edit_chapter') {
                    send({ type: 'edit_applied', chapterId: '' });
                  }
                  return;
                }

                send(event);
              } catch {}
            });

            await persistSession(bookId, sessionId, agent.getHistory());
          } catch (error) {
            send({
              type: 'error',
              message: error instanceof Error ? error.message : 'Internal server error',
            });
          } finally {
            closed = true;
            try { controller.close(); } catch {}
          }
        },
      });

      return new Response(stream, {
        headers: {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        },
      });
    }

    const response = await agent.sendMessage(message, request.signal);
    await persistSession(bookId, sessionId, agent.getHistory());

    return Response.json({
      reply: response.message,
      toolCalls: response.toolCalls.map((tc) => ({ name: tc.name, arguments: tc.arguments })),
    });
  } catch (error) {
    let msg = error instanceof Error ? error.message : 'Internal server error';
    if (requestConfig?.apiKey && msg.includes(requestConfig.apiKey)) {
      msg = msg.replace(requestConfig.apiKey, '[REDACTED]');
    }
    return Response.json({ error: msg }, { status: 500 });
  }
}
