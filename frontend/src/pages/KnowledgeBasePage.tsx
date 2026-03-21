import React, { useState, useEffect, useRef } from 'react';
import { Sidebar, TopNav, DEPARTMENTS } from '../components/Layout';
import {
  Search,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  X,
  Database,
  User,
  Upload,
  AlertCircle,
  Loader2,
  FileText,
  Stethoscope,
  Pill,
  ClipboardList,
  Trash2,
  CheckCircle,
  Lightbulb,
  FileUp,
  Brain,
} from 'lucide-react';
import { apiRequest } from '../services/api';
import { motion, AnimatePresence } from 'framer-motion';
import { useSearchParams } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';

interface ClinicalCase {
  id: string;
  title: string;
  case_number: number | null;
  department: string;
  source_type: 'system' | 'user';
  user_id: string | null;
  source_file: string | null;
  processing_status: 'pending' | 'parsing' | 'extracting' | 'completed' | 'failed';
  processing_error: string | null;
  patient_age: number | null;
  patient_gender: string | null;
  diseases: string[] | null;
  key_treatments: string[] | null;
  summary: string | null;
  learning_points: string | null;
  created_at: string;
}

interface CaseDetail extends ClinicalCase {
  patient_height: number | null;
  patient_weight: number | null;
  patient_bmi: number | null;
  chief_complaint: string | null;
  present_illness: string | null;
  past_history: string | null;
  diagnostic_basis: string | null;
  key_findings: string | null;
  complications: string[] | null;
  admission_diagnosis: string[] | null;
  discharge_diagnosis: string[] | null;
  raw_markdown: string | null;
  images: string[] | null;
}

interface ApiConfigStatus {
  has_mineru_api: boolean;
  has_llm_api: boolean;
  llm_api_base: string | null;
  llm_model: string | null;
}

const DepartmentIcon = ({ deptId }: { deptId: string }) => {
  const dept = DEPARTMENTS.find(d => d.id === deptId) || DEPARTMENTS[0];
  const IconComponent = dept.icon;
  return (
    <div className={`p-2.5 rounded-lg bg-surface-container-high ${dept.color}`}>
      <IconComponent size={24} />
    </div>
  );
};

