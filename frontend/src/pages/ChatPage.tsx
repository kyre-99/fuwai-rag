import React, { useState, useEffect, useRef } from 'react';
import { Sidebar, TopNav } from '../components/Layout';
import {
  Send,
  Paperclip,
  ThumbsUp,
  ThumbsDown,
  Copy,
  BookOpen,
  Cpu,
  X,
  Check,
  Search,
  FileText,
  Loader2,
  Stethoscope,
  Pill,
  ClipboardList,
  Lightbulb,
  ChevronDown,
  Network,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { apiRequest } from '../services/api';
import { useSearchParams, useNavigate, useLocation } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import * as d3 from 'd3';

interface Source {
  case_title: string;
  section_type?: string;
  case_number: number;
  section_id: string;
  case_id: string;
}

interface Message {
  role: 'user' | 'ai';
  content: string;
  sources?: Source[];
  entities?: string[];
  timestamp: number;
}

interface GraphNode {
  id: string;
  name: string;
  entity_type: string;
  mention_count: number;
}

interface GraphEdge {
  source: string;
  target: string;
  relationship: string;
  weight: number;
}

interface SectionDetail {
  id: string;
  case_id: string;
  section_type: string;
  content: string;
  case_title: string;
  case_number: number;
}

interface CaseForAttachment {
  id: string;
  title: string;
  case_number: number | null;
  diseases?: string[];
}

export const ChatPage = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const sessionId = searchParams.get('id');

  // 检测是否是"开启新会话"操作 - 必须有明确的 newChat 时间戳
  const isNewChatRequest = !!(location.state as { newChat?: number })?.newChat;

  const [messages, setMessages] = useState<Message[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isGraphModalOpen, setIsGraphModalOpen] = useState(false);
  const [isGraphLoading, setIsGraphLoading] = useState(false);
  const [selectedEntity, setSelectedEntity] = useState<string | null>(null);
  const [graphCenter, setGraphCenter] = useState<string | null>(null);
  const [graphNodes, setGraphNodes] = useState<GraphNode[]>([]);
  const [graphEdges, setGraphEdges] = useState<GraphEdge[]>([]);
  const [expandedNodeIds, setExpandedNodeIds] = useState<Set<string>>(new Set());
  const [selectedSection, setSelectedSection] = useState<SectionDetail | null>(null);
  const [isSectionLoading, setIsSectionLoading] = useState(false);
  const [hoveredCitation, setHoveredCitation] = useState<Record<number, number | null>>({});
  const [loadingStep, setLoadingStep] = useState<string>('');
  const scrollRef = useRef<HTMLDivElement>(null);

  // 病例选择器相关状态
  const [isCaseSelectorOpen, setIsCaseSelectorOpen] = useState(false);
  const [availableCases, setAvailableCases] = useState<CaseForAttachment[]>([]);
  const [selectedCases, setSelectedCases] = useState<CaseForAttachment[]>([]);
  const [caseSearchQuery, setCaseSearchQuery] = useState('');
  const [isCaseLoading, setIsCaseLoading] = useState(false);

  // 知识图谱推理功能状态
  const [isGraphReasoningEnabled, setIsGraphReasoningEnabled] = useState(false);
  const [showGraphReasoningTip, setShowGraphReasoningTip] = useState(false);

  // 切换知识图谱推理模式
  const toggleGraphReasoning = () => {
    const newState = !isGraphReasoningEnabled;
    setIsGraphReasoningEnabled(newState);
    if (newState) {
      setShowGraphReasoningTip(true);
      setTimeout(() => setShowGraphReasoningTip(false), 4000);
    }
  };

  // 用于追踪是否已经加载过会话
  const loadedSessionRef = useRef<string | null>(null);

  useEffect(() => {
    // 如果是"开启新会话"操作，清空当前会话
    if (isNewChatRequest) {
      setMessages([]);
      setCurrentSessionId(null);
      loadedSessionRef.current = null;
      // 清除 location.state，避免刷新时重复触发
      window.history.replaceState({}, '', '/chat');
      return;
    }

    // 如果有 sessionId 且还没加载过这个会话
    if (sessionId && loadedSessionRef.current !== sessionId) {
      loadedSessionRef.current = sessionId;
      apiRequest(`/chat/sessions/${sessionId}`)
        .then((session: any) => {
          const msgs: Message[] = session.messages.map((m: any) => ({
            role: m.role as 'user' | 'ai',
            content: m.content,
            sources: m.sources || undefined,
            entities: m.entities_mentioned || [],
            timestamp: new Date(m.created_at).getTime(),
          }));
          setMessages(msgs);
          setCurrentSessionId(sessionId);
        })
        .catch(() => {
          navigate('/chat', { replace: true });
        });
    }
    // 如果没有 sessionId 且不是"开启新会话"，保持当前会话状态（不做任何操作）
  }, [sessionId, isNewChatRequest]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);


  const handleSend = async () => {
    if (!input.trim() || isLoading) return;

    const userMsg = input;
    setInput('');
    const newMessages: Message[] = [...messages, { role: 'user', content: userMsg, timestamp: Date.now() }];
    setMessages(newMessages);
    setIsLoading(true);
    setLoadingStep(selectedCases.length > 0 ? '正在加载指定病例...' : '正在检索相关病例...');

    try {
      // Simulate loading steps for better UX
      setTimeout(() => setLoadingStep('正在生成回答...'), 1500);

      const response = await apiRequest<{
        session_id: string;
        content: string;
        sources: Source[];
        entities_mentioned: string[];
      }>('/chat/message', {
        method: 'POST',
        body: JSON.stringify({
          session_id: currentSessionId || null,
          message: userMsg,
          history: [],
          case_ids: selectedCases.map(c => c.id),
        }),
      });

      const aiMsg: Message = {
        role: 'ai',
        content: response.content,
        sources: response.sources || [],
        entities: response.entities_mentioned || [],
        timestamp: Date.now(),
      };

      setMessages([...newMessages, aiMsg]);

      if (!currentSessionId) {
        setCurrentSessionId(response.session_id);
        navigate(`/chat?id=${response.session_id}`, { replace: true });
      }

      // Fetch subgraph for mentioned entities — always open graph modal
      if (response.entities_mentioned && response.entities_mentioned.length > 0) {
        const entityNames = response.entities_mentioned.slice(0, 5).join(',');
        console.log('[Graph] Fetching subgraph for entities:', entityNames);
        setIsGraphLoading(true);
        apiRequest<{ nodes: GraphNode[]; edges: GraphEdge[] }>(
          `/graph/subgraph?entity_names=${encodeURIComponent(entityNames)}&hops=1`
        ).then((graph) => {
          console.log('[Graph] Received:', graph.nodes.length, 'nodes,', graph.edges.length, 'edges');
          setGraphNodes(graph.nodes);
          setGraphEdges(graph.edges);
          if (graph.nodes.length > 0) {
            // Only mark the center node as expanded - 1-hop neighbors are NOT expanded yet
            // They can be expanded by clicking them, then collapsed
            setExpandedNodeIds(new Set([graph.nodes[0].id]));
            setSelectedEntity(graph.nodes[0].name);
            setGraphCenter(graph.nodes[0].name);
          }
        }).catch((err) => {
          console.error('[Graph] API error:', err);
        }).finally(() => {
          setIsGraphLoading(false);
        });
      } else {
        console.log('[Graph] No entities_mentioned in response:', response.entities_mentioned);
      }
    } catch (err: any) {
      setMessages([...newMessages, {
        role: 'ai',
        content: `请求失败: ${err.message || '未知错误'}`,
        timestamp: Date.now(),
      }]);
    } finally {
      setIsLoading(false);
      setLoadingStep('');
    }
  };

  const [feedback, setFeedback] = useState<Record<number, 'up' | 'down'>>({});
  const [copied, setCopied] = useState<Record<number, boolean>>({});

  const handleCopy = (content: string, idx: number) => {
    const copy = () => {
      setCopied(prev => ({ ...prev, [idx]: true }));
      setTimeout(() => setCopied(prev => ({ ...prev, [idx]: false })), 2000);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(content).then(copy).catch(() => {
        const el = document.createElement('textarea');
        el.value = content;
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
        copy();
      });
    } else {
      const el = document.createElement('textarea');
      el.value = content;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      copy();
    }
  };

  // 获取病例详情用于弹窗显示
  const [selectedCaseDetail, setSelectedCaseDetail] = useState<{
    id: string;
    title: string;
    case_number: number | null;
    chief_complaint?: string;
    diseases?: string[];
    key_treatments?: string[];
    key_findings?: string;
    learning_points?: string;
    raw_markdown?: string;
  } | null>(null);

  const handleViewSource = async (source: Source) => {
    // 统一在弹窗中显示病例详情，不跳转
    try {
      setIsSectionLoading(true);
      // 获取病例详情
      const data = await apiRequest<{
        id: string;
        title: string;
        case_number: number | null;
        chief_complaint?: string;
        diseases?: string[];
        key_treatments?: string[];
        key_findings?: string;
        learning_points?: string;
        raw_markdown?: string;
      }>(`/cases/${source.case_id}`);
      setSelectedCaseDetail(data);
      setSelectedSection(null);
    } catch (error) {
      console.error('Failed to load case:', error);
    } finally {
      setIsSectionLoading(false);
    }
  };

  const handleEntityClick = (entityName: string) => {
    const entity = graphNodes.find(n => n.name === entityName);
    setSelectedEntity(entityName);
    setIsGraphModalOpen(true);
    if (!entity) return;

    // Don't allow collapsing the graph center
    if (entity.name === graphCenter) {
      // Center node can only be selected, not collapsed
      return;
    }

    // Check if this node has been expanded
    if (expandedNodeIds.has(entity.id)) {
      // Collapse: remove nodes that are ONLY reachable through this node
      console.log('[Graph] Collapsing node:', entityName);
      const nextExpanded = new Set([...expandedNodeIds].filter(id => id !== entity.id));

      // Build adjacency
      const adj: Record<string, Set<string>> = {};
      graphEdges.forEach(e => {
        const s = typeof e.source === 'object' ? (e.source as any).id : e.source;
        const t = typeof e.target === 'object' ? (e.target as any).id : e.target;
        if (!adj[s]) adj[s] = new Set();
        if (!adj[t]) adj[t] = new Set();
        adj[s].add(t);
        adj[t].add(s);
      });

      // Find nodes reachable WITHOUT going through the collapsed node
      const centerNode = graphNodes.find(n => n.name === graphCenter);
      const startNodes = new Set<string>();
      if (centerNode) startNodes.add(centerNode.id);
      nextExpanded.forEach(id => startNodes.add(id));

      // BFS but skip traversing through the collapsed node
      const reachable = new Set<string>(startNodes);
      const queue = [...startNodes];
      while (queue.length) {
        const cur = queue.shift()!;
        (adj[cur] || new Set()).forEach(nbr => {
          // Skip traversing through the collapsed node
          if (nbr === entity.id) return;
          if (!reachable.has(nbr)) {
            reachable.add(nbr);
            queue.push(nbr);
          }
        });
      }

      // Keep the collapsed node itself (it will show as unexpanded dashed border)
      reachable.add(entity.id);

      console.log('[Graph] After collapse, keeping nodes:', reachable.size, 'out of', graphNodes.length);
      setExpandedNodeIds(nextExpanded);
      setGraphNodes(prev => prev.filter(n => reachable.has(n.id)));
      setGraphEdges(prev => prev.filter(e => {
        const s = typeof e.source === 'object' ? (e.source as any).id : e.source;
        const t = typeof e.target === 'object' ? (e.target as any).id : e.target;
        return reachable.has(s) && reachable.has(t);
      }));
    } else {
      // Expand: fetch neighbors for this node
      console.log('[Graph] Expanding node:', entityName);
      setExpandedNodeIds(prev => new Set([...prev, entity.id]));
      setIsGraphLoading(true);
      apiRequest<{ nodes: GraphNode[]; edges: GraphEdge[] }>(
        `/graph/neighbors?entity_id=${entity.id}&hops=1`
      ).then((graph) => {
        console.log('[Graph] Expand received:', graph.nodes.length, 'nodes');
        setGraphNodes(prev => {
          const existingIds = new Set(prev.map(n => n.id));
          return [...prev, ...graph.nodes.filter(n => !existingIds.has(n.id))];
        });
        setGraphEdges(prev => {
          const existingKeys = new Set(prev.map(e => `${e.source}-${e.target}-${e.relationship}`));
          return [...prev, ...graph.edges.filter(e => !existingKeys.has(`${e.source}-${e.target}-${e.relationship}`))];
        });
      }).catch((err) => console.error('[Graph] Expand error:', err))
      .finally(() => setIsGraphLoading(false));
    }
  };

  // center stays fixed; only selectedEntity changes for highlight
  const handleEntityClickInGraph = (entityName: string) => {
    handleEntityClick(entityName);
    // do NOT update graphCenter — keep original center
  };

  // Seed graph from entity name when not yet in graph (e.g. first click from message)
  const handleEntityClickByName = (entityName: string) => {
    console.log('[Graph] Click entity:', entityName, 'existing nodes:', graphNodes.length);
    const existing = graphNodes.find(n => n.name === entityName);
    if (existing) {
      console.log('[Graph] Found existing node');
      setSelectedEntity(entityName);
      setGraphCenter(entityName);
      setIsGraphModalOpen(true);
      if (!expandedNodeIds.has(existing.id)) {
        setExpandedNodeIds(prev => new Set([...prev, existing.id]));
        setIsGraphLoading(true);
        apiRequest<{ nodes: GraphNode[]; edges: GraphEdge[] }>(
          `/graph/neighbors?entity_id=${existing.id}&hops=1`
        ).then((graph) => {
          console.log('[Graph] Neighbors received:', graph.nodes.length, 'nodes');
          setGraphNodes(prev => {
            const ids = new Set(prev.map(n => n.id));
            return [...prev, ...graph.nodes.filter(n => !ids.has(n.id))];
          });
          setGraphEdges(prev => {
            const keys = new Set(prev.map(e => `${e.source}-${e.target}-${e.relationship}`));
            return [...prev, ...graph.edges.filter(e => !keys.has(`${e.source}-${e.target}-${e.relationship}`))];
          });
        }).catch((err) => console.error('[Graph] Neighbors API error:', err))
        .finally(() => setIsGraphLoading(false));
      }
      return;
    }
    console.log('[Graph] Entity not in graph, fetching subgraph');
    setSelectedEntity(entityName);
    setGraphCenter(entityName);
    setIsGraphModalOpen(true);
    setIsGraphLoading(true);
    apiRequest<{ nodes: GraphNode[]; edges: GraphEdge[] }>(
      `/graph/subgraph?entity_names=${encodeURIComponent(entityName)}&hops=1`
    ).then((graph) => {
      console.log('[Graph] Subgraph received:', graph.nodes.length, 'nodes');
      setGraphNodes(prev => {
        const existingIds = new Set(prev.map(n => n.id));
        const newNodes = graph.nodes.filter(n => !existingIds.has(n.id));
        // Mark only the center node as expanded, not the 1-hop neighbors
        const centerNode = graph.nodes.find(n => n.name === entityName);
        if (centerNode) {
          setExpandedNodeIds(prev => new Set([...prev, centerNode.id]));
        }
        return [...prev, ...newNodes];
      });
      setGraphEdges(prev => {
        const existingKeys = new Set(prev.map(e => `${e.source}-${e.target}-${e.relationship}`));
        return [...prev, ...graph.edges.filter(e => !existingKeys.has(`${e.source}-${e.target}-${e.relationship}`))];
      });
    }).catch((err) => console.error('[Graph] Subgraph API error:', err))
    .finally(() => setIsGraphLoading(false));
  };

  // 打开病例选择器并加载病例列表
  const openCaseSelector = async () => {
    setIsCaseSelectorOpen(true);
    if (availableCases.length === 0) {
      setIsCaseLoading(true);
      try {
        const data = await apiRequest<{ cases: CaseForAttachment[]; total: number }>('/cases?limit=100');
        setAvailableCases(data.cases);
      } catch (error) {
        console.error('Failed to load cases:', error);
      } finally {
        setIsCaseLoading(false);
      }
    }
  };

  // 选择/取消选择病例
  const toggleCaseSelection = (caseItem: CaseForAttachment) => {
    setSelectedCases(prev => {
      const isSelected = prev.some(c => c.id === caseItem.id);
      if (isSelected) {
        return prev.filter(c => c.id !== caseItem.id);
      } else {
        return [...prev, caseItem];
      }
    });
  };

  // 移除已选择的病例
  const removeSelectedCase = (caseId: string) => {
    setSelectedCases(prev => prev.filter(c => c.id !== caseId));
  };

  // 过滤病例列表
  const filteredCases = availableCases.filter(c =>
    c.title.toLowerCase().includes(caseSearchQuery.toLowerCase()) ||
    c.diseases?.some(d => d.toLowerCase().includes(caseSearchQuery.toLowerCase()))
  );

  const extractText = (children: React.ReactNode): string => {
    if (typeof children === 'string') return children;
    if (typeof children === 'number') return String(children);
    if (Array.isArray(children)) return children.map(extractText).join('');
    if (React.isValidElement(children)) return extractText((children.props as any).children);
    return '';
  };

  const renderMessageContent = (
    content: string,
    entityNames?: string[],
    sources?: Source[],
    hoveredSrc?: number | null,
    onHoverCitation?: (idx: number | null) => void,
  ) => {
    // Use provided entityNames, or fall back to graphNodes if entityNames is empty/not provided
    const names = (entityNames && entityNames.length > 0) ? entityNames : graphNodes.map(n => n.name);

    // Split content into sentences, keeping trailing citation markers with the sentence
    // Pattern: split after 。！？.!? but include any trailing [n] markers
    const rawSentences = content
      .split(/(?<=[。！？.!?])\s*/)
      .filter(Boolean)
      .map(s => s.trim())
      .filter(Boolean);

    // Merge standalone [n] markers with the previous sentence
    const sentences: string[] = [];
    rawSentences.forEach(s => {
      if (/^\[\d+\]$/.test(s) && sentences.length > 0) {
        sentences[sentences.length - 1] += s;
      } else {
        sentences.push(s);
      }
    });

    const useSentences = sentences.length > 1 && sources && sources.length > 0;

    const renderSpan = (text: string, key: string | number) => {
      // Find which citation indices appear in this span
      const citedInSpan = new Set(
        [...text.matchAll(/\[(\d+)\]/g)].map(m => parseInt(m[1]) - 1)
      );
      const isHighlighted = hoveredSrc !== null && hoveredSrc !== undefined && citedInSpan.has(hoveredSrc);
      const isDimmed = hoveredSrc !== null && hoveredSrc !== undefined && citedInSpan.size > 0 && !citedInSpan.has(hoveredSrc);

      let parts: (string | React.ReactNode)[] = [text];

      // Citation markers
      if (sources && sources.length > 0) {
        const newParts: (string | React.ReactNode)[] = [];
        parts.forEach(part => {
          if (typeof part === 'string') {
            const split = part.split(/(\[\d+\])/g);
            split.forEach((s, i) => {
              const m = s.match(/^\[(\d+)\]$/);
              if (m) {
                const srcIdx = parseInt(m[1]) - 1;
                const src = sources[srcIdx];
                newParts.push(
                  <sup
                    key={`cite-${key}-${i}`}
                    onClick={() => src && handleViewSource(src)}
                    onMouseEnter={() => onHoverCitation?.(srcIdx)}
                    onMouseLeave={() => onHoverCitation?.(null)}
                    className="ml-0.5 px-1 py-0.5 text-[10px] bg-primary/15 text-primary font-bold rounded cursor-pointer hover:bg-primary/30 transition-colors"
                    title={src ? `${src.case_title}${src.section_type ? ` (${src.section_type})` : ''}` : ''}
                  >
                    {m[1]}
                  </sup>
                );
              } else if (s !== '') {
                newParts.push(s);
              }
            });
          } else {
            newParts.push(part);
          }
        });
        parts = newParts;
      }

      // Entity highlighting
      names.forEach(name => {
        const newParts: (string | React.ReactNode)[] = [];
        parts.forEach(part => {
          if (typeof part === 'string') {
            const regex = new RegExp(`(${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'g');
            const split = part.split(regex);
            split.forEach((s, i) => {
              if (s === name) {
                newParts.push(
                  <span
                    key={`${name}-${key}-${i}`}
                    onClick={() => handleEntityClickByName(name)}
                    className="px-1 py-0.5 bg-primary/10 text-primary font-bold rounded cursor-pointer hover:bg-primary/20 transition-colors border-b-2 border-primary/30"
                  >
                    {s}
                  </span>
                );
              } else if (s !== '') {
                newParts.push(s);
              }
            });
          } else {
            newParts.push(part);
          }
        });
        parts = newParts;
      });

      if (!useSentences) return parts;

      return (
        <span
          key={key}
          onMouseEnter={() => citedInSpan.size > 0 ? onHoverCitation?.([...citedInSpan][0]) : undefined}
          onMouseLeave={() => onHoverCitation?.(null)}
          className={`transition-all rounded ${
            isHighlighted ? 'bg-primary/10 border-b-2 border-primary' :
            isDimmed ? 'opacity-40' : ''
          }`}
        >
          {parts}
        </span>
      );
    };

    if (useSentences) {
      return sentences.map((s, i) => renderSpan(s, i));
    }
    return renderSpan(content, 'full');
  };

  const D3Graph = ({ width, height }: { width: number; height: number }) => {
    const svgRef = useRef<SVGSVGElement>(null);

    useEffect(() => {
      if (!svgRef.current || !graphNodes.length) return;
      const svg = d3.select(svgRef.current);
      svg.selectAll('*').remove();

      const centerNode = graphNodes.find(n => n.name === graphCenter) || graphNodes.find(n => n.name === selectedEntity) || graphNodes[0];

      // Entity type color map
      const typeColors: Record<string, string> = {
        'Disease': '#ef4444',
        'Symptom': '#f97316',
        'Medication': '#8b5cf6',
        'Treatment': '#1a56db',
        'Diagnostic_Test': '#0e9f6e',
        'Risk_Factor': '#d97706',
        'Procedure': '#06b6d4',
      };
      const getTypeColor = (entityType: string) => typeColors[entityType] || '#94a3b8';

      const simNodes = graphNodes.map(n => ({ ...n, x: width / 2, y: height / 2 }));
      const simEdges = graphEdges.map(e => ({ ...e }));

      const simulation = d3.forceSimulation(simNodes as any)
        .force('link', d3.forceLink(simEdges as any).id((d: any) => d.id).distance(120).strength(0.8))
        .force('charge', d3.forceManyBody().strength(-400))
        .force('center', d3.forceCenter(width / 2, height / 2))
        .force('collision', d3.forceCollide(50));

      const g = svg.append('g');

      // Zoom + pan
      svg.call(d3.zoom<SVGSVGElement, unknown>().scaleExtent([0.3, 3]).on('zoom', (event) => {
        g.attr('transform', event.transform);
      }) as any);

      svg.append('defs').append('marker')
        .attr('id', 'arrowhead')
        .attr('viewBox', '0 -4 8 8')
        .attr('refX', 20).attr('refY', 0)
        .attr('markerWidth', 6).attr('markerHeight', 6)
        .attr('orient', 'auto')
        .append('path').attr('d', 'M0,-4L8,0L0,4').attr('fill', '#94a3b8');

      const link = g.append('g').selectAll('line')
        .data(simEdges)
        .join('line')
        .attr('stroke', '#cbd5e1')
        .attr('stroke-width', 1.5)
        .attr('marker-end', 'url(#arrowhead)');

      const edgeLabel = g.append('g').selectAll('text')
        .data(simEdges)
        .join('text')
        .attr('font-size', 9)
        .attr('fill', '#64748b')
        .attr('text-anchor', 'middle')
        .attr('pointer-events', 'none')
        .text((d: any) => d.relationship);

      const node = g.append('g').selectAll('g')
        .data(simNodes)
        .join('g')
        .attr('cursor', 'pointer')
        .call(d3.drag<SVGGElement, any>()
          .on('start', (event, d) => {
            if (!event.active) simulation.alphaTarget(0.3).restart();
            d.fx = d.x; d.fy = d.y;
          })
          .on('drag', (event, d) => { d.fx = event.x; d.fy = event.y; })
          .on('end', (event, d) => {
            if (!event.active) simulation.alphaTarget(0);
            d.fx = null; d.fy = null;
          }) as any)
        .on('click', (_event: any, d: any) => {
          handleEntityClickInGraph(d.name);
        });

      node.append('circle')
        .attr('r', (d: any) => d.id === centerNode.id ? 28 : 20)
        .attr('fill', (d: any) => d.id === centerNode.id ? getTypeColor(d.entity_type) : 'white')
        .attr('stroke', (d: any) => getTypeColor(d.entity_type))
        .attr('stroke-width', (d: any) => d.id === centerNode.id ? 0 : 2.5)
        .attr('stroke-dasharray', (d: any) => expandedNodeIds.has(d.id) ? 'none' : '4 2')
        .attr('filter', 'drop-shadow(0 2px 4px rgba(0,0,0,0.1))');

      node.append('text')
        .attr('text-anchor', 'middle')
        .attr('dy', '-3')
        .attr('font-size', (d: any) => d.id === centerNode.id ? 11 : 10)
        .attr('font-weight', 'bold')
        .attr('fill', (d: any) => d.id === centerNode.id ? 'white' : getTypeColor(d.entity_type))
        .attr('pointer-events', 'none')
        .text((d: any) => d.name.length > 5 ? d.name.slice(0, 5) + '…' : d.name);

      node.append('text')
        .attr('text-anchor', 'middle')
        .attr('dy', '10')
        .attr('font-size', 8)
        .attr('fill', (d: any) => d.id === centerNode.id ? 'rgba(255,255,255,0.75)' : '#94a3b8')
        .attr('pointer-events', 'none')
        .text((d: any) => d.entity_type);

      simulation.on('tick', () => {
        link
          .attr('x1', (d: any) => d.source.x)
          .attr('y1', (d: any) => d.source.y)
          .attr('x2', (d: any) => d.target.x)
          .attr('y2', (d: any) => d.target.y);
        edgeLabel
          .attr('x', (d: any) => (d.source.x + d.target.x) / 2)
          .attr('y', (d: any) => (d.source.y + d.target.y) / 2 - 4);
        node.attr('transform', (d: any) => `translate(${d.x},${d.y})`);
      });

      return () => { simulation.stop(); };
    }, [graphNodes, graphEdges, selectedEntity, graphCenter]);

    if (isGraphLoading && !graphNodes.length) {
      return (
        <div className="flex items-center justify-center w-full h-full text-on-surface-variant text-sm">
          <div className="animate-pulse">加载知识图谱中...</div>
        </div>
      );
    }

    if (!graphNodes.length) {
      return (
        <div className="flex items-center justify-center w-full h-full text-on-surface-variant text-sm">
          发送消息后查看知识图谱
        </div>
      );
    }

    return <svg ref={svgRef} width={width} height={height} className="w-full h-full" />;
  };

  const GraphView = ({ isLarge = false }: { isLarge?: boolean }) => (
    <D3Graph width={isLarge ? 800 : 320} height={isLarge ? 560 : 280} />
  );

  const selectedNode = graphNodes.find(n => n.name === selectedEntity);

  return (
    <div className="flex min-h-screen bg-surface">
      <Sidebar />
      <div className="flex-1 flex flex-col lg:ml-72">
        <TopNav />

        <div className="flex-1 flex overflow-hidden">
          {/* Main Chat Area */}
          <main className="flex-1 flex flex-col relative overflow-hidden">
            <div ref={scrollRef} className="flex-1 overflow-y-auto px-8 lg:px-12 py-10 space-y-10">
              <AnimatePresence initial={false}>
                {messages.map((msg, idx) => (
                  <motion.div
                    key={idx}
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    className={`flex ${msg.role === 'user' ? 'justify-end' : 'flex-col gap-4'}`}
                  >
                    {msg.role === 'user' ? (
                      <div className="max-w-2xl bg-white p-6 rounded-2xl shadow-sm border border-outline-variant/10">
                        <p className="text-on-surface leading-relaxed">{msg.content}</p>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-3 mb-2">
                          <div className="h-8 w-8 bg-primary rounded-lg flex items-center justify-center text-white">
                            <Cpu size={16} />
                          </div>
                          <span className="text-sm font-bold text-primary tracking-wide uppercase">Clinical AI Analysis</span>
                        </div>
                        <div className="max-w-3xl glass-panel p-8 rounded-3xl border border-outline-variant/15 space-y-6">
                          <div className="prose prose-sm max-w-none text-on-surface leading-relaxed">
                            {(() => {
                              const msgSources = msg.sources || [];
                              const msgEntities = msg.entities || [];
                              const hovSrc = hoveredCitation[idx] ?? null;
                              const onHover = (i: number | null) => setHoveredCitation(prev => ({ ...prev, [idx]: i }));
                              const renderP = (children: React.ReactNode) => {
                                const text = extractText(children);
                                return (
                                  <p className="mb-3 last:mb-0">
                                    {renderMessageContent(text, msgEntities, msgSources, hovSrc, onHover)}
                                  </p>
                                );
                              };
                              return (
                                <ReactMarkdown remarkPlugins={[remarkGfm]}
                                  components={{
                                    p: ({ children }) => renderP(children),
                                    strong: ({ children }) => <strong className="font-bold text-on-surface">{children}</strong>,
                                    ul: ({ children }) => <ul className="list-disc pl-5 mb-3 space-y-1">{children}</ul>,
                                    ol: ({ children }) => <ol className="list-decimal pl-5 mb-3 space-y-1">{children}</ol>,
                                    li: ({ children }) => <li className="text-on-surface">{children}</li>,
                                    h1: ({ children }) => <h1 className="text-xl font-bold mb-2 text-on-surface">{children}</h1>,
                                    h2: ({ children }) => <h2 className="text-lg font-bold mb-2 text-on-surface">{children}</h2>,
                                    h3: ({ children }) => <h3 className="text-base font-bold mb-1 text-on-surface">{children}</h3>,
                                    code: ({ children }) => <code className="bg-surface-container px-1 py-0.5 rounded text-xs font-mono">{children}</code>,
                                    blockquote: ({ children }) => <blockquote className="border-l-4 border-primary/30 pl-4 italic text-on-surface-variant">{children}</blockquote>,
                                  }}
                                >
                                  {msg.content}
                                </ReactMarkdown>
                              );
                            })()}
                          </div>

                          {msg.sources && msg.sources.length > 0 && (
                            <div className="flex flex-wrap gap-3">
                              {(() => {
                                // Check if LLM actually used citations
                                const hasCitations = /\[\d+\]/.test(msg.content);
                                return (
                                  <>
                                    {!hasCitations && (
                                      <span className="text-xs text-on-surface-variant/60 italic">
                                        （AI未明确标注引用来源）
                                      </span>
                                    )}
                                    {msg.sources.map((source, sIdx) => {
                                      const hovSrc = hoveredCitation[idx] ?? null;
                                      const isActive = hovSrc === sIdx;
                                      const isDim = hovSrc !== null && hovSrc !== sIdx;
                                      return (
                                        <button
                                          key={sIdx}
                                          onClick={() => handleViewSource(source)}
                                          onMouseEnter={() => setHoveredCitation(prev => ({ ...prev, [idx]: sIdx }))}
                                          onMouseLeave={() => setHoveredCitation(prev => ({ ...prev, [idx]: null }))}
                                          className={`py-1 px-3 rounded-full flex items-center gap-2 text-xs font-semibold transition-all cursor-pointer ${
                                            isActive ? 'bg-primary text-white shadow-md scale-105' :
                                            isDim ? 'bg-surface-container-high text-on-surface-variant/30' :
                                            'bg-surface-container-high text-on-surface-variant hover:bg-primary/10 hover:text-primary'
                                          }`}
                                        >
                                          <BookOpen size={12} />
                                          [{sIdx + 1}] 病例{source.case_number}: {source.case_title}{source.section_type && source.section_type !== '病例概要' ? ` (${source.section_type})` : ''}
                                        </button>
                                      );
                                    })}
                                  </>
                                );
                              })()}
                            </div>
                          )}

                          <div className="flex items-center gap-4 pt-4 border-t border-outline-variant/10">
                            <button
                              onClick={() => setFeedback(prev => ({ ...prev, [idx]: 'up' }))}
                              className={`flex items-center gap-2 transition-colors ${feedback[idx] === 'up' ? 'text-primary' : 'text-on-surface-variant hover:text-primary'}`}
                            >
                              <ThumbsUp size={18} />
                              <span className="text-xs font-bold uppercase tracking-wider">有帮助</span>
                            </button>
                            <button
                              onClick={() => setFeedback(prev => ({ ...prev, [idx]: 'down' }))}
                              className={`flex items-center gap-2 transition-colors ${feedback[idx] === 'down' ? 'text-error' : 'text-on-surface-variant hover:text-error'}`}
                            >
                              <ThumbsDown size={18} />
                              <span className="text-xs font-bold uppercase tracking-wider">不准确</span>
                            </button>
                            <button
                              onClick={() => handleCopy(msg.content, idx)}
                              className="ml-auto flex items-center gap-2 text-on-surface-variant hover:text-primary transition-colors"
                            >
                              {copied[idx] ? <Check size={18} className="text-secondary" /> : <Copy size={18} />}
                              <span className="text-xs font-bold uppercase tracking-wider">{copied[idx] ? '已复制' : '复制'}</span>
                            </button>
                          </div>
                        </div>
                      </>
                    )}
                  </motion.div>
                ))}
                {isLoading && (
                  <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-col gap-4">
                    <div className="flex items-center gap-3 mb-2">
                      <div className="h-8 w-8 bg-primary rounded-lg flex items-center justify-center text-white">
                        <Loader2 size={16} className="animate-spin" />
                      </div>
                      <div className="flex flex-col">
                        <span className="text-sm font-bold text-primary tracking-wide uppercase">AI 正在分析</span>
                        <span className="text-xs text-on-surface-variant flex items-center gap-2">
                          {loadingStep.includes('检索') ? <Search size={12} /> : <Cpu size={12} />}
                          {loadingStep || '处理中...'}
                        </span>
                      </div>
                    </div>
                    <div className="max-w-3xl glass-panel p-6 rounded-2xl border border-outline-variant/15">
                      <div className="flex items-center gap-3 text-on-surface-variant">
                        <div className="flex gap-1">
                          <span className="w-2 h-2 bg-primary rounded-full animate-bounce" style={{ animationDelay: '0ms' }}></span>
                          <span className="w-2 h-2 bg-primary rounded-full animate-bounce" style={{ animationDelay: '150ms' }}></span>
                          <span className="w-2 h-2 bg-primary rounded-full animate-bounce" style={{ animationDelay: '300ms' }}></span>
                        </div>
                        <span className="text-sm">{loadingStep || '正在基于病例库进行分析...'}</span>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Input Area */}
            <div className="p-8 bg-surface-container-low/50 backdrop-blur-md border-t border-outline-variant/10">
              {/* 已选择的病例显示 */}
              {selectedCases.length > 0 && (
                <div className="max-w-4xl mx-auto mb-3">
                  <div className="flex flex-wrap gap-2 items-center">
                    <span className="text-xs text-on-surface-variant font-medium">已选病例:</span>
                    {selectedCases.map((c) => (
                      <div
                        key={c.id}
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-primary/10 text-primary rounded-full text-sm font-medium"
                      >
                        <FileText size={14} />
                        <span>{c.title}</span>
                        <button
                          onClick={() => removeSelectedCase(c.id)}
                          className="ml-1 hover:bg-primary/20 rounded-full p-0.5 transition-colors"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ))}
                    <button
                      onClick={() => setSelectedCases([])}
                      className="text-xs text-on-surface-variant hover:text-error transition-colors"
                    >
                      清除全部
                    </button>
                  </div>
                </div>
              )}

              <div className="max-w-4xl mx-auto relative group">
                <div className="absolute -inset-0.5 bg-gradient-to-r from-primary/20 to-secondary/20 rounded-2xl blur opacity-30 group-focus-within:opacity-100 transition duration-1000"></div>
                <div className="relative bg-white rounded-xl shadow-lg flex items-center p-2">
                  <button
                    onClick={openCaseSelector}
                    className={`p-3 transition-colors ${selectedCases.length > 0 ? 'text-primary' : 'text-on-surface-variant hover:text-primary'}`}
                    title="选择病例作为上下文"
                  >
                    <Paperclip size={20} />
                  </button>
                  <button
                    onClick={toggleGraphReasoning}
                    className={`p-3 transition-colors relative ${isGraphReasoningEnabled ? 'text-secondary' : 'text-on-surface-variant hover:text-secondary'}`}
                    title="知识图谱推理"
                  >
                    <Network size={20} />
                    {isGraphReasoningEnabled && (
                      <span className="absolute -top-1 -right-1 w-2 h-2 bg-secondary rounded-full animate-pulse"></span>
                    )}
                  </button>
                  <input
                    className="flex-1 border-none focus:ring-0 text-on-surface py-3 px-2 bg-transparent outline-none"
                    placeholder={selectedCases.length > 0 ? `已选择 ${selectedCases.length} 个病例作为上下文...` : "询问诊断、病理或临床指南..."}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleSend()}
                  />
                  <button
                    onClick={handleSend}
                    disabled={isLoading}
                    className="bg-primary text-white h-12 w-12 rounded-lg flex items-center justify-center shadow-lg hover:scale-105 transition-transform disabled:opacity-50 disabled:scale-100"
                  >
                    <Send size={20} />
                  </button>
                </div>

                {/* 知识图谱推理模式提示 */}
                <AnimatePresence>
                  {showGraphReasoningTip && (
                    <motion.div
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -10 }}
                      className="absolute left-0 right-0 -top-20 bg-secondary text-white px-4 py-3 rounded-xl shadow-lg z-10"
                    >
                      <div className="flex items-start gap-3">
                        <Network size={20} className="flex-shrink-0 mt-0.5" />
                        <div>
                          <p className="font-bold text-sm">知识图谱推理模式已开启</p>
                          <p className="text-xs text-white/80 mt-1">
                            AI 将基于知识图谱进行多跳推理，发现疾病、症状、药物之间的隐含关联，提供更深入的临床洞察。
                          </p>
                        </div>
                        <button
                          onClick={() => setShowGraphReasoningTip(false)}
                          className="flex-shrink-0 hover:bg-white/20 rounded p-1 transition-colors"
                        >
                          <X size={16} />
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
              <p className="text-center mt-3 text-[10px] text-on-surface-variant font-medium uppercase tracking-[0.2em]">基于阜外深圳医院心血管病例库</p>
            </div>
          </main>


          {/* 病例选择器弹窗 */}
          <AnimatePresence>
            {isCaseSelectorOpen && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 z-[100] flex items-center justify-center p-8 bg-surface/90 backdrop-blur-xl"
                onClick={() => setIsCaseSelectorOpen(false)}
              >
                <motion.div
                  initial={{ scale: 0.95, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.95, opacity: 0 }}
                  onClick={(e) => e.stopPropagation()}
                  className="bg-white rounded-2xl shadow-xl max-w-2xl w-full max-h-[80vh] overflow-hidden flex flex-col"
                >
                  {/* Header */}
                  <div className="p-6 border-b border-outline-variant/10 flex items-center justify-between">
                    <div>
                      <h2 className="text-xl font-bold text-on-surface">选择病例作为上下文</h2>
                      <p className="text-sm text-on-surface-variant mt-1">选择病例后，AI将基于这些病例内容回答问题</p>
                    </div>
                    <button
                      onClick={() => setIsCaseSelectorOpen(false)}
                      className="p-2 hover:bg-surface-container-high rounded-lg transition-colors"
                    >
                      <X size={24} className="text-on-surface-variant" />
                    </button>
                  </div>

                  {/* Search */}
                  <div className="p-4 border-b border-outline-variant/10">
                    <div className="relative">
                      <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant" />
                      <input
                        type="text"
                        placeholder="搜索病例标题或诊断..."
                        value={caseSearchQuery}
                        onChange={(e) => setCaseSearchQuery(e.target.value)}
                        className="w-full pl-10 pr-4 py-2.5 bg-surface-container-low rounded-lg border border-outline-variant/20 focus:border-primary focus:outline-none text-on-surface"
                      />
                    </div>
                  </div>

                  {/* Case List */}
                  <div className="flex-1 overflow-y-auto p-4">
                    {isCaseLoading ? (
                      <div className="flex items-center justify-center py-12">
                        <Loader2 size={24} className="animate-spin text-primary" />
                        <span className="ml-2 text-on-surface-variant">加载病例列表...</span>
                      </div>
                    ) : filteredCases.length === 0 ? (
                      <div className="text-center py-12 text-on-surface-variant">
                        {caseSearchQuery ? '未找到匹配的病例' : '暂无可用病例'}
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {filteredCases.map((caseItem) => {
                          const isSelected = selectedCases.some(c => c.id === caseItem.id);
                          return (
                            <button
                              key={caseItem.id}
                              onClick={() => toggleCaseSelection(caseItem)}
                              className={`w-full text-left p-4 rounded-xl border-2 transition-all ${
                                isSelected
                                  ? 'border-primary bg-primary/5'
                                  : 'border-outline-variant/20 hover:border-primary/50 hover:bg-surface-container-low'
                              }`}
                            >
                              <div className="flex items-start gap-3">
                                <div className={`w-5 h-5 rounded flex-shrink-0 mt-0.5 flex items-center justify-center ${
                                  isSelected ? 'bg-primary text-white' : 'border-2 border-outline-variant/30'
                                }`}>
                                  {isSelected && <Check size={14} />}
                                </div>
                                <div className="flex-1 min-w-0">
                                  <h3 className="font-medium text-on-surface truncate">
                                    {caseItem.case_number ? `病例${caseItem.case_number}: ` : ''}{caseItem.title}
                                  </h3>
                                  {caseItem.diseases && caseItem.diseases.length > 0 && (
                                    <div className="flex flex-wrap gap-1 mt-1">
                                      {caseItem.diseases.slice(0, 3).map((d, i) => (
                                        <span key={i} className="text-xs px-2 py-0.5 bg-error/10 text-error rounded-full">
                                          {d}
                                        </span>
                                      ))}
                                      {caseItem.diseases.length > 3 && (
                                        <span className="text-xs text-on-surface-variant">+{caseItem.diseases.length - 3}</span>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Footer */}
                  <div className="p-4 border-t border-outline-variant/10 flex items-center justify-between bg-surface-container-low">
                    <span className="text-sm text-on-surface-variant">
                      已选择 {selectedCases.length} 个病例
                    </span>
                    <div className="flex gap-3">
                      <button
                        onClick={() => setSelectedCases([])}
                        className="px-4 py-2 text-on-surface-variant hover:text-error transition-colors text-sm font-medium"
                      >
                        清除选择
                      </button>
                      <button
                        onClick={() => setIsCaseSelectorOpen(false)}
                        className="px-6 py-2 bg-primary text-white rounded-lg font-medium hover:bg-primary/90 transition-colors"
                      >
                        确认
                      </button>
                    </div>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Graph Modal */}
          <AnimatePresence>
            {isGraphModalOpen && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 z-[100] flex items-center justify-center p-8 bg-surface/90 backdrop-blur-xl"
              >
                <div className="absolute top-8 right-8">
                  <button
                    onClick={() => setIsGraphModalOpen(false)}
                    className="h-12 w-12 bg-white rounded-full shadow-lg flex items-center justify-center text-on-surface hover:scale-110 transition-transform"
                  >
                    <X size={24} />
                  </button>
                </div>

                <div className="w-full h-full max-w-6xl bg-white rounded-[40px] shadow-2xl border border-outline-variant/10 overflow-hidden flex flex-col">
                  <div className="p-8 border-b border-outline-variant/10 flex items-center justify-between">
                    <div>
                      <h2 className="text-2xl font-bold text-primary font-headline">临床知识图谱</h2>
                      <p className="text-sm text-on-surface-variant">交互式医学实体关系映射</p>
                    </div>
                    <div className="flex gap-4 items-center">
                      <button
                        onClick={() => { setGraphNodes([]); setGraphEdges([]); setExpandedNodeIds(new Set()); setSelectedEntity(null); setGraphCenter(null); }}
                        className="px-4 py-1.5 rounded-lg text-xs font-bold bg-surface-container text-on-surface-variant hover:text-error transition-all"
                      >
                        重置图谱
                      </button>
                    </div>
                  </div>

                  <div className="flex-1 relative overflow-hidden p-4">
                    <GraphView isLarge={true} />
                  </div>

                  <div className="p-6 bg-surface-container-low border-t border-outline-variant/10">
                    <div className="max-w-4xl mx-auto flex gap-12 items-start">
                      <div className="flex-1">
                        <h3 className="text-xl font-bold text-primary mb-1">{selectedEntity || '选择一个实体'}</h3>
                        {selectedNode && (
                          <p className="text-on-surface-variant text-sm">
                            类型: {selectedNode.entity_type} · 出现次数: {selectedNode.mention_count} · 关联节点: {graphEdges.filter(e => e.source === selectedNode.id || e.target === selectedNode.id).length}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-2">
                        {[
                          { type: '疾病', color: '#ef4444' },
                          { type: '症状', color: '#f97316' },
                          { type: '药物', color: '#8b5cf6' },
                          { type: '治疗', color: '#1a56db' },
                          { type: '检查', color: '#0e9f6e' },
                          { type: '危险因素', color: '#d97706' },
                          { type: '手术', color: '#06b6d4' },
                        ].map(({ type, color }) => (
                          <span key={type} className="flex items-center gap-1.5 text-xs text-on-surface-variant">
                            <span className="w-3 h-3 rounded-full inline-block flex-shrink-0" style={{ backgroundColor: color }} />
                            {type}
                          </span>
                        ))}
                        <span className="flex items-center gap-1.5 text-xs text-on-surface-variant ml-2 pl-2 border-l border-outline-variant/30">
                          <span className="w-3 h-3 rounded-full border-2 border-dashed border-gray-400 inline-block flex-shrink-0" />
                          可展开
                        </span>
                        <span className="flex items-center gap-1.5 text-xs text-on-surface-variant ml-2 pl-2 border-l border-outline-variant/30">
                          <span className="w-3 h-3 rounded-full border-2 border-solid border-gray-400 inline-block flex-shrink-0" />
                          可收起
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* 病例详情弹窗 */}
          <AnimatePresence>
            {selectedCaseDetail && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
                onClick={() => setSelectedCaseDetail(null)}
              >
                <motion.div
                  initial={{ scale: 0.95, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.95, opacity: 0 }}
                  onClick={(e) => e.stopPropagation()}
                  className="bg-white rounded-2xl shadow-xl max-w-3xl w-full max-h-[85vh] overflow-y-auto"
                >
                  <div className="sticky top-0 bg-white border-b border-outline-variant/10 p-6 flex items-center justify-between">
                    <div>
                      <h2 className="font-headline text-2xl font-bold text-on-surface">
                        {selectedCaseDetail.title}
                      </h2>
                      {selectedCaseDetail.case_number && (
                        <p className="text-on-surface-variant text-sm mt-1">
                          病例 {selectedCaseDetail.case_number}
                        </p>
                      )}
                    </div>
                    <button
                      onClick={() => setSelectedCaseDetail(null)}
                      className="p-2 hover:bg-surface-container-high rounded-lg transition-colors"
                    >
                      <X size={24} className="text-on-surface-variant" />
                    </button>
                  </div>

                  <div className="p-6 space-y-6">
                    {isSectionLoading ? (
                      <div className="py-12 text-center text-on-surface-variant">加载中...</div>
                    ) : (
                      <>
                        {/* Key Medical Info - 和知识库一样的样式 */}
                        {(selectedCaseDetail.diseases?.length || selectedCaseDetail.key_treatments?.length) && (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {selectedCaseDetail.diseases && selectedCaseDetail.diseases.length > 0 && (
                              <div className="bg-error/5 rounded-xl p-4">
                                <div className="flex items-center gap-2 mb-3">
                                  <Stethoscope size={18} className="text-error" />
                                  <h3 className="font-bold text-error">诊断疾病</h3>
                                </div>
                                <div className="flex flex-wrap gap-2">
                                  {selectedCaseDetail.diseases.map((d, i) => (
                                    <span key={i} className="px-3 py-1 rounded-full bg-error/10 text-error text-sm font-medium">
                                      {d}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}

                            {selectedCaseDetail.key_treatments && selectedCaseDetail.key_treatments.length > 0 && (
                              <div className="bg-primary/5 rounded-xl p-4">
                                <div className="flex items-center gap-2 mb-3">
                                  <Pill size={18} className="text-primary" />
                                  <h3 className="font-bold text-primary">关键诊疗</h3>
                                </div>
                                <div className="flex flex-wrap gap-2">
                                  {selectedCaseDetail.key_treatments.map((t, i) => (
                                    <span key={i} className="px-3 py-1 rounded-full bg-primary/10 text-primary text-sm font-medium">
                                      {t}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Chief Complaint */}
                        {selectedCaseDetail.chief_complaint && (
                          <div className="bg-surface-container-low rounded-xl p-4">
                            <div className="flex items-center gap-2 mb-2">
                              <ClipboardList size={18} className="text-on-surface-variant" />
                              <h3 className="font-bold">主诉</h3>
                            </div>
                            <p className="text-on-surface">{selectedCaseDetail.chief_complaint}</p>
                          </div>
                        )}

                        {/* Key Findings */}
                        {selectedCaseDetail.key_findings && (
                          <div className="bg-secondary/5 rounded-xl p-4">
                            <h3 className="font-bold text-secondary mb-2">关键发现</h3>
                            <p className="text-on-surface-variant leading-relaxed">{selectedCaseDetail.key_findings}</p>
                          </div>
                        )}

                        {/* Learning Points */}
                        {selectedCaseDetail.learning_points && (
                          <div className="bg-amber-50 rounded-xl p-4 border border-amber-200">
                            <div className="flex items-center gap-2 mb-2">
                              <Lightbulb size={18} className="text-amber-600" />
                              <h3 className="font-bold text-amber-700">学习要点</h3>
                            </div>
                            <p className="text-amber-900 leading-relaxed">{selectedCaseDetail.learning_points}</p>
                          </div>
                        )}

                        {/* Collapsible Original Content - 和知识库一样的组件 */}
                        {selectedCaseDetail.raw_markdown && (
                          <div className="mt-4">
                            <button
                              onClick={() => {
                                const details = document.getElementById('raw-markdown-details');
                                if (details) {
                                  details.classList.toggle('hidden');
                                }
                              }}
                              className="flex items-center gap-2 text-primary font-medium hover:opacity-80 transition-opacity"
                            >
                              <ChevronDown size={18} className="transform transition-transform" />
                              展开原文
                            </button>

                            <div id="raw-markdown-details" className="hidden mt-4 p-4 bg-gray-50 rounded-lg border border-gray-200">
                              <div className="markdown-content prose prose-sm max-w-none">
                                <ReactMarkdown
                                  remarkPlugins={[remarkGfm, remarkMath]}
                                  rehypePlugins={[[
                                    rehypeKatex,
                                    { strict: false, trust: true, throwOnError: false }
                                  ]]}
                                  components={{
                                    img: ({ src, alt, ...props }) => {
                                      if (!src) return null;
                                      let imgSrc = src;
                                      if (src.startsWith('/static/')) {
                                        imgSrc = `http://159.75.222.151:8000${src}`;
                                      } else if (src.startsWith('images/')) {
                                        imgSrc = `http://159.75.222.151:8000/static/${src}`;
                                      }
                                      return (
                                        <img
                                          src={imgSrc}
                                          alt={alt || '病例图片'}
                                          className="max-w-full h-auto rounded-lg shadow-sm my-4"
                                          loading="lazy"
                                          onClick={() => imgSrc && window.open(imgSrc, '_blank')}
                                          onError={(e) => { e.currentTarget.style.display = 'none'; }}
                                          {...props}
                                        />
                                      );
                                    },
                                    table: ({ children }) => (
                                      <div className="overflow-x-auto my-4">
                                        <table className="min-w-full border-collapse border border-gray-300">{children}</table>
                                      </div>
                                    ),
                                    h1: ({ children }) => <h1 className="text-2xl font-bold mt-6 mb-3 text-gray-900">{children}</h1>,
                                    h2: ({ children }) => <h2 className="text-xl font-bold mt-5 mb-2 text-gray-900">{children}</h2>,
                                    h3: ({ children }) => <h3 className="text-lg font-bold mt-4 mb-2 text-gray-900">{children}</h3>,
                                    p: ({ children }) => <p className="my-2 leading-relaxed text-gray-700">{children}</p>,
                                    ul: ({ children }) => <ul className="list-disc list-inside my-2 space-y-1">{children}</ul>,
                                    ol: ({ children }) => <ol className="list-decimal list-inside my-2 space-y-1">{children}</ol>,
                                    a: ({ href, children }) => (
                                      <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">
                                        {children}
                                      </a>
                                    ),
                                  }}
                                >
                                  {selectedCaseDetail.raw_markdown}
                                </ReactMarkdown>
                              </div>
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
};
