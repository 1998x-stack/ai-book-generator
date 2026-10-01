# AI Book Studio — System Design Spec

**Date**: 2026-05-26
**Status**: Draft — awaiting user approval
**Scope**: Greenfield project at `~/Desktop/ai-book-generator`

## 1. Overview

AI Book Studio is a book-writing system where users chat with an LLM agent (left panel) to generate and refine a book rendered with page-flip animation (right panel). It adapts the proven agent pipeline from [ai-game](https://github.com/1998x-stack/ai-game) and adds book-specific tooling: chapter management, knowledge graph extraction, and text selection-based refinement.

### 1.1 Key Features

| Feature | Description |
|---|---|
| Split-panel chat + book viewer | Left: chat with agent. Right: paginated book with page-flip animation |
| Table of contents navigation | Slide-out TOC drawer with chapter jump |
| Insert page after chapter | Agent inserts new content between existing chapters |
| Text selection → refine | Select text in book → auto-populates chat as reference → agent edits in-place |
| `/new` session memory | Archives conversation, starts fresh session on same book. Book files persist |
| Knowledge graph per chapter | Flash-model subagent extracts entities, relations, timeline. D3.js force-graph visualization |
| Context-aware chapter generation | Agent uses adjacent chapter summaries + full knowledge graph to write new chapters |

### 1.2 Design Decisions Summary

| # | Decision | Rationale |
|---|---|---|
| 1 | Markdown + custom frontmatter book format | General-purpose (technical + fiction), parseable, git-friendly |
| 2 | Medium-depth knowledge graph (entities + relations + timeline) | Sufficient context for coherent chapter generation without over-engineering |
| 3 | `/new` = new conversation session, book files retained | Session is disposable; book is permanent |
| 4 | Web-based pagination with page-flip effect (CSS 3D) | No iframe needed; native DOM enables text selection |
| 5 | DeepSeek: pro (main agent) + flash (subagent) | Direct reuse of ai-game's DeepSeekAgent pipeline |
| 6 | Tab switch: Book Viewer | Knowledge Graph on right panel | Clean separation of concerns |
| 7 | Selected text auto-populates chat as quoted reference | Minimal friction refinement workflow |
| 8 | Hybrid architecture: ai-game agent backend + native React book frontend | Best of both — proven agent code + modern book UI |

## 2. Book Lifecycle

### 2.1 Implicit Book Creation

Books are created implicitly—there is no separate "create book" step. The first `write_chapter` call auto-creates the book directory structure.

```
User: "写一本关于唐朝历史的书"
  →
Agent: calls write_todo(tasks=[...chapter plans...])
       calls write_chapter(chapterTitle="第一章·大唐起源", ...)
         → /books/{new-uuid}/ is auto-created
         → metadata.json written: { title: "唐朝历史", ... }
         → chapters/01.md written
       calls build_knowledge_graph for ch01
       calls write_chapter for ch02, ch03, ...
```

**Auto-creation rules**:
- If `books/{bookId}/` doesn't exist, `write_chapter` creates it before writing
- `bookId` is derived from the current session context (generated on first chat message if no book exists)
- Book title is extracted from the first chapter's frontmatter or the user's initial request
- No API endpoint needed—creation is a side effect of the first write

### 2.2 Book States

| State | Meaning |
|---|---|
| Empty | Book ID exists (from URL/session), but no chapters yet. Viewer shows placeholder. |
| Drafting | At least one chapter exists. Active writing/editing in progress. |
| Complete | User marks book as complete. Optional; mainly cosmetic. |

### 2.3 Book URL Routing

```
/?book={bookId}&session={sessionId}
  → Load book + restore session

/?book={bookId}
  → Load book, create new session (auto-generate UUID)

/ (no params)
  → Show empty state: "Start writing a book..."
  → First chat message creates book + session
```

## 3. Architecture

### 3.1 Three-Layer System

```
┌─────────────────────────────────────────────────────────────────┐
│                    AI Book Studio                                │
├──────────────┬──────────────────┬────────────────────────────────┤
│  左: 聊天面板   │   右: 书架/图谱(tab) │                              │
│  ChatPanel    │  BookViewer | KG   │                              │
│  (React)      │  (React + D3.js)   │                              │
│              │  ← 文本选中互通 →    │                              │
├──────────────┴──────────────────┴────────────────────────────────┤
│                     Agent Pipeline (adapted from ai-game)         │
│  DeepSeekAgent → Tool Registry → Subagent → SSE Streaming        │
│  Tools: write_chapter, edit_chapter, build_knowledge_graph, ...   │
├──────────────────────────────────────────────────────────────────┤
│                       Persistence Layer                           │
│  books/{bookId}/           sessions/{sessionId}.jsonl              │
│  ├── chapters/*.md         (conversation history per session)      │
│  ├── knowledge-graph.json                                         │
│  └── metadata.json                                               │
└──────────────────────────────────────────────────────────────────┘
```

### 3.2 Data Model

```
Book (1) ──has── (N) Chapter
Book (1) ──has── (1) KnowledgeGraph
Book (1) ──has── (N) Session

Chapter {
  id: string              // e.g. "ch01"
  order: number           // chapter order in book
  title: string
  filePath: string        // "chapters/01.md"
  summary: string         // generated by subagent after writing
  wordCount: number
}

KnowledgeGraph {
  bookId: string
  version: number         // incremented on each update
  entities: Entity[]
  relations: Relation[]
  timeline: TimelineEvent[]
}

Entity {
  id: string              // "ent_01"
  type: "character" | "location" | "concept" | "event" | "organization" | "item"
  name: string
  aliases: string[]
  properties: Record<string, string>
  firstMentionedIn: string  // chapterId
  mentionedIn: string[]     // all chapters where entity appears
}

Relation {
  from: string            // entity id
  to: string              // entity id
  type: string            // "lives_in", "knows", "creates", "opposes", "leads_to", "part_of"
  description: string
  evidenceChapter: string
}

TimelineEvent {
  chapterId: string
  order: number
  events: string[]        // natural language event descriptions
}

Session {
  id: string              // UUID
  bookId: string
  jsonlPath: string       // "books/{bookId}/sessions/{id}.jsonl"
  createdAt: Date
}

Book {
  id: string              // UUID
  metadata: {
    title: string
    description?: string
    author?: string
    createdAt: Date
  }
  state: {
    chapterCount: number
    lastEditedChapter: string
    lastEditedAt: Date
    kgEntityCount: number
    kgRelationCount: number
  }
}
```

### 3.3 Directory Layout

```
ai-book-generator/
├── app/                          # Next.js App Router
│   ├── page.tsx                  # Dynamic import wrapper (SSR disabled)
│   ├── HomeContent.tsx           # Main three-panel layout + state
│   ├── layout.tsx                # Root layout
│   ├── globals.css               # Tailwind + custom styles
│   └── api/
│       ├── chat/route.ts         # Agent chat (POST, SSE streaming)
│       ├── book/[id]/route.ts    # Book CRUD (GET/PUT/DELETE)
│       ├── book/[id]/content/route.ts  # Full book content (GET)
│       ├── book/[id]/chapters/route.ts # Chapter list + create (GET/POST)
│       ├── book/[id]/kg/route.ts       # Knowledge graph (GET)
│       └── session/[id]/route.ts       # Session history (GET)
├── components/
│   ├── ChatPanel.tsx             # Chat interface + markdown renderer
│   ├── BookViewer.tsx            # Paginated book with page-flip
│   ├── PageRenderer.tsx          # Single page: markdown → HTML
│   ├── TOCDrawer.tsx             # Slide-out table of contents
│   ├── KnowledgeGraph.tsx        # D3.js force-directed graph
│   ├── KnowledgeGraphPanel.tsx   # KG container with toolbar/filters
│   └── SettingsModal.tsx         # API key + model configuration
├── lib/
│   ├── agent/                    # ADAPTED from ai-game
│   │   ├── types.ts              # AgentSession, StreamEvent, etc.
│   │   ├── tools.ts              # Tool registry (book-specific tools)
│   │   ├── deepseek.ts           # DeepSeekAgent (minimal changes)
│   │   ├── factory.ts            # Provider factory
│   │   └── index.ts              # Barrel export
│   ├── book/
│   │   ├── manager.ts            # Book CRUD, chapter management
│   │   ├── kg-engine.ts          # Knowledge graph build/merge logic
│   │   └── state.ts              # Book state snapshot generation
│   ├── pagination/
│   │   └── engine.ts             # Markdown → paged HTML algorithm
│   ├── config.ts                 # Centralized configuration
│   ├── session-store.ts          # ADAPTED from ai-game
│   └── markdown.ts               # Markdown parser (unified/remark)
├── books/                        # gitignored — book storage
│   └── {bookId}/
│       ├── metadata.json
│       ├── chapters/
│       │   ├── 01.md
│       │   └── ...
│       ├── knowledge-graph.json
│       ├── book-state.json
│       └── sessions/
│           └── {sessionId}.jsonl
├── workspace/                    # Agent system instructions (like ai-game scaffold)
│   ├── agent.md                  # Agent system prompt
│   └── docs/
│       ├── writing-guide.md      # Writing patterns and best practices
│       └── kg-guide.md           # Knowledge graph extraction guide
├── docs/
│   └── superpowers/specs/        # Design specs (this file)
├── package.json
├── tsconfig.json
├── tailwind.config.ts
└── next.config.js
```

### 3.4 Tech Stack

| Layer | Technology | Notes |
|---|---|---|
| Framework | Next.js 14 (App Router) | Same as ai-game |
| Language | TypeScript 5.4 | Same as ai-game |
| Styling | Tailwind CSS 3.4 | Same as ai-game |
| State (frontend) | zustand | Lightweight, for viewer state + selection |
| Agent SDK | DeepSeek API (OpenAI-compatible) | Reuse ai-game's DeepSeekAgent |
| Markdown | unified + remark + remark-frontmatter | Parse frontmatter + AST |
| Knowledge Graph Viz | D3.js v7 (force simulation) | Force-directed graph |
| Page Flip | CSS 3D transforms | perspective + rotateY |

## 4. Agent Pipeline & Tools

### 4.1 Modules Reused from ai-game (Zero Changes)

| Module | File | Purpose |
|---|---|---|
| DeepSeekAgent | `lib/agent/deepseek.ts` | Agent loop, tool execution, streaming, fallback, reasoning_content preservation |
| Agent types | `lib/agent/types.ts` | AgentSession, StreamEvent, AgentMessage, etc. |
| Provider Factory | `lib/agent/factory.ts` | createAgent() switch |
| Session Store | `lib/session-store.ts` | JSONL read/write, in-memory agentSessions Map |
| Config | `lib/config.ts` | Centralized constants (values adjusted for book domain) |
| Subagent infra | `lib/agent/tools.ts` (subagent portion) | Flash model + tool filtering + concurrency limit |

### 4.2 Tool Registry (Book-Specific)

#### Retained from ai-game (unchanged)

| Tool | Purpose |
|---|---|
| `read_file` | Read chapter markdown, KG JSON, metadata |
| `write_file` | Create new chapter files |
| `edit_file` | Precise text replacement in chapters |
| `list_directory` | Browse chapters/ directory |
| `grep_file` | Search keywords across chapters |
| `write_todo` | Write book writing plan to todo.md |

#### Removed (ai-game specific)

- `build_game` → replaced by book-native rendering (no build step)
- `game_runtime` → not applicable
- `git_log/git_diff/git_status` → removed (optional: could add book version history later)
- `github_push` → removed (optional: could add book publishing later)

#### New Book-Specific Tools

| Tool | Description | Parameters |
|---|---|---|
| `write_chapter` | Create new chapter file. Updates metadata.json TOC. | `chapterTitle`, `order`, `content` (markdown) |
| `edit_chapter` | Replace text in a specific chapter. Used for selected-text refinement. | `chapterId`, `oldText`, `newText` |
| `insert_page` | Insert new chapter between existing ones. Auto-renumbers subsequent chapters AND updates KG entity references. See §4.2.1 for renumbering strategy. | `afterChapterId`, `content` |
| `build_knowledge_graph` | Extract entities/relations/timeline from chapter via subagent. Incremental merge into KG JSON. | `chapterId` |
| `get_context_window` | Return adjacent chapter summaries + full KG summary. Used before writing new content. | `chapterId` |

#### 4.2.1 `insert_page` Renumbering Strategy

When inserting after chapter N:
1. New chapter gets file `chapters/{N+1}.md` (temporary placeholder name)
2. All files from `chapters/{N+1}.md` through `chapters/{M}.md` are renamed to `{N+2}` through `{M+1}`
3. Each renamed file's frontmatter `order` field is updated
4. KG `mentionedIn` array is scanned: any reference to renumbered chapters is updated
5. `metadata.json` TOC is regenerated

Chapter IDs (used in KG) are derived from the filename: `ch03` → `chapters/03.md`.
This means chapter IDs ARE the file numbers—renumbering is a filesystem operation + KG search-replace.

**Risk**: Renumbering is destructive. If the agent or user references "ch03" in conversation and it gets renumbered to "ch04", there's a mismatch. Mitigation: the `insert_page` handler returns both old and new chapter IDs, and the agent is instructed to use the returned IDs going forward.

### 4.3 Subagent (Flash Model) Role

```
Main Agent (pro model)
  ├── User intent understanding, writing task planning
  ├── write_chapter / edit_chapter / insert_page
  ├── build_knowledge_graph (delegates to subagent)
  ├── get_context_window
  └── write_todo

Subagent (flash model, max 5 iterations, max 3 concurrent)
  └── build_knowledge_graph trigger
      ├── Read chapter markdown
      ├── Read existing knowledge-graph.json
      ├── Extract: entities (character/location/concept/...)
      ├── Extract: relations (lives_in/knows/creates/...)
      ├── Extract: timeline events
      ├── Diff against existing KG (NEW vs UPDATED)
      └── Write incremental update to knowledge-graph.json
```

### 4.4 Agent System Prompt Structure

```
You are an expert book writing assistant.

## Book Context
- Current book: {title}
- Chapters written: {count}
- Latest chapter: {title} (summary)

## Available Tools
write_chapter, edit_chapter, insert_page,
build_knowledge_graph, get_context_window, write_todo,
read_file, write_file, edit_file, list_directory, grep_file

## Writing Rules
- Every chapter MUST have frontmatter: title, summary, tags
- After writing a chapter, ALWAYS call build_knowledge_graph
- Before writing new content, call get_context_window for context
- When user selects text for refinement, use edit_chapter for in-place changes
- Keep chapters atomic: one clear topic/concept per chapter
- Knowledge graph consistency: every entity in text MUST appear in KG
- Use edit_file for precise changes; write_file only for new files

## /new Behavior
When user types /new: STOP. New session will be created. Book files persist.
```

### 4.5 SSE Stream Events

```typescript
// Extended from ai-game's StreamEvent:
type StreamEvent =
  | { type: 'message'; content: string }
  | { type: 'reasoning'; content: string }
  | { type: 'tool_call'; name: string; arguments: Record<string, unknown> }
  | { type: 'tool_result'; name: string; result: string; error?: string }
  | { type: 'error'; message: string }
  | { type: 'done' }
  | { type: 'todo_update'; tasks: Task[]; done: number; pending: number; next?: string }
  // New book-specific events:
  | { type: 'kg_update'; entities: number; relations: number }
  | { type: 'chapter_written'; chapterId: string; title: string }
  | { type: 'toc_update'; chapters: ChapterMeta[] }
  | { type: 'edit_applied'; chapterId: string }    // text selection edit completed
```

## 5. Book Viewer & Pagination

### 5.1 Component Structure

```
BookViewer (container)
├── Toolbar
│   ├── Book title
│   ├── TOC button (opens TOCDrawer)
│   ├── Page indicator: "Page 3/12"
│   └── Fullscreen button
├── PageContainer (page-flip area)
│   ├── LeftPage (even pages)
│   └── RightPage (odd pages)
└── TOCDrawer (slide-out panel)
    └── Chapter list → click to jump
```

### 5.2 Rendering Pipeline

```
chapters/*.md → fetch('/api/book/{id}/content?chapters=...') → unified/remark AST parse
  → pagination engine (hidden measurement container)
  → Page[] = [{ pageNum, chapterId, htmlFragment }]
  → render current page ± 1 neighbor (3 pages in DOM)
  → lazy load others on navigation
```

### 5.2.1 Reactive Refresh After Agent Edits

When the agent edits a chapter (via `edit_chapter` or `write_chapter`), the BookViewer must re-render. Two triggers:

1. **SSE-driven refresh**: Chat route emits `{ type: 'edit_applied', chapterId: 'ch02' }` after any edit tool result. HomeContent forwards this to BookViewer, which refetches only the affected chapter's content and regenerates pages.

2. **Polling fallback**: BookViewer polls `/api/book/{id}/state` every 5 seconds for a `lastEditedAt` timestamp. If changed since last render, triggers a re-fetch. This handles edge cases where SSE connection drops.

**Refresh strategy**: Only re-fetch the edited chapter (not the whole book). Repaginate from the edited chapter onward (subsequent chapters may shift pages). Preserve user's current page position when possible—if the edit was on page 5 and user is on page 3, don't jump.

### 5.3 Pagination Algorithm

1. Create hidden measurement container matching page dimensions (e.g., 700×900px)
2. Feed markdown block elements (p, h1-h6, pre, ul, ol) one by one
3. On overflow: split at word/character boundary; remainder → next page
4. Chapter start → force page break
5. `<pre>` code blocks: avoid splitting; if exceeds page height, split at blank lines
6. Record per-page: `{ pageNum, startOffset, endOffset, chapterId }`

### 5.4 Page-Flip Animation

```css
.book-container {
  perspective: 1500px;
  perspective-origin: left center;
}
.page {
  position: absolute;
  transform-origin: left center;
  transition: transform 0.6s ease;
  backface-visibility: hidden;
}
.page.turning { transform: rotateY(-180deg); }
.page.flipped { transform: rotateY(-180deg); }
```

**Interaction**: click edge buttons, keyboard ← →, touch swipe, TOC click-to-jump.

### 5.5 State Management (zustand)

```typescript
interface BookViewerState {
  chapters: Chapter[];
  pages: Page[];
  currentPageIndex: number;
  tocOpen: boolean;
  selectedText: string | null;
  selectionContext: SelectionContext | null;
  // Actions
  goToPage(index: number): void;
  goToChapter(chapterId: string): void;
  nextPage(): void;
  prevPage(): void;
  selectText(context: SelectionContext): void;
  clearSelection(): void;
}
```

### 5.6 Edge Cases

### 5.6.1 Large Book Handling

For books with many chapters (50+), loading all markdown client-side is infeasible. 
The pagination engine operates on **demand-loaded content**:

- Client requests `/api/book/{id}/content?chapters=ch01,ch02,ch03` (chunked, by chapter proximity)
- Server returns concatenated markdown for only the requested chapters
- Pagination engine processes this subset to generate pages
- When user navigates beyond current chunk, next chunk is fetched
- The zustand store maintains a chapter window (current chapter ± 2 neighbors)

This prevents loading 100+ chapters into client memory while keeping navigation smooth.

### 5.6.2 Other Edge Cases

- **Code blocks**: Split only at blank lines, not mid-line
- **Images**: Scale to fit page; preserve aspect ratio
- **Chinese text**: `word-break: break-all` + `text-align: justify`
- **Frontmatter**: Not rendered in book view (only in metadata)

## 6. Knowledge Graph Engine

### 6.1 Data Format

```json
{
  "bookId": "uuid",
  "version": 3,
  "lastUpdated": "2026-05-26T10:00:00Z",
  "entities": [
    {
      "id": "ent_01",
      "type": "character",
      "name": "张三",
      "aliases": ["张老三"],
      "properties": { "role": "主角" },
      "firstMentionedIn": "ch01",
      "mentionedIn": ["ch01", "ch02"]
    }
  ],
  "relations": [
    {
      "from": "ent_01",
      "to": "ent_02",
      "type": "lives_in",
      "description": "张三居住在长安城",
      "evidenceChapter": "ch01"
    }
  ],
  "timeline": [
    {
      "chapterId": "ch01",
      "order": 1,
      "events": ["张三到达长安", "遇见李四"]
    }
  ]
}
```

### 6.2 Subagent Extraction Prompt

```
You are a knowledge graph extractor. Analyze the chapter and output structured JSON.

## Chapter Content
{chapterContent}

## Existing KG (for comparison, avoid duplicates)
{existingKG}

## Output Format (strict JSON)
{
  "newEntities": [
    { "type": "character|location|concept|...",
      "name": "entity name", "properties": {}, "aliases": [] }
  ],
  "newRelations": [
    { "from": "EntityA", "to": "EntityB",
      "type": "relation_type", "description": "description" }
  ],
  "timelineEvents": [
    { "event": "event description", "chapterId": "current" }
  ],
  "updatedEntities": [
    { "name": "existing entity", "newAlias": "...", "newProperty": {} }
  ]
}

## Rules
- Only extract NEW entities/relations; don't duplicate existing
- Entity types: character, location, concept, event, organization, item
- Relation types: lives_in, knows, creates, opposes, leads_to, part_of, located_in, belongs_to
- At least 1 property per entity
```

### 6.2.1 Book-Type-Aware Extraction

The subagent adapts entity types based on the book's genre (detected from `metadata.json` or inferred from content):

| Book Type | Primary Entity Types | Example Entities |
|---|---|---|
| Fiction/Novel | character, location, event, organization, item | 张三, 长安城, 玄武门之变 |
| Technical/Tutorial | concept, technology, api, pattern, tool | 闭包, React Hooks, 工厂模式, Webpack |
| History/Biography | person, location, event, era, document | 李世民, 长安, 贞观之治, 唐书 |
| Philosophy/Essay | concept, school, thinker, argument, work | 存在主义, 儒家, 孔子, 论语 |

The `build_knowledge_graph` handler reads `metadata.json` for a `genre` field. If present, the subagent prompt is customized with genre-appropriate entity types. If absent, the agent infers genre from the first chapter's content and writes it to metadata.

**Edge case**: Mixed-genre books (e.g., historical fiction) use the union of relevant entity types.

### 6.3 Incremental Update Strategy

- Chapter edit → mark chapter as "KG-dirty" (noted in book-state.json)
- Next `build_knowledge_graph` call only reprocesses dirty chapters
- Merge: new entities/relations appended; existing entity mentions updated; entities NOT removed (may appear later)
- Version number incremented on each successful merge

### 6.4 Frontend Visualization (D3.js)

**Interaction**:
- D3.js `forceSimulation` with `forceLink`, `forceManyBody`, `forceCenter`
- Node shape/color by entity type (circle=character, square=location, diamond=concept)
- Edge color by relation type
- Drag nodes, zoom/pan, hover highlight connected nodes, click → detail panel
- Filter toolbar: type dropdown, text search
- Timeline bar at bottom: click event → jump to chapter in book viewer
- Cross-panel sync: book viewer chapter change → KG highlights entities from that chapter

### 6.5 Scale Handling (Large Graphs)

When the knowledge graph exceeds ~50 entities, force simulation becomes cluttered.
Progressive disclosure strategy:

1. **Default view**: Show only entities from the currently active chapter and their direct neighbors (± 1 hop). This keeps the graph focused and readable.
2. **Expand on demand**: Click any node → "Show connections" expands to ± 1 hop from that node.
3. **Cluster by chapter**: Optional "by chapter" view groups entities by the chapter they first appeared in, collapsing each chapter into a cluster bubble.
4. **Full graph mode**: Available via toggle but with a warning label when entity count > 50: "Large graph — may be slow to render."
5. **Search-first**: The search bar filters entities in real-time; for large graphs, users are expected to search rather than visually scan.

This means the visualization is NOT a single all-entities view by default—it's context-sensitive to the active chapter.

## 7. Session Management & `/new` Command

### 7.1 Book-Session Separation

```
books/{bookId}/
├── metadata.json              # Permanent
├── chapters/                  # Permanent
├── knowledge-graph.json       # Permanent
├── book-state.json            # Snapshot, updated on each edit
└── sessions/
    ├── ses_20260525_1430.jsonl # Archived session
    ├── ses_20260526_1015.jsonl # Archived session
    └── current.jsonl          # Active session
```

### 7.2 `/new` Lifecycle

```
User sends "/new"
  →
1. Archive current session:
   mv sessions/current.jsonl → sessions/ses_{timestamp}.jsonl
2. Clear in-memory agent:
   agentSessions.delete(sessionId)
3. Generate new session UUID
4. Create new agent instance
5. Inject Book State Summary into system prompt (see 6.3)
6. Frontend updates:
   - URL: ?book={bookId}&session={newSessionId}
   - Chat panel: cleared, shows system message
   - Book viewer: unchanged
   - Knowledge graph: unchanged
```

### 7.3 Book State Summary (Agent Re-Orientation)

Injected into system prompt when new session starts on existing book:

```
=== Book State Summary ===
Title: 《{title}》
Description: {description}

--- Table of Contents ---
1. Chapter 1 Title (1234 words) — Summary: ...
2. Chapter 2 Title (2345 words) — Summary: ...
...

--- Knowledge Graph Summary ---
Entities: 12 total
  Characters: 张三, 李四, 王五
  Locations: 长安城, 洛阳
  Concepts: 区块链共识机制, ...
Relations: 18 total
Timeline: 3 chapter events

--- Last Edit ---
Chapter: ch03
Time: 2026-05-26 14:30

--- Instructions ---
You are continuing this book. Read recent chapters and the KG
before writing. Do NOT restart from scratch.
```

### 7.4 `/new` Trigger Methods

1. Type `/new` in chat input (command-line style)
2. Click "New Conversation" button in toolbar
3. Both show confirmation dialog:

```
⚠️ Start new conversation?
Current conversation will be archived. Book content is unaffected.
The new agent will read the book state to orient itself.

[Cancel] [Confirm New Conversation]
```

## 8. Text Selection & Refinement Flow

### 8.1 End-to-End Flow

```
1. User selects text in BookViewer
2. Floating button appears: "💬 Send to Chat"
3. User clicks button → selected text auto-populates chat input as quoted reference
4. User types refinement instruction (e.g., "make this more concise")
5. Message sent to agent as [EDIT_REQUEST] formatted message
6. Agent calls edit_chapter tool with oldText + newText
7. File updated on disk → SSE event → BookViewer refreshes current page
8. Modified text briefly highlighted (feedback animation)
```

### 8.2 DOM Selection → Source Offset Mapping

Each rendered block element carries data attributes:

```html
<div data-chapter-id="ch02"
     data-block-index="3"
     data-offset-start="247">
  This is the rendered paragraph content...
</div>
```

Selection resolution:

```typescript
function resolveSelection(sel: Selection): SelectionContext {
  return {
    chapterId: startEl.dataset.chapterId,
    startBlockIndex: parseInt(startEl.dataset.blockIndex),
    endBlockIndex: parseInt(endEl.dataset.blockIndex),
    sourceOffsetStart: parseInt(startEl.dataset.offsetStart),
    sourceOffsetEnd: parseInt(endEl.dataset.offsetEnd) + endEl.textContent.length,
    selectedText: sel.toString()
  };
}
```

### 8.3 Chat Input Display

When selected text is sent to chat:

```
┌─────────────────────────────────────────────┐
│ 📖 From "Chapter 2 • Chang'an Wind"         │
│ ┌─────────────────────────────────────────┐ │
│ │ "张三踏入长安城门的那一刻，满目皆是繁华。  │ │
│ │  街上车水马龙..."                        │ │
│ └─────────────────────────────────────────┘ │
│                                             │
│ [Type your refinement instruction...]       │
│                                    [✕ Clear]│
│                                    [📤 Send] │
└─────────────────────────────────────────────┘
```

### 8.4 Agent Message Format

```
[EDIT_REQUEST]
chapter: ch02
source_text: |-
  张三踏入长安城门的那一刻，满目皆是繁华。
  街上车水马龙，商铺林立...
instruction: |-
  这段描写太平淡，增加一些感官细节——声音、气味、温度
[/EDIT_REQUEST]
```

### 8.5 edit_chapter Tool Implementation

```typescript
async function editChapterHandler(args: {
  chapterId: string;
  oldText: string;
  newText: string;
}, bookRoot: string): Promise<string> {
  const chapterPath = path.join(bookRoot, 'chapters', `${args.chapterId}.md`);
  const content = fs.readFileSync(chapterPath, 'utf-8');

  if (!content.includes(args.oldText)) {
    return `Error: oldText not found in chapter ${args.chapterId}.
      Read the file with read_file to verify the exact text.`;
  }

  // Replace first occurrence (selected text is typically unique)
  const newContent = content.replace(args.oldText, args.newText);
  fs.writeFileSync(chapterPath, newContent, 'utf-8');

  // Mark chapter as KG-dirty
  markChapterDirty(bookRoot, args.chapterId);

  return `Chapter ${args.chapterId} edited successfully.`;
}
```

### 8.6 Edge Cases

| Case | Handling |
|---|---|
| Cross-chapter selection | Blocked — selection bounded by chapter container |
| Non-unique text match | Agent extends oldText with surrounding context |
| Selection cleared (click elsewhere) | Floating button dismissed |
| Selection made during /new | Lost (new session); book content unaffected |
| KG becomes stale after edit | Chapter marked "KG-dirty"; user prompted to refresh |
| Code block selection | Allowed; edit_chapter works the same way |

## 9. Configuration

```typescript
// lib/config.ts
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
    allowed: new Set(['deepseek']),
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
```

## 10. Implementation Phases (High-Level)

| Phase | Scope | Dependencies |
|---|---|---|
| 1. Foundation | Next.js project setup, Tailwind, config, app shell | None |
| 2. Agent Pipeline | Port ai-game agent code, define book tools, chat API route | Phase 1 |
| 3. Book Viewer | Markdown parser, pagination engine, page-flip UI, TOC | Phase 1 |
| 4. Knowledge Graph | Subagent extraction, KG JSON format, D3.js visualization | Phase 2, 3 |
| 5. Session /new | Session archive, Book State Summary injection, /new UI | Phase 2 |
| 6. Text Selection | Selection mapping, chat reference, edit_chapter + feedback | Phase 3, 4 |
| 7. Polish | Error handling, mobile responsiveness, performance optimization | All |

## 11. Open Questions & Future Considerations

- **Book version history**: Could add git-based versioning per book (like ai-game's git integration)
- **Multi-author collaboration**: Multiple sessions on same book (deferred)
- **Book export**: Export to PDF, EPUB, DOCX (deferred)
- **OS-level isolation**: Like ai-game, deferred to future milestone
- **Provider expansion**: Claude/OpenAI support (ai-game has stubs; can port)
- **Image generation**: MCP integration for book illustrations (deferred)
- **Chapter reordering**: Drag-and-drop in TOC (nice-to-have)
- **Book templates**: Pre-built book structures (similar to ai-game game templates)