const SourceTypeBadge = ({ sourceType }: { sourceType: 'system' | 'user' }) => {
  if (sourceType === 'system') {
    return (
      <div className="flex items-center gap-1 text-blue-600 text-[10px]">
        <Database size={10} />
        <span>系统默认</span>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-1 text-green-600 text-[10px]">
      <User size={10} />
      <span>我的上传</span>
    </div>
  );
};

const ProcessingBadge = ({ status, error }: { status: string; error?: string | null }) => {
  if (status === 'completed') {
    return <span className="text-[10px] text-secondary font-medium">处理完成</span>;
  }
  if (status === 'failed') {
    return (
      <span className="text-[10px] text-error font-medium flex items-center gap-1" title={error || ''}>
        <AlertCircle size={10} />
        处理失败
      </span>
    );
  }
  if (status === 'parsing' || status === 'extracting') {
    return (
      <span className="text-[10px] text-primary font-medium flex items-center gap-1">
        <Loader2 size={10} className="animate-spin" />
        {status === 'parsing' ? '解析中...' : '提取中...'}
      </span>
    );
  }
  return <span className="text-[10px] text-outline font-medium">等待处理</span>;
};

// Collapsible Original Content Component
const CollapsibleOriginalContent = ({ rawMarkdown }: { rawMarkdown: string | null }) => {
  const [expanded, setExpanded] = useState(false);

  if (!rawMarkdown) return null;

  return (
    <div className="mt-4">
      <button
        onClick={() => setExpanded(!expanded)}
        className="flex items-center gap-2 text-primary font-medium hover:opacity-80 transition-opacity"
      >
        <ChevronDown
          size={18}
          className={`transform transition-transform ${expanded ? 'rotate-180' : ''}`}
        />
        {expanded ? '收起原文' : '展开原文'}
      </button>

      {expanded && (
        <div className="mt-4 p-4 bg-gray-50 rounded-lg border border-gray-200">
          <MarkdownRenderer content={rawMarkdown} />
        </div>
      )}
    </div>
  );
};

const DocumentCard = ({ c, deptId, onView, onDelete }: { c: ClinicalCase; deptId: string; onView: (id: string) => void; onDelete: (id: string) => void }) => {
  return (
    <div className="bg-white p-6 rounded-2xl shadow-sm border border-outline-variant/10 flex flex-col justify-between hover:shadow-md transition-all">
      <div>
        <div className="flex justify-between items-start mb-3">
          <DepartmentIcon deptId={deptId} />
          <div className="flex items-center gap-2">
            {c.case_number && (
              <span className="text-[10px] text-outline font-semibold bg-surface-container px-2 py-1 rounded">
                病例 {c.case_number}
              </span>
            )}
            {/* 删除按钮 - 只对用户上传的病例显示 */}
            {c.source_type === 'user' && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  if (confirm('确定要删除这个病例吗？')) {
                    onDelete(c.id);
                  }
                }}
                className="p-1.5 rounded-lg hover:bg-error/10 text-on-surface-variant hover:text-error transition-colors"
                title="删除"
              >
                <Trash2 size={14} />
              </button>
            )}
          </div>
        </div>
        <h3 className="font-headline text-base font-bold mb-3 line-clamp-2">{c.title}</h3>

        {/* Patient info */}
        {(c.patient_age || c.patient_gender) && (
          <p className="text-on-surface-variant text-xs mb-2">
            患者：{c.patient_gender || ''}{c.patient_age ? `${c.patient_age}岁` : ''}
          </p>
        )}

        {/* Diseases tags */}
        {c.diseases && c.diseases.length > 0 && (
          <div className="flex flex-wrap gap-1 mb-2">
            {c.diseases.slice(0, 3).map((d, i) => (
              <span key={i} className="text-[10px] px-2 py-0.5 rounded-full bg-error/10 text-error font-medium">
                {d}
              </span>
            ))}
            {c.diseases.length > 3 && (
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-surface-container text-on-surface-variant">
                +{c.diseases.length - 3}
              </span>
            )}
          </div>
        )}

        {/* Key treatments */}
        {c.key_treatments && c.key_treatments.length > 0 && (
          <div className="flex flex-wrap gap-1 mb-2">
            {c.key_treatments.slice(0, 3).map((t, i) => (
              <span key={i} className="text-[10px] px-2 py-0.5 rounded-full bg-primary/10 text-primary font-medium">
                {t}
              </span>
            ))}
            {c.key_treatments.length > 3 && (
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-surface-container text-on-surface-variant">
                +{c.key_treatments.length - 3}
              </span>
            )}
          </div>
        )}

        {/* Learning points preview */}
        {c.learning_points && (
          <p className="text-on-surface-variant text-xs line-clamp-2 mt-2">
            💡 {c.learning_points}
          </p>
        )}
      </div>

      <div className="flex items-center justify-between pt-4 border-t border-outline-variant/5 mt-3">
        <SourceTypeBadge sourceType={c.source_type} />
        <button
          onClick={() => onView(c.id)}
          disabled={c.processing_status !== 'completed'}
          className="text-primary font-bold rounded-lg text-sm flex items-center gap-1 hover:opacity-90 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          查看
          <ArrowRight size={14} />
        </button>
      </div>
    </div>
  );
};

