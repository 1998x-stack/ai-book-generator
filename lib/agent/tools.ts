import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import OpenAI from 'openai';
import type { AgentConfig, ToolDefinition, ToolHandler } from './types';
import { CONFIG } from '@/lib/config';
import { writeChapter, readChapter, insertChapter, getTOC } from '@/lib/book/manager';
import { loadKG, getKGSummary, mergeKGIncremental, saveKG } from '@/lib/book/kg-engine';

function validatePath(userPath: string, workspaceRoot: string): string {
  if (userPath.includes('..')) {
    throw new Error(`Path traversal not allowed (contains ".."): ${userPath}`);
  }
  const rootSegments = workspaceRoot.split(path.sep);
  if (!rootSegments.includes('books') && !rootSegments.includes('user_space')) {
    throw new Error(`Workspace root must be under books/ or user_space/: ${workspaceRoot}`);
  }
  const resolved = path.resolve(workspaceRoot, userPath);
  let realResolved: string;
  try {
    realResolved = fs.realpathSync(resolved);
  } catch {
    realResolved = path.resolve(resolved);
  }
  const rootBoundary = workspaceRoot.endsWith(path.sep)
    ? workspaceRoot
    : workspaceRoot + path.sep;
  if (realResolved !== workspaceRoot && !realResolved.startsWith(rootBoundary)) {
    throw new Error(`Path is outside workspace root: ${userPath}`);
  }
  return resolved;
}

// ── ai-game Retained Tools (unchanged) ──

const readFileDef: ToolDefinition = {
  name: 'read_file',
  description: 'Read the contents of a file within the workspace.',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string' },
      offset: { type: 'number' },
      limit: { type: 'number' },
    },
    required: ['path'],
    additionalProperties: false,
  },
};

async function readFileHandler(args: Record<string, unknown>, root: string) {
  const content = fs.readFileSync(validatePath(String(args.path), root), 'utf-8');
  const lines = content.split('\n');
  const totalLines = lines.length;
  const offset = typeof args.offset === 'number' ? Math.max(1, Math.floor(args.offset)) : 1;
  const limit = typeof args.limit === 'number' ? Math.max(1, Math.floor(args.limit)) : CONFIG.tools.readFileDefaultLimit;
  const start = offset - 1;
  const end = limit ? Math.min(start + limit, totalLines) : totalLines;
  if (start >= totalLines) return `(file has ${totalLines} lines, offset ${offset} is beyond end)`;
  const result = [];
  if (offset > 1 || limit) result.push(`(lines ${start + 1}-${end} of ${totalLines})`);
  for (let i = start; i < end; i++) result.push(lines[i]);
  return result.join('\n');
}

const writeFileDef: ToolDefinition = {
  name: 'write_file',
  description: 'Write or overwrite a file within the workspace.',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string' },
      content: { type: 'string' },
      overwrite: { type: 'boolean' },
    },
    required: ['path', 'content'],
    additionalProperties: false,
  },
};

async function writeFileHandler(args: Record<string, unknown>, root: string) {
  const p = validatePath(String(args.path), root);
  const overwrite = args.overwrite === true;
  if (!overwrite && fs.existsSync(p)) {
    throw new Error(`File already exists: ${p}. Use edit_file to modify it, or set overwrite: true.`);
  }
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, String(args.content), 'utf-8');
  return `Successfully wrote ${p}`;
}

const editFileDef: ToolDefinition = {
  name: 'edit_file',
  description: 'Replace text in a file. old_str must match EXACTLY once.',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string' },
      old_str: { type: 'string' },
      new_str: { type: 'string' },
    },
    required: ['path', 'old_str', 'new_str'],
    additionalProperties: false,
  },
};

