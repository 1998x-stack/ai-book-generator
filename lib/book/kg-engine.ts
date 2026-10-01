import fs from 'fs';
import path from 'path';

export interface KGEntity {
  id: string;
  type: string;
  name: string;
  aliases: string[];
  properties: Record<string, string>;
  firstMentionedIn: string;
  mentionedIn: string[];
}

export interface KGRelation {
  from: string;
  to: string;
  type: string;
  description: string;
  evidenceChapter: string;
}

export interface KGTimelineEvent {
  chapterId: string;
  order: number;
  events: string[];
}

export interface KnowledgeGraph {
  bookId: string;
  version: number;
  lastUpdated: string;
  entities: KGEntity[];
  relations: KGRelation[];
  timeline: KGTimelineEvent[];
}

export function loadKG(bookId: string): KnowledgeGraph {
  const kgPath = path.join(process.cwd(), 'books', bookId, 'knowledge-graph.json');
  try {
    return JSON.parse(fs.readFileSync(kgPath, 'utf-8'));
  } catch {
    return {
      bookId,
      version: 0,
      lastUpdated: new Date().toISOString(),
      entities: [],
      relations: [],
      timeline: [],
    };
  }
}

export function saveKG(bookId: string, kg: KnowledgeGraph): void {
  const kgPath = path.join(process.cwd(), 'books', bookId, 'knowledge-graph.json');
  kg.version += 1;
  kg.lastUpdated = new Date().toISOString();
  fs.mkdirSync(path.dirname(kgPath), { recursive: true });
  fs.writeFileSync(kgPath, JSON.stringify(kg, null, 2), 'utf-8');
}

export function mergeKGIncremental(
  existing: KnowledgeGraph,
  update: {
    newEntities: Omit<KGEntity, 'id' | 'firstMentionedIn' | 'mentionedIn'>[];
    newRelations: Omit<KGRelation, 'evidenceChapter'>[];
    timelineEvents: { event: string; chapterId: string }[];
    updatedEntities: { name: string; newAlias?: string; newProperty?: Record<string, string> }[];
  },
  chapterId: string,
): KnowledgeGraph {
  const nextId = existing.entities.length + 1;
  
  const newEntities: KGEntity[] = update.newEntities.map((e, i) => ({
    ...e,
    id: `ent_${String(nextId + i).padStart(2, '0')}`,
    firstMentionedIn: chapterId,
    mentionedIn: [chapterId],
  }));
  
  const newRelations: KGRelation[] = update.newRelations.map(r => ({
    ...r,
    evidenceChapter: chapterId,
  }));
  
  for (const upd of update.updatedEntities) {
    const entity = existing.entities.find(e => e.name === upd.name);
    if (entity) {
      if (upd.newAlias && !entity.aliases.includes(upd.newAlias)) {
        entity.aliases.push(upd.newAlias);
      }
      if (upd.newProperty) {
        entity.properties = { ...entity.properties, ...upd.newProperty };
      }
      if (!entity.mentionedIn.includes(chapterId)) {
        entity.mentionedIn.push(chapterId);
      }
    }
  }
  
  const existingTimeline = existing.timeline.find(t => t.chapterId === chapterId);
  if (existingTimeline) {
    existingTimeline.events.push(...update.timelineEvents.map(e => e.event));
  } else {
    existing.timeline.push({
      chapterId,
      order: existing.timeline.length + 1,
      events: update.timelineEvents.map(e => e.event),
    });
  }
  
  return {
    ...existing,
    entities: [...existing.entities, ...newEntities],
    relations: [...existing.relations, ...newRelations],
  };
}

export function getKGSummary(kg: KnowledgeGraph): string {
  const byType = (type: string) => kg.entities.filter(e => e.type === type).map(e => e.name).join(', ');
  return [
    `Entities: ${kg.entities.length} total`,
    `  Characters: ${byType('character')}`,
    `  Locations: ${byType('location')}`,
    `  Concepts: ${byType('concept')}`,
    `Relations: ${kg.relations.length}`,
    `Timeline: ${kg.timeline.length} chapter events`,
  ].join('\n');
}