// Markdown renderer with KaTeX math support
const MarkdownRenderer = ({ content }: { content: string | null }) => {
  if (!content) return null;

  // 预处理：过滤掉空的图片引用
  let processedContent = content.replace(/!\[([^\]]*)\]\(\s*\)/g, '');

  // 预处理：将特殊Unicode字符从LaTeX公式中移除（如‰等）
  // 这些字符在LaTeX中不支持，需要转为普通文本
  processedContent = processedContent.replace(/\$([^$]*)‰([^$]*)\$/g, '$1‰$2');
  processedContent = processedContent.replace(/\$\$([^$]*)‰([^$]*)\$\$/g, '$$$1‰$2$$');

  return (
    <div className="markdown-content prose prose-sm max-w-none">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[
          rehypeKatex,
          {
            strict: false,  // 关闭严格模式，忽略无法识别的字符
            trust: true,    // 信任所有命令
            throwOnError: false,  // 遇到错误时不抛出
            displayMode: false,
          }
        ]]}
        components={{
          // Custom image rendering - 不使用figure避免HTML嵌套问题
          img: ({ src, alt, ...props }) => {
            // 跳过空src
            if (!src) return null;

            // 处理相对路径 - 转换为后端URL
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
                className="max-w-full h-auto rounded-lg shadow-sm my-4 cursor-pointer hover:shadow-md transition-shadow"
                loading="lazy"
                onClick={() => {
                  if (imgSrc) window.open(imgSrc, '_blank');
                }}
                onError={(e) => {
                  // 图片加载失败时隐藏
                  e.currentTarget.style.display = 'none';
                }}
                {...props}
              />
            );
          },
          // Custom table rendering
          table: ({ children }) => (
            <div className="overflow-x-auto my-4">
              <table className="min-w-full border-collapse border border-gray-300">{children}</table>
            </div>
          ),
          // Custom heading rendering
          h1: ({ children }) => <h1 className="text-2xl font-bold mt-6 mb-3 text-gray-900">{children}</h1>,
          h2: ({ children }) => <h2 className="text-xl font-bold mt-5 mb-2 text-gray-900">{children}</h2>,
          h3: ({ children }) => <h3 className="text-lg font-bold mt-4 mb-2 text-gray-900">{children}</h3>,
          // Custom paragraph rendering
          p: ({ children }) => <p className="my-2 leading-relaxed text-gray-700">{children}</p>,
          // Custom list rendering
          ul: ({ children }) => <ul className="list-disc list-inside my-2 space-y-1">{children}</ul>,
          ol: ({ children }) => <ol className="list-decimal list-inside my-2 space-y-1">{children}</ol>,
          // Custom link rendering
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">
              {children}
            </a>
          ),
        }}
      >
        {processedContent}
      </ReactMarkdown>
    </div>
  );
};