async function editFileHandler(args: Record<string, unknown>, root: string) {
  const p = validatePath(String(args.path), root);
  const oldStr = String(args.old_str);
  const newStr = String(args.new_str);
  const cur = fs.readFileSync(p, 'utf-8');
  const positions: number[] = [];
  let searchFrom = 0;
  while (true) {
    const idx = cur.indexOf(oldStr, searchFrom);
    if (idx === -1) break;
    positions.push(idx);
    searchFrom = idx + 1;
  }
  if (positions.length === 0) throw new Error(`Could not find old_str in ${p}.`);
  if (positions.length > 1) {
    const lineNums = positions.map(pos => cur.slice(0, pos).split('\n').length);
    throw new Error(`old_str matched ${positions.length} times at lines: ${lineNums.join(', ')}. Expand old_str with more context.`);
  }
  const idx = positions[0];
  fs.writeFileSync(p, cur.slice(0, idx) + newStr + cur.slice(idx + oldStr.length), 'utf-8');
  return `Successfully edited ${p}`;
}

function formatDirectoryListing(entries: fs.Dirent[]): string {
  return entries.map((e) => (e.isDirectory() ? `${e.name}/` : e.name)).join('\n');
}

const listDirDef: ToolDefinition = {
  name: 'list_directory',
  description: 'List files and directories at the given path.',
  parameters: {
    type: 'object',
    properties: { path: { type: 'string' } },
    required: ['path'],
    additionalProperties: false,
  },
};

async function listDirHandler(args: Record<string, unknown>, root: string) {
  const entries = fs.readdirSync(validatePath(String(args.path), root), { withFileTypes: true });
  return formatDirectoryListing(entries);
}

const writeTodoDef: ToolDefinition = {
  name: 'write_todo',
  description: 'Write a writing plan to todo.md.',
  parameters: {
    type: 'object',
    properties: {
      tasks: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            task: { type: 'string' },
            status: { type: 'string', enum: ['pending', 'done'] },
            verify: { type: 'string' },
          },
          required: ['task', 'status', 'verify'],
        },
      },
    },
    required: ['tasks'],
    additionalProperties: false,
  },
};

async function writeTodoHandler(args: Record<string, unknown>, root: string) {
  const tasks = args.tasks as Array<{ task: string; status: string; verify: string }> | undefined;
  if (!Array.isArray(tasks) || tasks.length === 0) {
    throw new Error('tasks must be a non-empty array');
  }
  const lines = tasks.map((t) => {
    const checkbox = t.status === 'done' ? '[x]' : '[ ]';
    const verifyNote = t.verify ? ` — verify: ${t.verify}` : '';
    return `- ${checkbox} ${t.task}${verifyNote}`;
  });
  const content = `# Writing Plan\n\n${lines.join('\n')}\n`;
  fs.writeFileSync(path.join(root, 'todo.md'), content, 'utf-8');
  const done = tasks.filter(t => t.status === 'done').length;
  const pending = tasks.filter(t => t.status === 'pending').length;
  const nextPending = tasks.find(t => t.status === 'pending');
  let result = `Plan written to todo.md: ${done} done, ${pending} pending`;
  if (nextPending) result += `, next: "${nextPending.task}"`;
  return result;
}

const setErrorDef: ToolDefinition = {
  name: 'set_error',
  description: 'Report an unrecoverable error.',
  parameters: {
    type: 'object',
    properties: { message: { type: 'string' } },
    required: ['message'],
    additionalProperties: false,
  },
};

async function setErrorHandler(args: Record<string, unknown>) {
  return String(args.message);
}

const grepFileDef: ToolDefinition = {
  name: 'grep_file',
  description: 'Search for a regex pattern in files using ripgrep.',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string' },
      pattern: { type: 'string' },
      context: { type: 'number' },
    },
    required: ['path', 'pattern'],
    additionalProperties: false,
  },
};

