'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import * as d3 from 'd3';
import { Search, ZoomIn, ZoomOut, Maximize2 } from 'lucide-react';

interface KGEntity {
  id: string;
  type: string;
  name: string;
  aliases: string[];
  properties: Record<string, string>;
  mentionedIn: string[];
}

interface KGRelation {
  from: string;
  to: string;
  type: string;
  description: string;
}

interface KnowledgeGraph {
  entities: KGEntity[];
  relations: KGRelation[];
}

const TYPE_COLORS: Record<string, string> = {
  character: '#e94560',
  person: '#e94560',
  location: '#4ecdc4',
  concept: '#ffd93d',
  event: '#6c5ce7',
  organization: '#a29bfe',
  item: '#fd79a8',
  technology: '#00cec9',
};

const TYPE_SHAPES: Record<string, string> = {
  character: 'circle',
  person: 'circle',
  location: 'square',
  concept: 'diamond',
  event: 'triangle',
  organization: 'square',
  item: 'circle',
  technology: 'diamond',
};

export default function KnowledgeGraphPanel({ bookId }: { bookId: string | null }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [kg, setKg] = useState<KnowledgeGraph | null>(null);
  const [filter, setFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchKG = useCallback(async () => {
    if (!bookId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/book/${bookId}/kg`);
      if (res.ok) {
        const data = await res.json();
        setKg(data);
      }
    } catch {
      setError('Failed to load knowledge graph');
    } finally {
      setLoading(false);
    }
  }, [bookId]);

  useEffect(() => {
    fetchKG();
    const interval = setInterval(fetchKG, 10000);
    return () => clearInterval(interval);
  }, [fetchKG]);

  useEffect(() => {
    if (!kg || !svgRef.current) return;

    const svg = d3.select(svgRef.current);
    const width = svgRef.current.clientWidth;
    const height = svgRef.current.clientHeight;

    svg.selectAll('*').remove();

    let filteredEntities = kg.entities;
    let filteredRelations = kg.relations;

    if (filter !== 'all') {
      filteredEntities = kg.entities.filter(e => e.type === filter);
      const entityIds = new Set(filteredEntities.map(e => e.id));
      filteredRelations = kg.relations.filter(r => entityIds.has(r.from) && entityIds.has(r.to));
    }

    if (search) {
      const q = search.toLowerCase();
      filteredEntities = kg.entities.filter(e =>
        e.name.toLowerCase().includes(q) ||
        e.aliases.some(a => a.toLowerCase().includes(q))
      );
      const entityIds = new Set(filteredEntities.map(e => e.id));
      filteredRelations = kg.relations.filter(r => entityIds.has(r.from) && entityIds.has(r.to));
    }

    if (filteredEntities.length === 0) {
      svg.append('text')
        .attr('x', width / 2)
        .attr('y', height / 2)
        .attr('text-anchor', 'middle')
        .attr('fill', '#8888aa')
        .attr('font-size', '14px')
        .text(loading ? 'Loading...' : 'No entities to display');
      return;
    }

    const nodes = filteredEntities.map(e => ({ ...e }));
    const links = filteredRelations.map(r => ({
      source: nodes.findIndex(n => n.id === r.from || n.name === r.from),
      target: nodes.findIndex(n => n.id === r.to || n.name === r.to),
      type: r.type,
      description: r.description,
    })).filter(l => l.source >= 0 && l.target >= 0 && l.source !== l.target);

    const g = svg.append('g');

    const zoom = (d3.zoom<SVGSVGElement, unknown>() as any)
      .scaleExtent([0.3, 4])
      .on('zoom', (event: any) => {
        g.attr('transform', event.transform);
      });

    svg.call(zoom);
    svg.call(zoom.transform, d3.zoomIdentity.translate(width / 2, height / 2));

    const simulation = d3.forceSimulation(nodes as d3.SimulationNodeDatum[])
      .force('link', d3.forceLink(links).distance(120))
      .force('charge', d3.forceManyBody().strength(-300))
      .force('center', d3.forceCenter(0, 0))
      .force('collision', d3.forceCollide().radius(30));

    const link = g.append('g')
      .selectAll('line')
      .data(links)
      .join('line')
      .attr('stroke', '#2a2a4a')
      .attr('stroke-width', 1.5)
      .attr('stroke-opacity', 0.6);

    const linkLabels = g.append('g')
      .selectAll('text')
      .data(links)
      .join('text')
      .text(d => d.type)
      .attr('font-size', '8px')
      .attr('fill', '#6666aa')
      .attr('text-anchor', 'middle')
      .attr('dy', -5);

    const shapeG = g.append('g')
      .selectAll('g')
      .data(nodes)
      .join('g')
      .attr('cursor', 'pointer')
      .call(
        d3.drag<SVGGElement, typeof nodes[0]>()
          .on('start', (event: any, d: any) => {
            if (!event.active) simulation.alphaTarget(0.3).restart();
            d.fx = d.x;
            d.fy = d.y;
          })
          .on('drag', (event: any, d: any) => {
            d.fx = event.x;
            d.fy = event.y;
          })
          .on('end', (event: any, d: any) => {
            if (!event.active) simulation.alphaTarget(0);
            d.fx = null;
            d.fy = null;
          }) as any
      );

    shapeG.each(function (d) {
      const el = d3.select(this);
      const shape = TYPE_SHAPES[d.type] || 'circle';
      const color = TYPE_COLORS[d.type] || '#8888aa';

      switch (shape) {
        case 'square':
          el.append('rect')
            .attr('width', 20).attr('height', 20)
            .attr('x', -10).attr('y', -10)
            .attr('rx', 3).attr('fill', color).attr('opacity', 0.8);
          break;
        case 'diamond':
          el.append('polygon')
            .attr('points', '0,-14 14,0 0,14 -14,0')
            .attr('fill', color).attr('opacity', 0.8);
          break;
        case 'triangle':
          el.append('polygon')
            .attr('points', '0,-13 13,10 -13,10')
            .attr('fill', color).attr('opacity', 0.8);
          break;
        default:
          el.append('circle')
            .attr('r', 12).attr('fill', color).attr('opacity', 0.8);
      }
    });

    shapeG.append('text')
      .text(d => d.name.length > 6 ? d.name.slice(0, 5) + '…' : d.name)
      .attr('text-anchor', 'middle')
      .attr('dy', shape => {
        const s = TYPE_SHAPES[shape.type] || 'circle';
        return s === 'triangle' ? 28 : s === 'diamond' ? 24 : 22;
      })
      .attr('fill', '#c0c0e0')
      .attr('font-size', '9px');

    simulation.on('tick', () => {
      link
        .attr('x1', (d: any) => d.source.x)
        .attr('y1', (d: any) => d.source.y)
        .attr('x2', (d: any) => d.target.x)
        .attr('y2', (d: any) => d.target.y);

      linkLabels
        .attr('x', (d: any) => (d.source.x + d.target.x) / 2)
        .attr('y', (d: any) => (d.source.y + d.target.y) / 2);

      shapeG.attr('transform', (d: any) => `translate(${d.x},${d.y})`);
    });

    return () => { simulation.stop(); };
  }, [kg, filter, search, loading]);

  return (
    <div className="flex flex-col h-full bg-panel-bg-deep">
      <div className="flex items-center gap-2 px-3 py-2 border-b border-panel-border bg-panel-bg/80 shrink-0">
        <span className="text-xs text-panel-muted font-medium">Knowledge Graph</span>

        <select
          value={filter}
          onChange={e => setFilter(e.target.value)}
          className="ml-auto bg-panel-surface border border-panel-border rounded px-2 py-1 text-xs text-panel-text"
        >
          <option value="all">All Types</option>
          <option value="character">Characters</option>
          <option value="location">Locations</option>
          <option value="concept">Concepts</option>
          <option value="event">Events</option>
          <option value="organization">Organizations</option>
          <option value="item">Items</option>
          <option value="technology">Technology</option>
        </select>

        <div className="flex items-center gap-1 bg-panel-surface border border-panel-border rounded px-2 py-1">
          <Search className="w-3 h-3 text-panel-muted" />
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search..."
            className="bg-transparent text-xs text-panel-text placeholder:text-panel-muted/50 outline-none w-24"
          />
        </div>

        <button onClick={() => {
          const svg = d3.select(svgRef.current);
          (svg.transition().duration(300) as any).call(
            (d3.zoom<SVGSVGElement, unknown>() as any).transform,
            d3.zoomIdentity
          );
        }} className="p-1 text-panel-muted hover:text-panel-text">
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex-1 relative">
        {loading && !kg && (
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="w-5 h-5 border-2 border-panel-muted/30 border-t-panel-accent rounded-full animate-spin" />
          </div>
        )}

        {error && (
          <div className="absolute inset-0 flex items-center justify-center">
            <p className="text-xs text-red-400">{error}</p>
          </div>
        )}

        <svg ref={svgRef} className="w-full h-full" />

        {kg && (
          <div className="absolute bottom-2 left-2 flex gap-2">
            <button
              onClick={() => {
                const svg = d3.select(svgRef.current);
                (svg.transition().duration(300) as any).call(
                  (d3.zoom<SVGSVGElement, unknown>() as any).scaleBy, 1.3
                );
              }}
              className="p-1.5 rounded bg-panel-surface/80 border border-panel-border text-panel-muted hover:text-panel-text"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => {
                const svg = d3.select(svgRef.current);
                (svg.transition().duration(300) as any).call(
                  (d3.zoom<SVGSVGElement, unknown>() as any).scaleBy, 0.7
                );
              }}
              className="p-1.5 rounded bg-panel-surface/80 border border-panel-border text-panel-muted hover:text-panel-text"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {kg && (
          <div className="absolute bottom-2 right-2 text-[10px] text-panel-muted/60">
            {kg.entities.length} entities · {kg.relations.length} relations
          </div>
        )}
      </div>
    </div>
  );
}