export const KnowledgeBasePage = () => {
  const [searchParams] = useSearchParams();
  const departmentId = searchParams.get('department') || 'cardiovascular';
  const currentDepartment = DEPARTMENTS.find(d => d.id === departmentId) || DEPARTMENTS[0];

  const [cases, setCases] = useState<ClinicalCase[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit] = useState(12);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [selectedCase, setSelectedCase] = useState<CaseDetail | null>(null);
  const [isCaseLoading, setIsCaseLoading] = useState(false);

  // Upload state
  const [apiStatus, setApiStatus] = useState<ApiConfigStatus | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadMessage, setUploadMessage] = useState('');
  const [uploadStep, setUploadStep] = useState<string>('');
  const [showUploadModal, setShowUploadModal] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Processing notification state
  const [processingCount, setProcessingCount] = useState(0);
  const [showNotification, setShowNotification] = useState(false);
  const [notificationMessage, setNotificationMessage] = useState('');
  const pollingRef = useRef<NodeJS.Timeout | null>(null);
  const lastCheckTimeRef = useRef<string | null>(null);

  // 检查处理状态
  const checkProcessingStatus = async () => {
    try {
      const data = await apiRequest<{ cases: ClinicalCase[]; total: number }>(
        `/cases?limit=10&department=${departmentId}`
      );

      // 找出正在处理的病例
      const processing = data.cases.filter(
        c => c.source_type === 'user' &&
        (c.processing_status === 'parsing' || c.processing_status === 'extracting' || c.processing_status === 'pending')
      );

      // 找出新完成的病例（比上次检查时间更新的）
      const completed = data.cases.filter(
        c => c.source_type === 'user' &&
        c.processing_status === 'completed' &&
        c.created_at &&
        (!lastCheckTimeRef.current || c.created_at > lastCheckTimeRef.current)
      );

      setProcessingCount(processing.length);

      // 如果有新完成的病例，显示通知
      if (completed.length > 0 && lastCheckTimeRef.current) {
        setNotificationMessage(`PDF 解析完成！成功处理 ${completed.length} 个病例`);
        setShowNotification(true);
        setShowUploadModal(false);
        // 刷新列表
        fetchCases(page, search, departmentId);
      }

      // 更新最后检查时间
      if (data.cases.length > 0) {
        lastCheckTimeRef.current = new Date().toISOString();
      }

      // 如果没有正在处理的病例，停止轮询
      if (processing.length === 0 && pollingRef.current) {
        clearInterval(pollingRef.current);
        pollingRef.current = null;
      }
    } catch (err) {
      console.error('Failed to check processing status:', err);
    }
  };

  // 开始轮询
  const startPolling = () => {
    if (pollingRef.current) return; // 已经在轮询中

    lastCheckTimeRef.current = new Date().toISOString();

    // 每5秒检查一次
    pollingRef.current = setInterval(checkProcessingStatus, 5000);

    // 立即检查一次
    checkProcessingStatus();
  };

  // 清理轮询
  useEffect(() => {
    return () => {
      if (pollingRef.current) {
        clearInterval(pollingRef.current);
      }
    };
  }, []);

  // 通知自动消失
  useEffect(() => {
    if (showNotification) {
      const timer = setTimeout(() => {
        setShowNotification(false);
      }, 5000);
      return () => clearTimeout(timer);
    }
  }, [showNotification]);

  // Handle case query parameter from URL (for navigation from chat)
  useEffect(() => {
    const caseId = searchParams.get('case');
    if (caseId) {
      handleViewCase(caseId);
    }
  }, [searchParams]);

  const fetchCases = async (p: number, q: string, dept: string) => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(p),
        limit: String(limit),
        department: dept,
        ...(q ? { search: q } : {}),
      });
      const data = await apiRequest<{ cases: ClinicalCase[]; total: number; page: number }>(
        `/cases?${params}`
      );
      setCases(data.cases);
      setTotal(data.total);
      setPage(data.page);
    } catch {
      setCases([]);
    } finally {
      setIsLoading(false);
    }
  };

  const fetchApiStatus = async () => {
    try {
      const status = await apiRequest<ApiConfigStatus>('/api-config/status');
      setApiStatus(status);
    } catch {
      setApiStatus(null);
    }
  };

  useEffect(() => {
    fetchCases(1, search, departmentId);
    fetchApiStatus();
  }, [search, departmentId]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setSearch(searchInput);
  };

  const handleViewCase = async (caseId: string) => {
    setIsCaseLoading(true);
    try {
      const data = await apiRequest<CaseDetail>(`/cases/${caseId}`);
      setSelectedCase(data);
    } catch {
      setSelectedCase(null);
    } finally {
      setIsCaseLoading(false);
    }
  };

  const handleDeleteCase = async (caseId: string) => {
    try {
      await apiRequest(`/upload/cases/${caseId}`, { method: 'DELETE' });
      // 刷新列表
      fetchCases(page, search, departmentId);
      // 如果正在查看的病例被删除，关闭详情
      if (selectedCase?.id === caseId) {
        setSelectedCase(null);
      }
    } catch (err: any) {
      alert(`删除失败: ${err.message || '未知错误'}`);
    }
  };

  const handleUploadClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.name.toLowerCase().endsWith('.pdf')) {
      setUploadMessage('只支持 PDF 文件');
      return;
    }

    // 检查文件大小
    const fileSizeMB = file.size / 1024 / 1024;
    if (fileSizeMB > 60) {
      setUploadMessage(`文件过大 (${fileSizeMB.toFixed(1)}MB)，最大支持 60MB`);
      return;
    }

    setIsUploading(true);
    setShowUploadModal(true);
    setUploadStep('正在上传文件...');
    setUploadMessage('');

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('department', departmentId);

      console.log('[Upload] Starting upload:', file.name, 'size:', fileSizeMB.toFixed(1), 'MB');

      // Step 1: Upload
      setTimeout(() => setUploadStep('文件上传中...'), 500);

      const response = await apiRequest<{ message: string; task_id: string }>(
        '/upload/upload',
        {
          method: 'POST',
          body: formData,
        },
        true // isFormData
      );

      console.log('[Upload] Response:', response);

      // Step 2: Parsing
      setUploadStep('MinerU 解析 PDF 中...');

      // Start polling check processing status
      startPolling();

      // Update step while polling
      const stepInterval = setInterval(() => {
        setUploadStep(prev => {
          if (prev.includes('解析')) return '正在提取病例内容...';
          if (prev.includes('提取')) return '正在生成 AI 分析...';
          if (prev.includes('AI')) return '正在生成向量索引...';
          return prev;
        });
      }, 5000);

      // Stop interval after 2 minutes max
      setTimeout(() => clearInterval(stepInterval), 120000);

    } catch (err: any) {
      console.error('[Upload] Error:', err);
      let errorMsg = '上传失败';
      if (err.message) {
        if (err.message.includes('Failed to fetch')) {
          errorMsg = '网络连接失败，请检查网络后重试';
        } else if (err.message.includes('timeout') || err.message.includes('超时')) {
          errorMsg = '请求超时，请稍后重试';
        } else {
          errorMsg = err.message;
        }
      }
      setUploadMessage(errorMsg);
      setShowUploadModal(false);
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const totalPages = Math.ceil(total / limit);

  return (
    <div className="flex min-h-screen bg-surface">
      <Sidebar />
      <div className="flex-1 flex flex-col lg:ml-72">
        <TopNav />

        {/* 处理完成通知 */}
        <AnimatePresence>
          {showNotification && (
            <motion.div
              initial={{ opacity: 0, y: -20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="fixed top-16 right-4 z-50 max-w-sm"
            >
              <div className="bg-secondary text-white px-4 py-3 rounded-lg shadow-lg flex items-center gap-3">
                <CheckCircle size={20} />
                <div className="flex-1">
                  <p className="font-medium text-sm">{notificationMessage}</p>
                </div>
                <button
                  onClick={() => setShowNotification(false)}
                  className="p-1 hover:bg-white/20 rounded transition-colors"
                >
                  <X size={16} />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* 处理中指示器 */}
        {processingCount > 0 && (
          <div className="fixed bottom-4 right-4 z-50">
            <div className="bg-primary text-white px-4 py-3 rounded-lg shadow-lg flex items-center gap-3">
              <Loader2 size={18} className="animate-spin" />
              <span className="text-sm font-medium">正在处理 {processingCount} 个病例...</span>
            </div>
          </div>
        )}

        <main className="flex-1 p-8 lg:p-12">
          <div className="max-w-7xl mx-auto mb-10">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
              <div>
                <h1 className="font-headline text-4xl font-extrabold text-on-surface tracking-tight mb-2">
                  {currentDepartment.name}病例库
                </h1>
                <p className="text-on-surface-variant font-body">
                  阜外深圳医院{currentDepartment.name}病例精解 · 共 {total} 个病例
                </p>
              </div>
              <div className="flex gap-4 items-center">
                {/* Upload button */}
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileUpload}
                  accept=".pdf"
                  className="hidden"
                />
                <button
                  onClick={handleUploadClick}
                  disabled={isUploading}
                  className="flex items-center gap-2 px-4 py-2 bg-primary text-white rounded-lg font-bold hover:opacity-90 transition-opacity disabled:opacity-60"
                >
                  {isUploading ? (
                    <Loader2 size={18} className="animate-spin" />
                  ) : (
                    <Upload size={18} />
                  )}
                  上传 PDF
                </button>

                <form onSubmit={handleSearch} className="relative w-full md:w-64">
                  <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-outline" size={18} />
                  <input
                    className="w-full pl-10 pr-4 py-2.5 bg-surface-container-high border-none rounded-xl focus:ring-2 focus:ring-primary focus:bg-white transition-all outline-none text-sm"
                    placeholder="搜索病例..."
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                  />
                </form>
              </div>
            </div>

            {/* Upload message */}
            {uploadMessage && (
              <div className={`mt-4 px-4 py-3 rounded-lg text-sm font-medium flex items-center gap-2 ${uploadMessage.includes('失败') || uploadMessage.includes('请先') ? 'bg-error/10 text-error' : 'bg-secondary/10 text-secondary'}`}>
                {uploadMessage.includes('失败') || uploadMessage.includes('请先') ? (
                  <AlertCircle size={16} />
                ) : (
                  <Loader2 size={16} className={uploadMessage.includes('处理') ? 'animate-spin' : ''} />
                )}
                {uploadMessage}
              </div>
            )}
          </div>

          <div className="max-w-7xl mx-auto">
            {isLoading ? (
              <div className="py-20 text-center text-on-surface-variant">加载中...</div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-12">
                {cases.map((c) => (
                  <DocumentCard key={c.id} c={c} deptId={departmentId} onView={handleViewCase} onDelete={handleDeleteCase} />
                ))}
                {cases.length === 0 && (
                  <div className="col-span-4 py-20 text-center text-on-surface-variant">
                    {search ? `未找到"${search}"的相关病例` : '暂无病例数据，点击上方"上传 PDF"添加病例'}
                  </div>
                )}
              </div>
            )}

            {totalPages > 1 && (
              <div className="flex flex-col items-center gap-6 py-8 border-t border-outline-variant/20">
                <div className="flex items-center gap-4 text-sm font-medium">
                  <button
                    onClick={() => fetchCases(page - 1, search, departmentId)}
                    disabled={page <= 1}
                    className="w-8 h-8 flex items-center justify-center rounded-lg border border-outline-variant text-outline hover:border-primary transition-colors disabled:opacity-40"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <span className="text-on-surface-variant">
                    第 <span className="text-on-surface font-bold">{page}</span> 页，共 {totalPages} 页
                  </span>
                  <button
                    onClick={() => fetchCases(page + 1, search, departmentId)}
                    disabled={page >= totalPages}
                    className="w-8 h-8 flex items-center justify-center rounded-lg border border-outline-variant text-primary hover:bg-surface-container-high transition-colors disabled:opacity-40"
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>
            )}
          </div>
        </main>
      </div>

      {/* Upload Progress Modal */}
      <AnimatePresence>
        {showUploadModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-2xl shadow-xl max-w-md w-full p-8"
            >
              <div className="flex flex-col items-center text-center">
                <div className="w-16 h-16 bg-primary/10 rounded-full flex items-center justify-center mb-4">
                  <FileUp size={32} className="text-primary animate-pulse" />
                </div>
                <h3 className="font-headline text-xl font-bold text-on-surface mb-2">正在处理 PDF</h3>
                <p className="text-on-surface-variant text-sm mb-6">{uploadStep}</p>

                {/* Progress Steps */}
                <div className="w-full space-y-3">
                  <div className="flex items-center gap-3 text-sm">
                    <div className={`w-6 h-6 rounded-full flex items-center justify-center ${uploadStep.includes('上传') ? 'bg-primary text-white' : 'bg-surface-container-high text-on-surface-variant'}`}>
                      {uploadStep.includes('上传') ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle size={14} />}
                    </div>
                    <span className={uploadStep.includes('上传') ? 'text-primary font-medium' : 'text-on-surface-variant'}>文件上传</span>
                  </div>
                  <div className="flex items-center gap-3 text-sm">
                    <div className={`w-6 h-6 rounded-full flex items-center justify-center ${uploadStep.includes('解析') ? 'bg-primary text-white' : uploadStep.includes('提取') || uploadStep.includes('AI') || uploadStep.includes('向量') ? 'bg-secondary text-white' : 'bg-surface-container-high text-on-surface-variant'}`}>
                      {uploadStep.includes('解析') ? <Loader2 size={14} className="animate-spin" /> : (uploadStep.includes('提取') || uploadStep.includes('AI') || uploadStep.includes('向量')) ? <CheckCircle size={14} /> : <FileText size={14} />}
                    </div>
                    <span className={uploadStep.includes('解析') ? 'text-primary font-medium' : 'text-on-surface-variant'}>MinerU 解析</span>
                  </div>
                  <div className="flex items-center gap-3 text-sm">
                    <div className={`w-6 h-6 rounded-full flex items-center justify-center ${uploadStep.includes('提取') ? 'bg-primary text-white' : uploadStep.includes('AI') || uploadStep.includes('向量') ? 'bg-secondary text-white' : 'bg-surface-container-high text-on-surface-variant'}`}>
                      {uploadStep.includes('提取') ? <Loader2 size={14} className="animate-spin" /> : uploadStep.includes('AI') || uploadStep.includes('向量') ? <CheckCircle size={14} /> : <Stethoscope size={14} />}
                    </div>
                    <span className={uploadStep.includes('提取') ? 'text-primary font-medium' : 'text-on-surface-variant'}>病例提取</span>
                  </div>
                  <div className="flex items-center gap-3 text-sm">
                    <div className={`w-6 h-6 rounded-full flex items-center justify-center ${uploadStep.includes('AI') || uploadStep.includes('向量') ? 'bg-primary text-white' : 'bg-surface-container-high text-on-surface-variant'}`}>
                      {uploadStep.includes('AI') || uploadStep.includes('向量') ? <Loader2 size={14} className="animate-spin" /> : <Brain size={14} />}
                    </div>
                    <span className={uploadStep.includes('AI') || uploadStep.includes('向量') ? 'text-primary font-medium' : 'text-on-surface-variant'}>AI 分析 & 向量化</span>
                  </div>
                </div>

                <p className="text-xs text-on-surface-variant mt-6">
                  请勿关闭此页面，处理完成后将自动显示结果
                </p>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Case Detail Modal */}
      <AnimatePresence>
        {selectedCase && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
            onClick={() => setSelectedCase(null)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-xl max-w-4xl w-full max-h-[90vh] overflow-y-auto"
            >
              <div className="sticky top-0 bg-white border-b border-outline-variant/10 p-6 flex items-center justify-between z-10">
                <div>
                  <h2 className="font-headline text-2xl font-bold text-on-surface">
                    {selectedCase.title}
                  </h2>
                  <div className="flex items-center gap-4 mt-2 text-sm text-on-surface-variant">
                    {selectedCase.case_number && <span>病例 {selectedCase.case_number}</span>}
                    {selectedCase.patient_gender && selectedCase.patient_age && (
                      <span>患者：{selectedCase.patient_gender}{selectedCase.patient_age}岁</span>
                    )}
                    <SourceTypeBadge sourceType={selectedCase.source_type} />
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {/* 删除按钮 - 只对用户上传的病例显示 */}
                  {selectedCase.source_type === 'user' && (
                    <button
                      onClick={() => {
                        if (confirm('确定要删除这个病例吗？')) {
                          handleDeleteCase(selectedCase.id);
                        }
                      }}
                      className="flex items-center gap-1 px-3 py-2 rounded-lg bg-error/10 text-error hover:bg-error/20 transition-colors text-sm font-medium"
                    >
                      <Trash2 size={16} />
                      删除
                    </button>
                  )}
                  <button
                    onClick={() => setSelectedCase(null)}
                    className="p-2 hover:bg-surface-container-high rounded-lg transition-colors"
                  >
                    <X size={24} className="text-on-surface-variant" />
                  </button>
                </div>
              </div>

              <div className="p-6 space-y-6">
                {isCaseLoading ? (
                  <div className="py-12 text-center text-on-surface-variant">加载中...</div>
                ) : (
                  <>
                    {/* Key Medical Info */}
                    {(selectedCase.diseases?.length || selectedCase.key_treatments?.length) && (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {selectedCase.diseases && selectedCase.diseases.length > 0 && (
                          <div className="bg-error/5 rounded-xl p-4">
                            <div className="flex items-center gap-2 mb-3">
                              <Stethoscope size={18} className="text-error" />
                              <h3 className="font-bold text-error">诊断疾病</h3>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {selectedCase.diseases.map((d, i) => (
                                <span key={i} className="px-3 py-1 rounded-full bg-error/10 text-error text-sm font-medium">
                                  {d}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        {selectedCase.key_treatments && selectedCase.key_treatments.length > 0 && (
                          <div className="bg-primary/5 rounded-xl p-4">
                            <div className="flex items-center gap-2 mb-3">
                              <Pill size={18} className="text-primary" />
                              <h3 className="font-bold text-primary">关键诊疗</h3>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {selectedCase.key_treatments.map((t, i) => (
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
                    {selectedCase.chief_complaint && (
                      <div className="bg-surface-container-low rounded-xl p-4">
                        <div className="flex items-center gap-2 mb-2">
                          <ClipboardList size={18} className="text-on-surface-variant" />
                          <h3 className="font-bold">主诉</h3>
                        </div>
                        <p className="text-on-surface">{selectedCase.chief_complaint}</p>
                      </div>
                    )}

                    {/* Key Findings */}
                    {selectedCase.key_findings && (
                      <div className="bg-secondary/5 rounded-xl p-4">
                        <h3 className="font-bold text-secondary mb-2">关键发现</h3>
                        <p className="text-on-surface-variant leading-relaxed">{selectedCase.key_findings}</p>
                      </div>
                    )}

                    {/* Learning Points */}
                    {selectedCase.learning_points && (
                      <div className="bg-amber-50 rounded-xl p-4 border border-amber-200">
                        <div className="flex items-center gap-2 mb-2">
                          <Lightbulb size={18} className="text-amber-600" />
                          <h3 className="font-bold text-amber-700">学习要点</h3>
                        </div>
                        <p className="text-amber-900 leading-relaxed">{selectedCase.learning_points}</p>
                      </div>
                    )}

                    {/* Diagnostic Basis */}
                    {selectedCase.diagnostic_basis && (
                      <div>
                        <h3 className="font-headline text-lg font-bold text-on-surface mb-3">诊断依据</h3>
                        <p className="text-on-surface-variant leading-relaxed">{selectedCase.diagnostic_basis}</p>
                      </div>
                    )}

                    {/* Collapsible Original Content */}
                    <CollapsibleOriginalContent rawMarkdown={selectedCase.raw_markdown} />
                  </>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};