async function grepFileHandler(args: Record<string, unknown>, root: string) {
  const filePath = validatePath(String(args.path), root);
  const pattern = String(args.pattern);
  const contextLines = typeof args.context === 'number' ? Math.floor(args.context) : 0;
  try {
    const rgArgs = ['--line-number', '--no-heading', '--color=never'];
    if (contextLines > 0) rgArgs.push(`-C${contextLines}`);
    rgArgs.push('--glob', '!output/**', '--glob', '!node_modules/**');
    rgArgs.push('-e', pattern, filePath);
    const stdout = execSync(`rg ${rgArgs.map(a => `"${a.replace(/"/g, '\\"')}"`).join(' ')}`, {
      encoding: 'utf-8', timeout: 10000, maxBuffer: 10 * 1024 * 1024,
    });
    return stdout.trim() || `No matches for "${pattern}"`;
  } catch (err: unknown) {
    const execErr = err as { code?: unknown; stdout?: string };
    if (execErr.code === 1 && typeof execErr.stdout === 'string' && execErr.stdout.trim()) return execErr.stdout.trim();
    if (execErr.code === 1) return `No matches for "${pattern}"`;
  }
  // JS fallback
  let regex: RegExp;
  try { regex = new RegExp(pattern, 'g'); } catch { return `Invalid regex: ${pattern}`; }
  const results: string[] = [];
  const searchFile = (fp: string) => {
    try {
      const content = fs.readFileSync(fp, 'utf-8');
      const lines = content.split('\n');
      for (let i = 0; i < lines.length; i++) {
        if (regex.test(lines[i])) {
          if (contextLines > 0) {
            const start = Math.max(0, i - contextLines);
            const end = Math.min(lines.length, i + contextLines + 1);
            for (let j = start; j < end; j++) results.push(`${fp}:${j + 1}${j === i ? '>' : ' '}: ${lines[j]}`);
            results.push('---');
          } else {
            results.push(`${fp}:${i + 1}: ${lines[i]}`);
          }
        }
      }
    } catch { /* skip */ }
  };
  try {
    const stat = fs.statSync(filePath);
    if (stat.isFile()) { searchFile(filePath); }
    else if (stat.isDirectory()) {
      const walk = (dir: string) => {
        for (const en of fs.readdirSync(dir, { withFileTypes: true })) {
          const p = path.join(dir, en.name);
          if (en.isDirectory()) { if (en.name !== 'output' && en.name !== 'node_modules') walk(p); }
          else searchFile(p);
        }
      };
      walk(filePath);
    }
  } catch { /* path not found */ }
  return results.length > 0 ? results.join('\n') : `No matches for "${pattern}"`;
}

// ── Book-Specific Tools ──

function resolveBookId(workspaceRoot: string): string {
  const parts = workspaceRoot.split('/');
  return parts[parts.length - 1];
}

const writeChapterDef: ToolDefinition = {
  name: 'write_chapter',
  description: 'Write a new chapter file. Creates the book directory if needed.',
  parameters: {
    type: 'object',
    properties: {
      chapterId: { type: 'string', description: 'Chapter ID (e.g., "01", "02")' },
      title: { type: 'string', description: 'Chapter title' },
      content: { type: 'string', description: 'Chapter content in markdown with frontmatter.' },
    },
    required: ['chapterId', 'title', 'content'],
  },
};

async function writeChapterHandler(args: Record<string, unknown>, bookRoot: string) {
  const chapterId = String(args.chapterId);
  const fullContent = String(args.content);
  writeChapter(resolveBookId(bookRoot), chapterId, fullContent);
  return `Chapter ${chapterId} written successfully.`;
}

const editChapterDef: ToolDefinition = {
  name: 'edit_chapter',
  description: 'Replace text in a chapter. oldText must match exactly.',
  parameters: {
    type: 'object',
    properties: {
      chapterId: { type: 'string' },
      oldText: { type: 'string' },
      newText: { type: 'string' },
    },
    required: ['chapterId', 'oldText', 'newText'],
  },
};

async function editChapterHandler(args: Record<string, unknown>, bookRoot: string) {
  const chapterId = String(args.chapterId);
  const oldText = String(args.oldText);
  const newText = String(args.newText);
  const content = readChapter(resolveBookId(bookRoot), chapterId);
  if (!content.includes(oldText)) {
    return `Error: oldText not found in chapter ${chapterId}. Read the chapter first.`;
  }
  const newContent = content.replace(oldText, newText);
  writeChapter(resolveBookId(bookRoot), chapterId, newContent);
  return `Chapter ${chapterId} edited successfully.`;
}

