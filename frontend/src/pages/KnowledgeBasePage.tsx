import React, { useState, useEffect } from 'react';
import { Sidebar, TopNav } from '../components/Layout';
import {
  Search,
  Heart,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  FileText,
  X,
} from 'lucide-react';
import { apiRequest } from '../services/api';
import { motion, AnimatePresence } from 'framer-motion';

interface ClinicalCase {
  id: string;
  case_number: number;
  case_title: string;
  source_file: string;
  sub_cases_count: number;
}

interface CaseDetail extends ClinicalCase {
  full_content: string;
  sections: Array<{
    id: string;
    sub_case_number: number;
    section_type: string;
    content: string;
    content_length: number;
  }>;
}

const DocumentCard = ({ c, onView }: { c: ClinicalCase; onView: (id: string) => void }) => (
  <div className="bg-white p-6 rounded-2xl shadow-sm border border-outline-variant/10 flex flex-col justify-between hover:shadow-md transition-all">
    <div>
      <div className="flex justify-between items-start mb-4">
        <div className="p-2.5 rounded-lg bg-surface-container-high text-primary">
          <Heart size={24} />
        </div>
        <span className="text-[10px] text-outline font-semibold bg-surface-container px-2 py-1 rounded">
          病例 {c.case_number}
        </span>
      </div>
      <h3 className="font-headline text-base font-bold mb-2 line-clamp-2">{c.case_title}</h3>
      <p className="text-on-surface-variant text-xs mb-4 line-clamp-1">
        {c.source_file.replace('.json', '')} · {c.sub_cases_count} 个子病例
      </p>
    </div>
    <div className="flex items-center justify-between pt-4 border-t border-outline-variant/5">
      <div className="text-[10px] text-outline flex gap-3">
        <span className="flex items-center gap-1">
          <FileText size={12} /> 心血管急重症
        </span>
      </div>
      <button
        onClick={() => onView(c.id)}
        className="text-primary font-bold rounded-lg text-sm flex items-center gap-1 hover:opacity-90 transition-all cursor-pointer"
      >
        查看
        <ArrowRight size={14} />
      </button>
    </div>
  </div>
);

export const KnowledgeBasePage = () => {
  const [cases, setCases] = useState<ClinicalCase[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit] = useState(12);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [selectedCase, setSelectedCase] = useState<CaseDetail | null>(null);
  const [isCaseLoading, setIsCaseLoading] = useState(false);

  const fetchCases = async (p: number, q: string) => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(p),
        limit: String(limit),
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

  useEffect(() => {
    fetchCases(1, search);
  }, [search]);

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

  const totalPages = Math.ceil(total / limit);

  return (
    <div className="flex min-h-screen bg-surface">
      <Sidebar />
      <div className="flex-1 flex flex-col lg:ml-72">
        <TopNav />

        <main className="flex-1 p-8 lg:p-12">
          <div className="max-w-7xl mx-auto mb-10">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
              <div>
                <h1 className="font-headline text-4xl font-extrabold text-on-surface tracking-tight mb-2">临床病例库</h1>
                <p className="text-on-surface-variant font-body">
                  阜外深圳医院心血管急重症病例精解 · 共 {total} 个病例
                </p>
              </div>
              <form onSubmit={handleSearch} className="relative w-full md:w-96">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-outline" size={20} />
                <input
                  className="w-full pl-12 pr-4 py-3 bg-surface-container-high border-none rounded-xl focus:ring-2 focus:ring-primary focus:bg-white transition-all outline-none"
                  placeholder="搜索病例..."
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                />
              </form>
            </div>
          </div>

          <div className="max-w-7xl mx-auto">
            {isLoading ? (
              <div className="py-20 text-center text-on-surface-variant">加载中...</div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-12">
                {cases.map((c) => (
                  <DocumentCard key={c.id} c={c} onView={handleViewCase} />
                ))}
                {cases.length === 0 && (
                  <div className="col-span-4 py-20 text-center text-on-surface-variant">
                    {search ? `未找到"${search}"的相关病例` : '暂无病例数据，请先运行数据导入脚本'}
                  </div>
                )}
              </div>
            )}

            {totalPages > 1 && (
              <div className="flex flex-col items-center gap-6 py-8 border-t border-outline-variant/20">
                <div className="flex items-center gap-4 text-sm font-medium">
                  <button
                    onClick={() => fetchCases(page - 1, search)}
                    disabled={page <= 1}
                    className="w-8 h-8 flex items-center justify-center rounded-lg border border-outline-variant text-outline hover:border-primary transition-colors disabled:opacity-40"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <span className="text-on-surface-variant">
                    第 <span className="text-on-surface font-bold">{page}</span> 页，共 {totalPages} 页
                  </span>
                  <button
                    onClick={() => fetchCases(page + 1, search)}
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
              className="bg-white rounded-2xl shadow-xl max-w-2xl w-full max-h-[80vh] overflow-y-auto"
            >
              <div className="sticky top-0 bg-white border-b border-outline-variant/10 p-6 flex items-center justify-between">
                <div>
                  <h2 className="font-headline text-2xl font-bold text-on-surface">
                    病例 {selectedCase.case_number}: {selectedCase.case_title}
                  </h2>
                  <p className="text-on-surface-variant text-sm mt-1">
                    {selectedCase.source_file.replace('.json', '')} · {selectedCase.sub_cases_count} 个子病例
                  </p>
                </div>
                <button
                  onClick={() => setSelectedCase(null)}
                  className="p-2 hover:bg-surface-container-high rounded-lg transition-colors"
                >
                  <X size={24} className="text-on-surface-variant" />
                </button>
              </div>

              <div className="p-6 space-y-6">
                {isCaseLoading ? (
                  <div className="py-12 text-center text-on-surface-variant">加载中...</div>
                ) : (
                  <>
                    {selectedCase.full_content && (
                      <div>
                        <h3 className="font-headline text-lg font-bold text-on-surface mb-3">完整病例</h3>
                        <div className="bg-surface-container-low p-4 rounded-lg text-on-surface text-sm leading-relaxed whitespace-pre-wrap">
                          {selectedCase.full_content}
                        </div>
                      </div>
                    )}

                    {selectedCase.sections && selectedCase.sections.length > 0 && (
                      <div>
                        <h3 className="font-headline text-lg font-bold text-on-surface mb-3">
                          分节内容 ({selectedCase.sections.length})
                        </h3>
                        <div className="space-y-3">
                          {selectedCase.sections.map((section) => (
                            <div key={section.id} className="border border-outline-variant/10 rounded-lg p-4">
                              <div className="flex items-center justify-between mb-2">
                                <span className="text-xs font-bold text-primary bg-primary/10 px-2 py-1 rounded">
                                  {section.section_type}
                                </span>
                                <span className="text-xs text-on-surface-variant">
                                  子病例 {section.sub_case_number}
                                </span>
                              </div>
                              <p className="text-on-surface text-sm leading-relaxed line-clamp-3">
                                {section.content}
                              </p>
                            </div>
                          ))}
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
  );
};
