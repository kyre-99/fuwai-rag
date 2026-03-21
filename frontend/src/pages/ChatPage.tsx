import React, { useState, useEffect, useRef, useMemo } from 'react';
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

interface KeyTriple {
  source: string;
  relation: string;
  relation_type?: string;  // 英文关系类型（用于边匹配）
  target: string;
  similarity: number;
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

// 推理路径图谱组件 - 关键节点高亮，辅助节点灰色
// 定义在组件外部，确保 React.memo 生效
const ReasoningD3Graph = React.memo(({
  width,
  height,
  nodes,
  edges,
  keyNodeIds,
  keyEdges,
}: {
  width: number;
  height: number;
  nodes: GraphNode[];
  edges: GraphEdge[];
  keyNodeIds: Set<string>;
  keyEdges?: Set<string>;
}) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const simulationRef = useRef<any>(null);

  useEffect(() => {
    if (!svgRef.current || !nodes.length) return;
    const svg = d3.select(svgRef.current);

    // 只在数据真正变化时才重新渲染
    svg.selectAll('*').remove();

    const getKeyColor = (nodeId: string) => keyNodeIds.has(nodeId) ? '#14b8a6' : '#d1d5db';
    const getKeyTextColor = (nodeId: string) => keyNodeIds.has(nodeId) ? '#ffffff' : '#6b7280';
    const getEdgeKey = (e: any) => `${e.source}-${e.target}-${e.relationship}`;
    const getEdgeColor = (e: any) => (keyEdges && keyEdges.has(getEdgeKey(e))) ? '#14b8a6' : '#e5e7eb';
    const getEdgeWidth = (e: any) => (keyEdges && keyEdges.has(getEdgeKey(e))) ? 2.5 : 1.5;
    const getEdgeLabelColor = (e: any) => (keyEdges && keyEdges.has(getEdgeKey(e))) ? '#0d9488' : '#9ca3af';

    // 检测连通分量，为不同子图分配不同的初始位置
    const nodeToComponent: Map<string, number> = new Map();
    const componentNodes: Map<number, string[]> = new Map();
    let componentId = 0;

    // 使用 BFS 找连通分量
    const visited = new Set<string>();
    const adjacency: Map<string, Set<string>> = new Map();

    // 构建邻接表
    nodes.forEach(n => adjacency.set(n.id, new Set()));
    edges.forEach(e => {
      adjacency.get(e.source)?.add(e.target);
      adjacency.get(e.target)?.add(e.source);
    });

    // BFS 找每个连通分量
    nodes.forEach(n => {
      if (visited.has(n.id)) return;
      const queue = [n.id];
      const component: string[] = [];
      while (queue.length > 0) {
        const current = queue.shift()!;
        if (visited.has(current)) continue;
        visited.add(current);
        component.push(current);
        nodeToComponent.set(current, componentId);
        adjacency.get(current)?.forEach(neighbor => {
          if (!visited.has(neighbor)) queue.push(neighbor);
        });
      }
      componentNodes.set(componentId, component);
      componentId++;
    });

    // 为每个连通分量设置不同的初始位置（围绕中心螺旋分布）
    const numComponents = componentNodes.size;
    const simNodes = nodes.map((n, i) => {
      const compId = nodeToComponent.get(n.id) || 0;
      const compSize = componentNodes.get(compId)?.length || 1;

      if (numComponents === 1) {
        // 单一连通分量：所有节点从中心开始
        return { ...n, x: width / 2, y: height / 2 };
      } else {
        // 多个连通分量：每个分量分配一个扇形区域
        const angle = (compId / numComponents) * 2 * Math.PI - Math.PI / 2;
        const radius = Math.min(width, height) * 0.15; // 各分量中心距离画布中心的半径
        const centerX = width / 2 + radius * Math.cos(angle);
        const centerY = height / 2 + radius * Math.sin(angle);

        // 同一分量内的节点围绕分量中心随机分布
        const localAngle = Math.random() * 2 * Math.PI;
        const localRadius = Math.min(compSize * 10, 50) * Math.random();
        return {
          ...n,
          x: centerX + localRadius * Math.cos(localAngle),
          y: centerY + localRadius * Math.sin(localAngle)
        };
      }
    });
    const simEdges = edges.map(e => ({ ...e }));

    if (simulationRef.current) {
      simulationRef.current.stop();
    }

    const simulation = d3.forceSimulation(simNodes as any)
      .force('link', d3.forceLink(simEdges as any).id((d: any) => d.id).distance(70).strength(0.7))
      .force('charge', d3.forceManyBody().strength(-150))  // 减小排斥力
      .force('center', d3.forceCenter(width / 2, height / 2).strength(0.1))  // 弱中心力
      .force('collide', d3.forceCollide(40))  // 增大碰撞半径
      .force('x', d3.forceX(width / 2).strength(0.05))  // 水平向心力
      .force('y', d3.forceY(height / 2).strength(0.05))  // 垂直向心力
      .alphaDecay(0.02)  // 加快收敛
      .velocityDecay(0.4);  // 增加阻尼

    simulationRef.current = simulation;

    const g = svg.append('g');

    // 创建缩放行为
    const zoom = d3.zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.1, 4])
      .on('zoom', (event) => {
        g.attr('transform', event.transform);
      });

    svg.call(zoom as any);

    svg.append('defs').append('marker')
      .attr('id', 'arrowhead-key')
      .attr('viewBox', '0 -4 8 8')
      .attr('refX', 18).attr('refY', 0)
      .attr('markerWidth', 5).attr('markerHeight', 5)
      .attr('orient', 'auto')
      .append('path').attr('d', 'M0,-4L8,0L0,4').attr('fill', '#14b8a6');

    svg.append('defs').append('marker')
      .attr('id', 'arrowhead-normal')
      .attr('viewBox', '0 -4 8 8')
      .attr('refX', 18).attr('refY', 0)
      .attr('markerWidth', 5).attr('markerHeight', 5)
      .attr('orient', 'auto')
      .append('path').attr('d', 'M0,-4L8,0L0,4').attr('fill', '#9ca3af');

    const link = g.append('g').selectAll('line')
      .data(simEdges)
      .join('line')
      .attr('stroke', (d: any) => getEdgeColor(d))
      .attr('stroke-width', (d: any) => getEdgeWidth(d))
      .attr('marker-end', (d: any) => (keyEdges && keyEdges.has(getEdgeKey(d))) ? 'url(#arrowhead-key)' : 'url(#arrowhead-normal)');

    // 关系类型中文映射
    const relTypeLabels: Record<string, string> = {
      'HAS_SYMPTOM': '症状',
      'NEEDS_CHECK': '检查',
      'BELONGS_DEPARTMENT': '科室',
      'HAS_DOCTOR': '医生',
      'TREATED_BY': '治疗',
      'LOCATED_AT': '部位',
      'CAUSED_BY': '病因',
      'DIAGNOSED_BY': '诊断',
      'PREVENTED_BY': '预防',
      'HAS_COMPLICATION': '并发症',
      'RELATED_TO': '相关',
      'TREATS': '治疗',
      'DIAGNOSES': '诊断',
      'CONTAINS': '包含',
      'COMPLICATION_OF': '并发症',
      'ASSOCIATED_WITH': '相关',
    };

    const edgeLabel = g.append('g').selectAll('text')
      .data(simEdges)
      .join('text')
      .attr('font-size', 8)
      .attr('fill', (d: any) => getEdgeLabelColor(d))
      .attr('text-anchor', 'middle')
      .attr('pointer-events', 'none')
      .text((d: any) => relTypeLabels[d.relationship] || d.relationship);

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
        }) as any);

    node.append('circle')
      .attr('r', (d: any) => keyNodeIds.has(d.id) ? 24 : 18)
      .attr('fill', (d: any) => getKeyColor(d.id))
      .attr('stroke', (d: any) => keyNodeIds.has(d.id) ? '#0d9488' : '#d1d5db')
      .attr('stroke-width', 2)
      .attr('filter', (d: any) => keyNodeIds.has(d.id) ? 'drop-shadow(0 2px 4px rgba(20, 184, 166, 0.3))' : 'none');

    node.append('text')
      .attr('text-anchor', 'middle')
      .attr('dy', '-2')
      .attr('font-size', 10)
      .attr('font-weight', 'bold')
      .attr('fill', (d: any) => getKeyTextColor(d.id))
      .attr('pointer-events', 'none')
      .text((d: any) => d.name.length > 5 ? d.name.slice(0, 5) + '…' : d.name);

    node.append('text')
      .attr('text-anchor', 'middle')
      .attr('dy', '10')
      .attr('font-size', 7)
      .attr('fill', (d: any) => keyNodeIds.has(d.id) ? 'rgba(255,255,255,0.7)' : '#9ca3af')
      .attr('pointer-events', 'none')
      .text((d: any) => {
        const labels: Record<string, string> = {
          'Disease': '疾病', 'Symptom': '症状', 'Check': '检查',
          'Drug': '药物', 'Treatment': '治疗', 'Site': '部位',
        };
        return labels[d.entity_type] || d.entity_type;
      });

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

      // 在模拟过程中实时更新边界（用于最终缩放）
    });

    // 辅助函数：计算并应用自动缩放
    const applyAutoZoom = () => {
      if (!simNodes.length) return;

      // 计算节点边界框
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      simNodes.forEach((n: any) => {
        if (n.x !== undefined && n.y !== undefined) {
          minX = Math.min(minX, n.x);
          maxX = Math.max(maxX, n.x);
          minY = Math.min(minY, n.y);
          maxY = Math.max(maxY, n.y);
        }
      });

      // 边界框无效时的默认值
      if (!isFinite(minX) || !isFinite(maxX)) {
        minX = 0; maxX = width;
        minY = 0; maxY = height;
      }

      // 添加边距
      const padding = 60;
      const graphWidth = maxX - minX + padding * 2;
      const graphHeight = maxY - minY + padding * 2;

      // 计算缩放比例（确保图谱适合画布）
      const scaleX = width / graphWidth;
      const scaleY = height / graphHeight;
      const scale = Math.min(scaleX, scaleY, 1.2); // 最大不超过 1.2 倍，避免过大

      // 确保最小缩放
      const finalScale = Math.max(scale, 0.3);

      // 计算平移量（使图谱居中）
      const centerX = (minX + maxX) / 2;
      const centerY = (minY + maxY) / 2;
      const translateX = width / 2 - centerX * finalScale;
      const translateY = height / 2 - centerY * finalScale;

      // 应用变换
      svg.transition()
        .duration(400)
        .ease(d3.easeQuadOut)
        .call(zoom.transform as any, d3.zoomIdentity.translate(translateX, translateY).scale(finalScale));
    };

    // 模拟结束后自动缩放和居中
    simulation.on('end', applyAutoZoom);

    // 同时在 tick 过程中定期检查（确保即使 end 事件没触发也能缩放）
    let tickCount = 0;
    const maxTicks = 300;
    simulation.on('tick.maxTicks', () => {
      tickCount++;
      if (tickCount >= maxTicks) {
        simulation.stop();
        applyAutoZoom();
      }
    });

    return () => {
      simulation.stop();
      simulationRef.current = null;
    };
  }, [nodes, edges, keyNodeIds, keyEdges, width, height]);

  if (!nodes.length) {
    return (
      <div className="flex items-center justify-center w-full h-full text-on-surface-variant text-sm">
        <div className="text-center p-4">
          <Network size={32} className="mx-auto mb-2 text-gray-300" />
          <p>图谱推理模式已开启</p>
          <p>发送问题后将显示相关知识三元组</p>
          <p className="text-xs text-gray-400 mt-2">随着对话深入，图谱将逐步累积</p>
        </div>
      </div>
    );
  }

  return <svg ref={svgRef} width={width} height={height} className="w-full h-full" />;
}, (prevProps, nextProps) => {
  // 自定义比较函数：只有当数据真正改变时才重新渲染
  if (prevProps.width !== nextProps.width || prevProps.height !== nextProps.height) return false;
  if (prevProps.nodes.length !== nextProps.nodes.length) return false;
  if (prevProps.edges.length !== nextProps.edges.length) return false;

  const prevNodeIds = new Set(prevProps.nodes.map(n => n.id));
  const nextNodeIds = new Set(nextProps.nodes.map(n => n.id));
  if (prevNodeIds.size !== nextNodeIds.size) return false;
  for (const id of prevNodeIds) {
    if (!nextNodeIds.has(id)) return false;
  }

  const prevEdgeKeys = new Set(prevProps.edges.map(e => `${e.source}-${e.target}-${e.relationship}`));
  const nextEdgeKeys = new Set(nextProps.edges.map(e => `${e.source}-${e.target}-${e.relationship}`));
  if (prevEdgeKeys.size !== nextEdgeKeys.size) return false;
  for (const key of prevEdgeKeys) {
    if (!nextEdgeKeys.has(key)) return false;
  }

  // 比较 keyNodeIds
  if (prevProps.keyNodeIds.size !== nextProps.keyNodeIds.size) return false;
  for (const id of prevProps.keyNodeIds) {
    if (!nextProps.keyNodeIds.has(id)) return false;
  }

  // 比较 keyEdges
  if (prevProps.keyEdges && nextProps.keyEdges) {
    if (prevProps.keyEdges.size !== nextProps.keyEdges.size) return false;
    for (const key of prevProps.keyEdges) {
      if (!nextProps.keyEdges.has(key)) return false;
    }
  }

  return true;
});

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

  // 图谱推理右侧面板专用状态（与弹窗分开）
  const [isGraphReasoningPanelOpen, setIsGraphReasoningPanelOpen] = useState(false);
  const [hasGraphData, setHasGraphData] = useState(false); // 是否已收到图谱数据
  const [graphPanelWidth, setGraphPanelWidth] = useState(420); // 图谱面板宽度
  const isResizingRef = useRef(false); // 拖拽调整宽度状态

  const [reasoningNodes, setReasoningNodes] = useState<GraphNode[]>([]);
  const [reasoningEdges, setReasoningEdges] = useState<GraphEdge[]>([]);
  const [reasoningKeyNodeIds, setReasoningKeyNodeIds] = useState<Set<string>>(new Set());
  const [reasoningKeyEdgeIds, setReasoningKeyEdgeIds] = useState<Set<string>>(new Set());  // 关键边
  const [keyTriples, setKeyTriples] = useState<KeyTriple[]>([]);  // 关键三元组（带相似度）
  const [tripleCount, setTripleCount] = useState<number>(0);  // 三元组数量
  const [thresholdUsed, setThresholdUsed] = useState<number>(0.7);  // 使用的阈值
  const [accumulatedQuery, setAccumulatedQuery] = useState<string>('');  // 累积查询文本（用于图谱检索）

  // 待处理的图谱数据（回答完成后才更新到状态，避免回答过程中图谱跳动）
  const pendingGraphDataRef = useRef<{
    nodes: GraphNode[];
    edges: GraphEdge[];
    keyNodeIds: string[];
    keyEdgeIds: string[];
    keyTriples: KeyTriple[];
    tripleCount: number;
    thresholdUsed: number;
  } | null>(null);

  // 追踪用户是否手动关闭过面板（避免每次回答后自动打开）
  const userClosedPanelRef = useRef(false);

  // 累积图谱数据的 ref（用于在异步回调中获取最新值）
  const accumulatedDataRef = useRef<{
    nodes: GraphNode[];
    edges: GraphEdge[];
    keyTriples: KeyTriple[];
  }>({ nodes: [], edges: [], keyTriples: [] });

  // 同步 accumulatedDataRef 和状态
  useEffect(() => {
    accumulatedDataRef.current = {
      nodes: reasoningNodes,
      edges: reasoningEdges,
      keyTriples: keyTriples,
    };
  }, [reasoningNodes, reasoningEdges, keyTriples]);

  // 使用 useMemo 缓存图谱数据，避免输入时触发重新渲染
  const memoizedGraphData = useMemo(() => ({
    nodes: reasoningNodes,
    edges: reasoningEdges,
    keyNodeIds: reasoningKeyNodeIds,
    keyEdgeIds: reasoningKeyEdgeIds,
  }), [reasoningNodes, reasoningEdges, reasoningKeyNodeIds, reasoningKeyEdgeIds]);

  // 切换知识图谱推理模式
  const toggleGraphReasoning = () => {
    const newState = !isGraphReasoningEnabled;
    setIsGraphReasoningEnabled(newState);
    if (newState) {
      setShowGraphReasoningTip(true);
      setTimeout(() => setShowGraphReasoningTip(false), 4000);
      // 开启图谱模式时，重置手动关闭标记
      userClosedPanelRef.current = false;
      // 开启图谱模式时，立即打开面板（即使没有数据也显示空状态）
      setIsGraphReasoningPanelOpen(true);
    } else {
      // 关闭图谱模式时，完整重置所有图谱状态
      setIsGraphReasoningPanelOpen(false);
      setHasGraphData(false);
      userClosedPanelRef.current = false;
      setReasoningNodes([]);
      setReasoningEdges([]);
      setReasoningKeyNodeIds(new Set());
      setReasoningKeyEdgeIds(new Set());
      setKeyTriples([]);
      setTripleCount(0);
      setAccumulatedQuery('');  // 重置累积查询文本
      pendingGraphDataRef.current = null;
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

    // 图谱模式下：更新累积查询文本（拼接历史问题用于更全面的三元组检索）
    let newAccumulatedQuery = accumulatedQuery;
    if (isGraphReasoningEnabled) {
      newAccumulatedQuery = accumulatedQuery ? `${accumulatedQuery}；${userMsg}` : userMsg;
      setAccumulatedQuery(newAccumulatedQuery);
    }

    const newMessages: Message[] = [...messages, { role: 'user', content: userMsg, timestamp: Date.now() }];
    setMessages(newMessages);
    setIsLoading(true);
    setLoadingStep(isGraphReasoningEnabled ? '正在检索知识图谱...' : (selectedCases.length > 0 ? '正在加载指定病例...' : '正在检索相关病例...'));

    try {
      // Simulate loading steps for better UX
      setTimeout(() => setLoadingStep('正在生成回答...'), 1500);

      const response = await apiRequest<{
        session_id: string;
        content: string;
        sources: Source[];
        entities_mentioned: string[];
        graph_data?: {
          nodes: GraphNode[];
          edges: GraphEdge[];
          extracted_entities: string[];
          key_node_ids: string[];
          key_edge_ids?: string[];
          used_triples: {source: string; relation: string; target: string}[];
        };
        key_triples?: KeyTriple[];
        triple_count?: number;
        threshold_used?: number;
      }>('/chat/message', {
        method: 'POST',
        body: JSON.stringify({
          session_id: currentSessionId || null,
          message: userMsg,
          history: [],
          case_ids: selectedCases.map(c => c.id),
          graph_mode: isGraphReasoningEnabled,
          accumulated_query: isGraphReasoningEnabled ? newAccumulatedQuery : null,  // 发送累积查询文本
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

      // Handle graph data response
      console.log('[Debug] isGraphReasoningEnabled:', isGraphReasoningEnabled, 'has graph_data:', !!response.graph_data, 'has key_triples:', !!response.key_triples?.length);

      // 图谱推理模式：存储图谱数据到 pending，等回答完成后再更新状态
      // 统一使用实体名称作为节点 ID，确保格式一致
      if (isGraphReasoningEnabled) {
        console.log('[GraphReasoning] Received key_triples:', response.key_triples?.length || 0);

        // 如果有 key_triples，直接使用它们构建图谱数据
        if (response.key_triples && response.key_triples.length > 0) {
          // 从 key_triples 构建节点和边
          // 统一使用实体名称作为节点 ID（不使用 UUID 或 entity- 前缀）
          const nodeMap = new Map<string, { id: string; name: string; entity_type: string; mention_count: number }>();
          const edges: GraphEdge[] = [];
          const keyNodeIds: string[] = [];
          const keyEdgeIds: string[] = [];

          for (const triple of response.key_triples) {
            // 添加源节点 - 使用名称作为 ID
            if (!nodeMap.has(triple.source)) {
              nodeMap.set(triple.source, {
                id: triple.source,  // 直接使用名称作为 ID
                name: triple.source,
                entity_type: 'Entity',
                mention_count: 1,
              });
            }
            // 添加目标节点 - 使用名称作为 ID
            if (!nodeMap.has(triple.target)) {
              nodeMap.set(triple.target, {
                id: triple.target,  // 直接使用名称作为 ID
                name: triple.target,
                entity_type: 'Entity',
                mention_count: 1,
              });
            }

            // 添加边 - source/target 直接使用名称
            edges.push({
              source: triple.source,
              target: triple.target,
              relationship: triple.relation_type || triple.relation,  // 优先使用英文关系类型
              weight: triple.similarity,
            });

            // 记录关键节点和边
            keyNodeIds.push(triple.source, triple.target);
            // 使用英文关系类型构建边的 key，与后端 edges 格式一致
            const relType = (triple as any).relation_type || triple.relation;
            keyEdgeIds.push(`${triple.source}-${triple.target}-${relType}`);
          }

          pendingGraphDataRef.current = {
            nodes: Array.from(nodeMap.values()),
            edges: edges,
            keyNodeIds: [...new Set(keyNodeIds)],
            keyEdgeIds: keyEdgeIds,
            keyTriples: response.key_triples,
            tripleCount: response.triple_count || response.key_triples.length,
            thresholdUsed: response.threshold_used || 0.7,
          };
          console.log('[GraphReasoning] Built graph data from key_triples:', nodeMap.size, 'nodes,', edges.length, 'edges');
        } else if (response.graph_data && response.graph_data.nodes.length > 0) {
          // 回退：使用后端返回的 graph_data，但统一节点 ID 格式
          console.log('[GraphReasoning] Using graph_data from backend:', response.graph_data.nodes.length, 'nodes');

          // 转换：使用节点名称作为 ID
          const nodeIdToName = new Map<string, string>();
          const nodes: GraphNode[] = response.graph_data.nodes.map(n => {
            nodeIdToName.set(n.id, n.name);
            return {
              id: n.name,  // 使用名称作为 ID
              name: n.name,
              entity_type: n.entity_type,
              mention_count: n.mention_count,
            };
          });

          // 转换边的 source/target
          const edges: GraphEdge[] = response.graph_data.edges.map(e => ({
            source: nodeIdToName.get(e.source) || e.source,
            target: nodeIdToName.get(e.target) || e.target,
            relationship: e.relationship,
            weight: e.weight,
          }));

          // 转换 key_node_ids
          const keyNodeIds = (response.graph_data.key_node_ids || [])
            .map(id => nodeIdToName.get(id) || id);

          pendingGraphDataRef.current = {
            nodes: nodes,
            edges: edges,
            keyNodeIds: keyNodeIds,
            keyEdgeIds: response.graph_data.key_edge_ids || [],
            keyTriples: response.key_triples || [],
            tripleCount: response.triple_count || (response.key_triples?.length || 0),
            thresholdUsed: response.threshold_used || 0.7,
          };
        }
      } else if (response.entities_mentioned && response.entities_mentioned.length > 0) {
        // Default mode (non-graph): fetch subgraph for modal (entity highlighting view)
        // 注意：图谱推理模式下不执行此分支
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

      // 回答完成后，更新图谱数据（累积模式：新数据叠加到现有数据上）
      if (pendingGraphDataRef.current) {
        const data = pendingGraphDataRef.current;

        // 使用 ref 获取最新的累积数据（避免闭包问题）
        const currentData = accumulatedDataRef.current;

        // 累积节点（去重）
        const existingNodeIds = new Set(currentData.nodes.map(n => n.id));
        const newNodes = data.nodes.filter(n => !existingNodeIds.has(n.id));
        const allNodes = [...currentData.nodes, ...newNodes];

        // 累积边（去重）
        // 注意：边可能被 D3 修改过（source/target 从字符串变成对象），需要安全处理
        const getEdgeKey = (e: GraphEdge) => {
          const src = typeof e.source === 'string' ? e.source : (e.source as any).id;
          const tgt = typeof e.target === 'string' ? e.target : (e.target as any).id;
          return `${src}-${tgt}-${e.relationship}`;
        };
        const existingEdgeKeys = new Set(currentData.edges.map(getEdgeKey));
        const newEdges = data.edges.filter(e => !existingEdgeKeys.has(getEdgeKey(e)));

        // 重新构建所有边，确保 source/target 都是字符串 ID
        const allEdges = currentData.edges.map(e => ({
          source: typeof e.source === 'string' ? e.source : (e.source as any).id,
          target: typeof e.target === 'string' ? e.target : (e.target as any).id,
          relationship: e.relationship,
          weight: e.weight,
        })).concat(newEdges);

        // 本次查询的关键节点和边（高亮显示）
        const currentKeyNodeIds = new Set(data.keyNodeIds);
        const currentKeyEdgeIds = new Set(data.keyEdgeIds);

        // 累积三元组（去重，最新的在最前面）
        const existingTripleKeys = new Set(currentData.keyTriples.map(t => `${t.source}-${t.relation}-${t.target}`));
        const newTriples = data.keyTriples.filter(t => !existingTripleKeys.has(`${t.source}-${t.relation}-${t.target}`));
        const allTriples = [...newTriples, ...currentData.keyTriples];

        // 更新状态
        setReasoningNodes(allNodes);
        setReasoningEdges(allEdges);
        setReasoningKeyNodeIds(currentKeyNodeIds); // 本次查询的关键节点高亮
        setReasoningKeyEdgeIds(currentKeyEdgeIds); // 本次查询的关键边高亮
        setKeyTriples(allTriples);
        setTripleCount(allTriples.length);
        setThresholdUsed(data.thresholdUsed);
        pendingGraphDataRef.current = null;

        // 标记已收到图谱数据
        if (!hasGraphData) {
          setHasGraphData(true);
        }

        console.log('[GraphReasoning] Accumulated data:', allNodes.length, 'nodes,', allEdges.length, 'edges,', allTriples.length, 'triples');
      }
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

      // Entity type color map - updated for new knowledge graph
      const typeColors: Record<string, string> = {
        'Disease': '#ef4444',        // 红色 - 疾病
        'Symptom': '#f97316',        // 橙色 - 症状
        'Check': '#0e9f6e',          // 绿色 - 检查
        'Department': '#06b6d4',     // 青色 - 科室
        'Doctor': '#8b5cf6',         // 紫色 - 医生
        'Treatment': '#1a56db',      // 蓝色 - 治疗
        'Drug': '#a855f7',           // 紫红色 - 药物
        'Site': '#ec4899',           // 粉色 - 发病部位
        'Cause': '#d97706',          // 黄色 - 病因
        'Diagnosis': '#14b8a6',      // 青绿色 - 诊断
        'Prevention': '#22c55e',     // 绿色 - 预防
        'Complication': '#dc2626',   // 深红色 - 并发症
        'RelatedDisease': '#f43f5e', // 玫红色 - 相关疾病
        'Taboo': '#be123c',          // 深玫红 - 禁忌
        'RiskFactor': '#fbbf24',     // 金色 - 危险因素
        'Pathogenesis': '#7c3aed',   // 紫色 - 发病机制
        // Legacy types for backwards compatibility
        'Medication': '#8b5cf6',
        'Diagnostic_Test': '#0e9f6e',
        'Risk_Factor': '#d97706',
        'Procedure': '#06b6d4',
      };
      const getTypeColor = (entityType: string) => typeColors[entityType] || '#94a3b8';

      // Relationship type Chinese labels
      const relTypeLabels: Record<string, string> = {
        'HAS_SYMPTOM': '症状',
        'NEEDS_CHECK': '检查',
        'BELONGS_DEPARTMENT': '科室',
        'HAS_DOCTOR': '医生',
        'TREATED_BY': '治疗',
        'LOCATED_AT': '部位',
        'CAUSED_BY': '病因',
        'DIAGNOSED_BY': '诊断',
        'PREVENTED_BY': '预防',
        'HAS_COMPLICATION': '并发症',
        'RELATED_TO': '相关',
        'HAS_TABOO': '禁忌',
        'HAS_RISK_FACTOR': '危险因素',
        'HAS_PATHOGENESIS': '发病机制',
      };
      const getRelLabel = (relType: string) => relTypeLabels[relType] || relType;

      // Entity type Chinese labels
      const entityTypeLabels: Record<string, string> = {
        'Disease': '疾病',
        'Symptom': '症状',
        'Check': '检查',
        'Department': '科室',
        'Doctor': '医生',
        'Treatment': '治疗',
        'Drug': '药物',
        'Site': '部位',
        'Cause': '病因',
        'Diagnosis': '诊断',
        'Prevention': '预防',
        'Complication': '并发症',
        'RelatedDisease': '相关疾病',
        'Taboo': '禁忌',
        'RiskFactor': '危险因素',
        'Pathogenesis': '发病机制',
      };
      const getEntityTypeLabel = (entityType: string) => entityTypeLabels[entityType] || entityType;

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
        .text((d: any) => getRelLabel(d.relationship));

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
        .text((d: any) => getEntityTypeLabel(d.entity_type));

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
          {/* Main Chat Area - shrinks when reasoning panel is open */}
          <main className="flex-1 flex flex-col relative overflow-hidden transition-all duration-300"
            style={{ marginRight: isGraphReasoningPanelOpen ? graphPanelWidth : 0 }}
          >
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

          {/* Graph Modal - 弹窗形式，用于查看高亮实体的图谱 */}
          <AnimatePresence>
            {isGraphModalOpen && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 z-[100] flex items-center justify-center p-8 bg-black/50"
                onClick={() => setIsGraphModalOpen(false)}
              >
                <motion.div
                  initial={{ scale: 0.95, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.95, opacity: 0 }}
                  onClick={(e) => e.stopPropagation()}
                  className="w-full h-full max-w-5xl bg-white rounded-3xl shadow-2xl border border-outline-variant/10 overflow-hidden flex flex-col"
                >
                  <div className="p-6 border-b border-outline-variant/10 flex items-center justify-between">
                    <div>
                      <h2 className="text-xl font-bold text-primary font-headline">知识图谱</h2>
                      <p className="text-sm text-on-surface-variant">点击实体展开邻居节点</p>
                    </div>
                    <div className="flex gap-3 items-center">
                      <button
                        onClick={() => { setGraphNodes([]); setGraphEdges([]); setExpandedNodeIds(new Set()); setSelectedEntity(null); setGraphCenter(null); }}
                        className="px-4 py-1.5 rounded-lg text-xs font-bold bg-surface-container text-on-surface-variant hover:text-error transition-all"
                      >
                        重置图谱
                      </button>
                      <button
                        onClick={() => setIsGraphModalOpen(false)}
                        className="p-2 hover:bg-surface-container-high rounded-lg transition-colors"
                      >
                        <X size={20} className="text-on-surface-variant" />
                      </button>
                    </div>
                  </div>

                  <div className="flex-1 relative overflow-hidden p-4">
                    <GraphView isLarge={true} />
                  </div>

                  <div className="p-4 bg-surface-container-low border-t border-outline-variant/10">
                    <div className="flex gap-8 items-start">
                      <div className="flex-1">
                        <h3 className="text-lg font-bold text-primary">{selectedEntity || '选择一个实体'}</h3>
                        {selectedNode && (
                          <p className="text-on-surface-variant text-sm">
                            类型: {(() => {
                              const labels: Record<string, string> = {
                                'Disease': '疾病', 'Symptom': '症状', 'Check': '检查',
                                'Department': '科室', 'Doctor': '医生', 'Treatment': '治疗',
                                'Drug': '药物', 'Site': '部位', 'Cause': '病因',
                                'Diagnosis': '诊断', 'Prevention': '预防', 'Complication': '并发症',
                              };
                              return labels[selectedNode.entity_type] || selectedNode.entity_type;
                            })()} · 关联节点: {graphEdges.filter(e => e.source === selectedNode.id || e.target === selectedNode.id).length}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-x-3 gap-y-1">
                        {[
                          { type: '疾病', color: '#ef4444' },
                          { type: '症状', color: '#f97316' },
                          { type: '检查', color: '#0e9f6e' },
                          { type: '药物', color: '#8b5cf6' },
                          { type: '治疗', color: '#1a56db' },
                        ].map(({ type, color }) => (
                          <span key={type} className="flex items-center gap-1 text-xs text-on-surface-variant">
                            <span className="w-2.5 h-2.5 rounded-full inline-block flex-shrink-0" style={{ backgroundColor: color }} />
                            {type}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Graph Reasoning Panel - 右侧面板，显示推理路径 */}
          <AnimatePresence>
            {isGraphReasoningPanelOpen && (
              <motion.div
                key="reasoning-panel"
                initial={{ x: '100%' }}
                animate={{ x: 0 }}
                exit={{ x: '100%' }}
                transition={{ type: 'spring', damping: 25, stiffness: 200 }}
                className="fixed right-0 top-0 bottom-0 bg-white shadow-2xl border-l border-outline-variant/10 z-[100] flex flex-col"
                style={{ width: graphPanelWidth }}
              >
                {/* 拖拽调整宽度的手柄 - 整条左边线都可拖动 */}
                <div
                  className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize group z-10"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    isResizingRef.current = true;
                    const startX = e.clientX;
                    const startWidth = graphPanelWidth;

                    const handleMouseMove = (moveEvent: MouseEvent) => {
                      if (!isResizingRef.current) return;
                      const diff = startX - moveEvent.clientX;
                      const newWidth = Math.max(320, Math.min(800, startWidth + diff));
                      setGraphPanelWidth(newWidth);
                    };

                    const handleMouseUp = () => {
                      isResizingRef.current = false;
                      document.removeEventListener('mousemove', handleMouseMove);
                      document.removeEventListener('mouseup', handleMouseUp);
                    };

                    document.addEventListener('mousemove', handleMouseMove);
                    document.addEventListener('mouseup', handleMouseUp);
                  }}
                >
                  {/* 拖拽指示条 */}
                  <div className="absolute left-0.5 top-0 bottom-0 w-0.5 bg-transparent group-hover:bg-secondary/40 transition-colors" />
                </div>

                {/* Header */}
                <div className="p-4 border-b border-outline-variant/10 flex items-center justify-between bg-gradient-to-r from-secondary/5 to-primary/5">
                  <div className="flex items-center gap-3">
                    <div className="h-8 w-8 bg-secondary rounded-lg flex items-center justify-center text-white">
                      <Network size={16} />
                    </div>
                    <div>
                      <h2 className="text-lg font-bold text-secondary">图谱推理</h2>
                      <p className="text-xs text-on-surface-variant">推理路径可视化</p>
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      setIsGraphReasoningPanelOpen(false);
                      userClosedPanelRef.current = true;  // 标记用户手动关闭
                      // 不再调用 setIsGraphReasoningEnabled(false)
                      // 不再清空图谱数据，保留图谱供下次查看
                    }}
                    className="p-2 hover:bg-surface-container-high rounded-lg transition-colors"
                  >
                    <X size={20} className="text-on-surface-variant" />
                  </button>
                </div>

                {/* Reasoning Graph Visualization */}
                <div className="flex-1 relative overflow-hidden">
                  <ReasoningD3Graph
                    width={graphPanelWidth - 20}
                    height={300}
                    nodes={memoizedGraphData.nodes}
                    edges={memoizedGraphData.edges}
                    keyNodeIds={memoizedGraphData.keyNodeIds}
                    keyEdges={memoizedGraphData.keyEdgeIds}
                  />
                </div>

                {/* Key Triples - with similarity scores */}
                <div className="p-4 bg-surface-container-low border-t border-outline-variant/10">
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="text-sm font-bold text-secondary">关键三元组</h3>
                    {tripleCount > 0 && (
                      <span className="text-xs text-on-surface-variant">
                        共 {tripleCount} 条 · 阈值 {thresholdUsed.toFixed(2)}
                      </span>
                    )}
                  </div>
                  {keyTriples.length > 0 ? (
                    <div className="space-y-2 max-h-48 overflow-y-auto">
                      {keyTriples.map((triple, i) => (
                        <div key={i} className="flex items-center gap-2 text-xs bg-white rounded-lg p-2 border border-outline-variant/10">
                          <span className="font-medium text-primary">{triple.source}</span>
                          <span className="text-gray-400 shrink-0">--[{triple.relation}]--&gt;</span>
                          <span className="font-medium text-primary">{triple.target}</span>
                          <span className="ml-auto px-1.5 py-0.5 bg-secondary/10 text-secondary rounded text-[10px] font-bold shrink-0">
                            {(triple.similarity * 100).toFixed(0)}%
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-on-surface-variant/60">
                      发送问题后，AI 将基于知识图谱语义检索相关知识三元组
                    </p>
                  )}

                  {/* Similarity threshold explanation */}
                  {keyTriples.length > 0 && (
                    <div className="mt-3 pt-3 border-t border-outline-variant/10">
                      <p className="text-xs text-on-surface-variant">
                        <span className="font-medium">相似度说明：</span>
                        数值表示三元组与问题的语义相关程度。相似度 ≥ {thresholdUsed.toFixed(2)} 的三元组被用于回答。
                      </p>
                    </div>
                  )}

                  {/* Legend */}
                  <div className="mt-3 pt-3 border-t border-outline-variant/10">
                    <div className="flex flex-wrap gap-x-3 gap-y-1">
                      <span className="flex items-center gap-1 text-xs text-on-surface-variant">
                        <span className="w-3 h-3 rounded-full bg-secondary inline-block flex-shrink-0" />
                        关键节点
                      </span>
                      <span className="flex items-center gap-1 text-xs text-on-surface-variant">
                        <span className="w-3 h-3 rounded-full bg-gray-300 inline-block flex-shrink-0" />
                        辅助节点
                      </span>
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