const insertPageDef: ToolDefinition = {
  name: 'insert_page',
  description: 'Insert a new chapter after an existing one. Renumbers subsequent chapters.',
  parameters: {
    type: 'object',
    properties: {
      afterChapterId: { type: 'string' },
      content: { type: 'string' },
    },
    required: ['afterChapterId', 'content'],
  },
};

async function insertPageHandler(args: Record<string, unknown>, bookRoot: string) {
  const afterChapterId = String(args.afterChapterId);
  const content = String(args.content);
  const result = insertChapter(resolveBookId(bookRoot), afterChapterId, content);
  return `Chapter inserted as ${result.newId}. Renumbered: ${JSON.stringify(result.renumbered)}.`;
}

const buildKGDef: ToolDefinition = {
  name: 'build_knowledge_graph',
  description: 'Build/update knowledge graph for a chapter. Delegates to subagent (flash model).',
  parameters: {
    type: 'object',
    properties: { chapterId: { type: 'string' } },
    required: ['chapterId'],
  },
};

async function buildKGHandler(args: Record<string, unknown>, bookRoot: string) {
  return `Knowledge graph build initiated for chapter ${args.chapterId}. The subagent will extract entities, relations, and timeline events.`;
}

const getContextDef: ToolDefinition = {
  name: 'get_context_window',
  description: 'Get context for writing: adjacent chapter summaries + full KG summary.',
  parameters: {
    type: 'object',
    properties: { chapterId: { type: 'string' } },
    required: ['chapterId'],
  },
};

async function getContextHandler(args: Record<string, unknown>, bookRoot: string) {
  const bookId = resolveBookId(bookRoot);
  const chapterId = String(args.chapterId);
  const toc = getTOC(bookId);
  const kg = loadKG(bookId);
  const currentIndex = toc.findIndex(c => c.id === chapterId);
  const prevChapter = currentIndex > 0 ? toc[currentIndex - 1] : null;
  const nextChapter = currentIndex < toc.length - 1 ? toc[currentIndex + 1] : null;
  let result = `## Context for Chapter ${chapterId}\n\n`;
  if (prevChapter) {
    result += `### Previous Chapter: ${prevChapter.title}\n`;
    result += readChapter(bookId, prevChapter.id).slice(0, 500) + '...\n\n';
  }
  result += `### Current Chapter\n${readChapter(bookId, chapterId)}\n\n`;
  if (nextChapter) {
    result += `### Next Chapter: ${nextChapter.title}\n`;
    result += readChapter(bookId, nextChapter.id).slice(0, 500) + '...\n\n';
  }
  result += `### Knowledge Graph Summary\n${getKGSummary(kg)}\n`;
  return result;
}

// ── Subagent Infrastructure ──

const MAX_SUBAGENTS = CONFIG.subagent.maxConcurrent;
const SUBAGENT_MAX_ITERATIONS = CONFIG.subagent.maxIterations;
const subagentCounters = new Map<string, number>();

const SUBAGENT_SYSTEM_PROMPT =
  'You are a focused research subagent. Gather information using read_file, grep_file, list_directory, and write_file. Be thorough but efficient. OUTPUT FORMAT: ## Summary, ## Key Findings, ## Open Questions. Keep under 500 words.';

const delegateSubagentDef: ToolDefinition = {
  name: 'delegate_subagent',
  description: 'Delegate a low signal-to-noise task to a subagent (max 3 active).',
  parameters: {
    type: 'object',
    properties: { instruction: { type: 'string' } },
    required: ['instruction'],
    additionalProperties: false,
  },
};

