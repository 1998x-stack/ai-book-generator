'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import BookViewer from '@/components/BookViewer';
import KnowledgeGraphPanel from '@/components/KnowledgeGraphPanel';
import { BookOpen, GitGraph, Plus, Send, Loader2, Settings } from 'lucide-react';

type RightTab = 'book' | 'kg';

interface ChatMessage {
  role: 'user' | 'agent';
  content: string;
}

const STORAGE_KEY = 'ai-book-studio-settings';

export default function HomeContent() {
  const [bookId, setBookId] = useState<string>('');
  const [sessionId, setSessionId] = useState<string>('');
  const [rightTab, setRightTab] = useState<RightTab>('book');
  const [confirmNewSession, setConfirmNewSession] = useState(false);
  const [newSessionLoading, setNewSessionLoading] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [selectionRef, setSelectionRef] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlBookId = params.get('book');
    const urlSessionId = params.get('session');

    if (urlBookId && urlSessionId) {
      setBookId(urlBookId);
      setSessionId(urlSessionId);
    } else {
      const storedBookId = localStorage.getItem('ai-book-studio-bookId');
      const newBookId = storedBookId || crypto.randomUUID();
      const newSessionId = crypto.randomUUID();
      setBookId(newBookId);
      setSessionId(newSessionId);
      localStorage.setItem('ai-book-studio-bookId', newBookId);
      const url = new URL(window.location.href);
      url.searchParams.set('book', newBookId);
      url.searchParams.set('session', newSessionId);
      window.history.replaceState({}, '', url.toString());
    }
  }, []);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        setApiKey(parsed.apiKey || '');
        if (!parsed.apiKey) setShowSettings(true);
      } else {
        setShowSettings(true);
      }
    } catch {
      setShowSettings(true);
    }
  }, []);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages]);

  const handleSettingsSave = useCallback(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ apiKey }));
    setShowSettings(false);
  }, [apiKey]);

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail?.text) {
        setSelectionRef(detail.text);
      }
    };
    window.addEventListener('book-selection', handler);
    return () => window.removeEventListener('book-selection', handler);
  }, []);

  const clearSelectionRef = useCallback(() => setSelectionRef(null), []);

  const handleSend = useCallback(async () => {
    const trimmed = chatInput.trim();
    if (!trimmed || isGenerating || !bookId || !sessionId || !apiKey) return;

    let fullMessage = trimmed;
    if (selectionRef) {
      fullMessage = `Refine this text:\n"""\n${selectionRef}\n"""\n\n${trimmed}`;
    }

    setChatInput('');
    setSelectionRef(null);
    setMessages(prev => [...prev, { role: 'user', content: fullMessage }]);
    setIsGenerating(true);

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookId,
          sessionId,
          message: fullMessage,
          stream: true,
          config: {
            provider: 'deepseek',
            apiKey,
            model: '',
            baseUrl: '',
          },
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Server error: ${res.status}`);
      }

      const reader = res.body!.getReader();
      const decoder = new TextDecoder();

      const agentMsg: ChatMessage = { role: 'agent', content: '' };
      setMessages(prev => [...prev, agentMsg]);

      let buffer = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          try {
            const event = JSON.parse(line.slice(6));
            if (event.type === 'message') {
              agentMsg.content += event.content;
              setMessages(prev => {
                const updated = [...prev];
                updated[updated.length - 1] = { ...agentMsg };
                return updated;
              });
            } else if (event.type === 'tool_call') {
              const prefix = agentMsg.content ? '\n' : '';
              agentMsg.content += `${prefix}🔧 ${event.name}...`;
              setMessages(prev => {
                const updated = [...prev];
                updated[updated.length - 1] = { ...agentMsg };
                return updated;
              });
            } else if (event.type === 'error') {
              agentMsg.content += `\n❌ ${event.message}`;
              setMessages(prev => {
                const updated = [...prev];
                updated[updated.length - 1] = { ...agentMsg };
                return updated;
              });
            }
          } catch {}
        }
      }
    } catch (err) {
      setMessages(prev => [...prev, {
        role: 'agent',
        content: `Error: ${err instanceof Error ? err.message : 'Request failed'}`,
      }]);
    } finally {
      setIsGenerating(false);
    }
  }, [chatInput, isGenerating, bookId, sessionId, apiKey, selectionRef]);

  const handleNewSession = async () => {
    if (!bookId) return;
    setNewSessionLoading(true);
    try {
      const res = await fetch(`/api/session/${bookId}/new`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ oldSessionId: sessionId }),
      });
      const data = await res.json();
      if (data.sessionId) {
        setSessionId(data.sessionId);
        setMessages([]);
      }
    } catch {} finally {
      setNewSessionLoading(false);
      setConfirmNewSession(false);
    }
  };

  return (
    <div className="h-screen w-screen overflow-hidden flex">
      <div className="w-[40%] min-w-[350px] max-w-[600px] border-r border-panel-border bg-panel-bg flex flex-col">
        <div className="flex items-center justify-between px-3 py-2 border-b border-panel-border shrink-0">
          <span className="text-xs text-panel-muted">AI Book Studio</span>
          <div className="flex items-center gap-1">
            <button
              onClick={() => setConfirmNewSession(true)}
              disabled={newSessionLoading}
              className="flex items-center gap-1 px-2 py-1 text-xs text-panel-muted hover:text-panel-text hover:bg-white/5 rounded transition-colors"
            >
              <Plus className="w-3 h-3" />
              New Session
            </button>
            <button
              onClick={() => setShowSettings(true)}
              className="p-1 text-panel-muted hover:text-panel-text hover:bg-white/5 rounded transition-colors"
            >
              <Settings className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex-1 flex flex-col min-h-0">
          <div ref={listRef} className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
            {messages.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-center px-4">
                <BookOpen className="w-12 h-12 text-panel-muted/30 mb-3" />
                <p className="text-sm text-panel-text mb-1">Start writing your book</p>
                <p className="text-xs text-panel-muted">Describe what you want to write about</p>
              </div>
            ) : (
              messages.map((msg, i) => (
                <div key={i} className={msg.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
                  <div className={`max-w-[85%] px-4 py-2.5 rounded-2xl text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'rounded-br-md bg-panel-accent text-white'
                      : msg.content.startsWith('Error:')
                        ? 'rounded-bl-md bg-red-950/60 border border-red-500/20 text-red-200'
                        : 'rounded-bl-md bg-panel-surface text-panel-text'
                  }`}>
                    <div className="whitespace-pre-wrap">{msg.content}</div>
                  </div>
                </div>
              ))
            )}

            {isGenerating && messages.length > 0 && messages[messages.length - 1].role === 'agent' && !messages[messages.length - 1].content && (
              <div className="flex justify-start">
                <div className="px-4 py-3 rounded-2xl rounded-bl-md bg-panel-surface">
                  <div className="flex items-center gap-2 text-sm text-panel-muted">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Thinking...
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="shrink-0 border-t border-panel-border px-3 py-3">
            {selectionRef && (
              <div className="mb-2 px-3 py-2 rounded-lg bg-panel-surface border border-panel-border text-xs">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-panel-muted">Selected text</span>
                  <button onClick={clearSelectionRef} className="text-panel-muted/50 hover:text-panel-text text-[10px]">✕</button>
                </div>
                <p className="text-panel-text/80 line-clamp-3 italic">&ldquo;{selectionRef}&rdquo;</p>
              </div>
            )}
            <div className="flex items-end gap-2">
              <input
                type="text"
                value={chatInput}
                onChange={e => setChatInput(e.target.value)}
                placeholder={selectionRef ? "What should I do with this text?" : "Write a message..."}
                disabled={isGenerating}
                className="flex-1 bg-panel-surface border border-panel-border rounded-lg px-3 py-2 text-sm text-panel-text placeholder:text-panel-muted/50 outline-none focus:ring-2 focus:ring-panel-accent/30 disabled:opacity-40"
                onKeyDown={e => {
                  if (e.key === 'Enter' && !e.shiftKey && chatInput.trim()) {
                    e.preventDefault();
                    handleSend();
                  }
                }}
              />
              <button
                onClick={handleSend}
                disabled={!chatInput.trim() || isGenerating}
                className="p-2 rounded-lg bg-panel-accent text-white hover:bg-panel-accent-hover disabled:opacity-30 transition-all shrink-0"
              >
                {isGenerating ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="w-[4px] bg-panel-border shrink-0" />

      <div className="flex-1 min-w-0 flex flex-col">
        <div className="flex border-b border-panel-border bg-panel-bg/80 shrink-0">
          <button
            onClick={() => setRightTab('book')}
            className={`flex items-center gap-1.5 px-4 py-2 text-xs font-medium transition-colors ${
              rightTab === 'book'
                ? 'text-panel-accent border-b-2 border-panel-accent'
                : 'text-panel-muted hover:text-panel-text'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            Book
          </button>
          <button
            onClick={() => setRightTab('kg')}
            className={`flex items-center gap-1.5 px-4 py-2 text-xs font-medium transition-colors ${
              rightTab === 'kg'
                ? 'text-panel-accent border-b-2 border-panel-accent'
                : 'text-panel-muted hover:text-panel-text'
            }`}
          >
            <GitGraph className="w-3.5 h-3.5" />
            Knowledge Graph
          </button>
        </div>

        <div className="flex-1 min-h-0">
          {rightTab === 'book' ? (
            <BookViewer />
          ) : (
            <KnowledgeGraphPanel bookId={bookId} />
          )}
        </div>
      </div>

      {showSettings && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setShowSettings(false)} />
          <div className="relative w-full max-w-sm mx-4 rounded-lg border border-panel-border bg-panel-bg shadow-2xl p-6">
            <h3 className="text-base font-semibold text-panel-text mb-4">Settings</h3>
            <div className="space-y-3">
              <div>
                <label className="block text-xs text-panel-muted mb-1">DeepSeek API Key</label>
                <input
                  type="password"
                  value={apiKey}
                  onChange={e => setApiKey(e.target.value)}
                  placeholder="sk-..."
                  className="w-full bg-panel-surface border border-panel-border rounded-lg px-3 py-2 text-sm text-panel-text placeholder:text-panel-muted/50 outline-none focus:ring-2 focus:ring-panel-accent/30"
                  onKeyDown={e => { if (e.key === 'Enter') handleSettingsSave(); }}
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-3 mt-5">
              <button
                onClick={() => setShowSettings(false)}
                className="px-4 py-2 text-sm text-panel-muted hover:text-panel-text transition-colors rounded"
              >
                Cancel
              </button>
              <button
                onClick={handleSettingsSave}
                disabled={!apiKey.trim()}
                className="px-4 py-2 text-sm font-medium text-white bg-panel-accent rounded hover:bg-panel-accent-hover transition-colors disabled:opacity-50"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmNewSession && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setConfirmNewSession(false)} />
          <div className="relative w-full max-w-sm mx-4 rounded-lg border border-panel-border bg-panel-bg shadow-2xl p-6">
            <h3 className="text-base font-semibold text-panel-text mb-2">Start new session?</h3>
            <p className="text-sm text-panel-muted mb-5">
              Current conversation will be archived. Your book content and knowledge graph remain unchanged.
            </p>
            <div className="flex items-center justify-end gap-3">
              <button onClick={() => setConfirmNewSession(false)} className="px-4 py-2 text-sm text-panel-muted hover:text-panel-text transition-colors rounded">Cancel</button>
              <button onClick={handleNewSession} disabled={newSessionLoading} className="px-4 py-2 text-sm font-medium text-white bg-panel-accent rounded hover:bg-panel-accent-hover transition-colors disabled:opacity-50">
                {newSessionLoading ? 'Creating...' : 'New Session'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
