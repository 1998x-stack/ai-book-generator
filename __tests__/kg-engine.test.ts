import { describe, it, expect } from 'vitest';
import {
  loadKG, saveKG, mergeKGIncremental, getKGSummary,
} from '@/lib/book/kg-engine';
import type { KnowledgeGraph } from '@/lib/book/kg-engine';
import fs from 'fs';
import path from 'path';

const TEST_BOOK = 'test-kg-book';
const testDir = path.join(process.cwd(), 'books', TEST_BOOK);

function cleanup() {
  if (fs.existsSync(testDir)) {
    fs.rmSync(testDir, { recursive: true, force: true });
  }
}

function emptyKG(): KnowledgeGraph {
  return {
    bookId: TEST_BOOK,
    version: 0,
    lastUpdated: new Date().toISOString(),
    entities: [],
    relations: [],
    timeline: [],
  };
}

describe('kg-engine', () => {
  beforeEach(cleanup);
  afterEach(cleanup);

  describe('loadKG / saveKG', () => {
    it('returns empty KG for non-existent book', () => {
      const kg = loadKG(TEST_BOOK);
      expect(kg.entities).toEqual([]);
      expect(kg.relations).toEqual([]);
      expect(kg.timeline).toEqual([]);
      expect(kg.version).toBe(0);
    });

    it('saves and loads KG', () => {
      const kg = emptyKG();
      kg.entities.push({
        id: 'ent_01', type: 'character', name: 'Alice',
        aliases: [], properties: { role: 'hero' },
        firstMentionedIn: '01', mentionedIn: ['01'],
      });
      saveKG(TEST_BOOK, kg);

      const loaded = loadKG(TEST_BOOK);
      expect(loaded.entities).toHaveLength(1);
      expect(loaded.version).toBe(1);
    });
  });

  describe('mergeKGIncremental', () => {
    it('adds new entities with auto-generated IDs', () => {
      const kg = emptyKG();
      const update = {
        newEntities: [
          { type: 'character' as const, name: 'Bob', properties: { age: '30' }, aliases: [] },
        ],
        newRelations: [],
        timelineEvents: [],
        updatedEntities: [],
      };

      const merged = mergeKGIncremental(kg, update, '01');
      expect(merged.entities).toHaveLength(1);
      expect(merged.entities[0].name).toBe('Bob');
      expect(merged.entities[0].id).toBe('ent_01');
      expect(merged.entities[0].firstMentionedIn).toBe('01');
      expect(merged.entities[0].mentionedIn).toEqual(['01']);
    });

    it('adds new relations with evidence chapter', () => {
      const kg = emptyKG();
      const update = {
        newEntities: [
          { type: 'character' as const, name: 'Alice', properties: {}, aliases: [] },
          { type: 'character' as const, name: 'Bob', properties: {}, aliases: [] },
        ],
        newRelations: [
          { from: 'ent_01', to: 'ent_02', type: 'knows', description: 'Alice knows Bob' },
        ],
        timelineEvents: [],
        updatedEntities: [],
      };

      const merged = mergeKGIncremental(kg, update, '01');
      expect(merged.relations).toHaveLength(1);
      expect(merged.relations[0].evidenceChapter).toBe('01');
      expect(merged.relations[0].description).toBe('Alice knows Bob');
    });

    it('adds timeline events', () => {
      const kg = emptyKG();
      const update = {
        newEntities: [],
        newRelations: [],
        timelineEvents: [
          { event: 'Bob arrives', chapterId: '01' },
          { event: 'Alice departs', chapterId: '01' },
        ],
        updatedEntities: [],
      };

      const merged = mergeKGIncremental(kg, update, '01');
      expect(merged.timeline).toHaveLength(1);
      expect(merged.timeline[0].chapterId).toBe('01');
      expect(merged.timeline[0].events).toEqual(['Bob arrives', 'Alice departs']);
    });

    it('updates existing entity mentions and properties', () => {
      const kg = emptyKG();
      kg.entities.push({
        id: 'ent_01', type: 'character', name: 'Alice',
        aliases: [], properties: { role: 'hero' },
        firstMentionedIn: '01', mentionedIn: ['01'],
      });

      const update = {
        newEntities: [],
        newRelations: [],
        timelineEvents: [],
        updatedEntities: [
          { name: 'Alice', newAlias: 'Ali', newProperty: { age: '25' } },
        ],
      };

      const merged = mergeKGIncremental(kg, update, '02');
      const alice = merged.entities.find(e => e.name === 'Alice')!;
      expect(alice.aliases).toContain('Ali');
      expect(alice.properties.age).toBe('25');
      expect(alice.properties.role).toBe('hero');
      expect(alice.mentionedIn).toEqual(['01', '02']);
    });

    it('preserves existing data during merge', () => {
      const kg = emptyKG();
      kg.entities.push({
        id: 'ent_01', type: 'character', name: 'Charlie',
        aliases: [], properties: { role: 'mentor' },
        firstMentionedIn: '01', mentionedIn: ['01'],
      });

      const update = {
        newEntities: [
          { type: 'location' as const, name: 'Paris', properties: { country: 'France' }, aliases: [] },
        ],
        newRelations: [],
        timelineEvents: [{ event: 'Arrival', chapterId: '02' }],
        updatedEntities: [],
      };

      const merged = mergeKGIncremental(kg, update, '02');
      expect(merged.entities).toHaveLength(2);
      expect(merged.entities[0].name).toBe('Charlie');
      expect(merged.entities[1].name).toBe('Paris');
    });
  });

  describe('getKGSummary', () => {
    it('returns summary with entity and relation counts', () => {
      const kg = emptyKG();
      kg.entities.push(
        { id: '1', type: 'character', name: 'Alice', aliases: [], properties: {}, firstMentionedIn: '01', mentionedIn: ['01'] },
        { id: '2', type: 'location', name: 'Paris', aliases: [], properties: {}, firstMentionedIn: '01', mentionedIn: ['01'] },
      );
      kg.relations.push({ from: '1', to: '2', type: 'lives_in', description: '', evidenceChapter: '01' });
      kg.timeline.push({ chapterId: '01', order: 1, events: ['Started'] });

      const summary = getKGSummary(kg);
      expect(summary).toContain('Entities: 2');
      expect(summary).toContain('Characters: Alice');
      expect(summary).toContain('Locations: Paris');
      expect(summary).toContain('Relations: 1');
      expect(summary).toContain('Timeline: 1');
    });
  });
});
