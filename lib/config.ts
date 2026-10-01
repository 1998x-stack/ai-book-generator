export const CONFIG = {
  agent: {
    maxIterations: 10,
    toolTimeoutMs: 30_000,
    maxPromptLength: 30_000,
    maxMessageLength: 50_000,
  },
  subagent: {
    maxConcurrent: 3,
    maxIterations: 5,
  },
  tools: {
    readFileDefaultLimit: 2000,
    allowed: {
      master: [
        'read_file', 'write_file', 'edit_file', 'list_directory',
        'grep_file', 'write_chapter', 'edit_chapter', 'insert_page',
        'build_knowledge_graph', 'get_context_window', 'write_todo',
        'set_error', 'delegate_subagent',
      ],
      subagent: ['read_file', 'write_file', 'grep_file', 'list_directory'],
    },
  },
  providers: {
    allowed: Object.freeze(new Set(['deepseek'])),
    deepseek: {
      defaultBaseUrl: 'https://api.deepseek.com',
      defaultModel: 'deepseek-v4-pro',
      fallbackModel: 'deepseek-v4-flash',
    },
  },
  book: {
    maxChapters: 100,
    pageSize: { width: 700, height: 900 },
    maxActiveSessions: 100,
    staleCleanupMs: 3_600_000,
  },
  validation: {
    uuidPattern: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  },
} as const;