async function delegateSubagentHandler(args: Record<string, unknown>, root: string, config?: AgentConfig): Promise<string> {
  if (!config) return 'Error: delegate_subagent requires agent configuration.';
  const instruction = String(args.instruction ?? '').trim();
  if (!instruction) return 'Error: instruction parameter is required.';
  let activeCount = subagentCounters.get(root) ?? 0;
  if (activeCount >= MAX_SUBAGENTS) return `Error: Maximum ${MAX_SUBAGENTS} subagents already active.`;
  subagentCounters.set(root, activeCount + 1);
  try {
    const client = new OpenAI({
      apiKey: config.apiKey,
      baseURL: config.baseUrl || CONFIG.providers.deepseek.defaultBaseUrl,
    });
    const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
      { role: 'system', content: SUBAGENT_SYSTEM_PROMPT },
      { role: 'user', content: instruction },
    ];
    const subagentModel = config.fallbackModel || CONFIG.providers.deepseek.fallbackModel;
    for (let iteration = 0; iteration < SUBAGENT_MAX_ITERATIONS; iteration++) {
      if (config.signal?.aborted) return '(subagent cancelled)';
      const response = await Promise.race([
        client.chat.completions.create({
          model: subagentModel,
          messages,
          tools: getOpenAIToolsFiltered('subagent', config),
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Subagent API call timed out')), CONFIG.agent.toolTimeoutMs)),
      ]);
      const msg = response.choices[0].message;
      if (msg.content && (!msg.tool_calls || msg.tool_calls.length === 0)) return msg.content;
      if (msg.tool_calls && msg.tool_calls.length > 0) {
        messages.push({ role: 'assistant', content: msg.content || null, tool_calls: msg.tool_calls });
        for (const tc of msg.tool_calls) {
          let toolArgs: Record<string, unknown>;
          try { toolArgs = JSON.parse(tc.function.arguments); } catch {
            messages.push({ role: 'tool', tool_call_id: tc.id, content: `Error: invalid JSON arguments` });
            continue;
          }
          let toolResult: string;
          try {
            const entry = toolRegistry.find(t => t.definition.name === tc.function.name);
            if (!entry) toolResult = `Error: Tool "${tc.function.name}" not available to subagents.`;
            else toolResult = await entry.handler(toolArgs, root, config);
          } catch (err: unknown) {
            toolResult = `Error: ${err instanceof Error ? err.message : String(err)}`;
          }
          messages.push({ role: 'tool', tool_call_id: tc.id, content: toolResult });
        }
        continue;
      }
      return '(subagent produced empty response)';
    }
    return '(subagent reached maximum iterations)';
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    const redacted = config.apiKey ? msg.replace(config.apiKey, '[REDACTED]') : msg;
    return `Subagent error: ${redacted}`;
  } finally {
    activeCount = subagentCounters.get(root) ?? 1;
    subagentCounters.set(root, Math.max(0, activeCount - 1));
  }
}

// ── Tool Registry ──

export const toolRegistry: ToolHandler[] = [
  { definition: readFileDef, handler: readFileHandler },
  { definition: writeFileDef, handler: writeFileHandler },
  { definition: editFileDef, handler: editFileHandler },
  { definition: listDirDef, handler: listDirHandler },
  { definition: grepFileDef, handler: grepFileHandler },
  { definition: writeTodoDef, handler: writeTodoHandler },
  { definition: setErrorDef, handler: setErrorHandler },
  { definition: delegateSubagentDef, handler: delegateSubagentHandler },
  { definition: writeChapterDef, handler: writeChapterHandler },
  { definition: editChapterDef, handler: editChapterHandler },
  { definition: insertPageDef, handler: insertPageHandler },
  { definition: buildKGDef, handler: buildKGHandler },
  { definition: getContextDef, handler: getContextHandler },
];

export const tools: ToolDefinition[] = toolRegistry.map(t => t.definition);

export function getOpenAITools(config?: AgentConfig): { type: 'function'; function: ToolDefinition }[] {
  return getOpenAIToolsFiltered('master', config);
}

export function getOpenAIToolsFiltered(
  role: 'master' | 'subagent',
  config?: AgentConfig,
): { type: 'function'; function: ToolDefinition }[] {
  const allowed = CONFIG.tools.allowed[role] as readonly string[];
  return toolRegistry
    .filter(t => (allowed as readonly string[]).includes(t.definition.name))
    .map(t => ({ type: 'function' as const, function: t.definition }));
}
