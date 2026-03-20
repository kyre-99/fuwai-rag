import React, { useState, useEffect } from 'react';
import { Sidebar, TopNav } from '../components/Layout';
import {
  History,
  Trash2,
  ChevronRight,
  MessageSquare,
  Calendar,
  Search,
  Filter
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { apiRequest } from '../services/api';

interface ChatSession {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  message_count: number;
  last_message?: string;
}

export const HistoryPage = () => {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const navigate = useNavigate();

  const fetchSessions = async (p = 1) => {
    setIsLoading(true);
    try {
      const data = await apiRequest<{ sessions: ChatSession[]; total: number }>(
        `/chat/sessions?page=${p}&limit=20`
      );
      setSessions(data.sessions);
      setTotal(data.total);
      setPage(p);
    } catch {
      setSessions([]);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchSessions(1);
  }, []);

  const handleDelete = async (e: React.MouseEvent, id: string) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      await apiRequest(`/chat/sessions/${id}`, { method: 'DELETE' });
      setSessions(prev => prev.filter(s => s.id !== id));
      setTotal(prev => prev - 1);
    } catch {}
  };

  const filteredSessions = sessions.filter(s =>
    s.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
    (s.last_message || '').toLowerCase().includes(searchQuery.toLowerCase())
  );

  const formatDate = (timestamp: string) => {
    return new Intl.DateTimeFormat('zh-CN', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }).format(new Date(timestamp));
  };

  return (
    <div className="flex min-h-screen bg-surface">
      <Sidebar />
      <div className="flex-1 flex flex-col lg:ml-72">
        <TopNav />

        <main className="flex-1 p-8 lg:p-12 max-w-6xl mx-auto w-full">
          <header className="mb-10 flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div>
              <div className="flex items-center gap-3 mb-2">
                <div className="p-2 bg-primary/10 rounded-lg text-primary">
                  <History size={24} />
                </div>
                <h1 className="text-3xl font-headline font-bold text-on-surface">对话历史</h1>
              </div>
              <p className="text-on-surface-variant font-medium">查看和管理您过去的临床咨询记录。共 {total} 条记录。</p>
            </div>

            <div className="flex items-center gap-4">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant" size={18} />
                <input
                  type="text"
                  placeholder="搜索对话..."
                  className="pl-10 pr-4 py-2 bg-white border border-outline-variant/20 rounded-xl text-sm focus:ring-2 focus:ring-primary/20 outline-none w-64"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
            </div>
          </header>

          <div className="grid gap-4">
            <AnimatePresence mode="popLayout">
              {isLoading ? (
                <div className="py-12 text-center text-on-surface-variant">加载中...</div>
              ) : filteredSessions.length > 0 ? (
                filteredSessions.map((session, idx) => (
                  <motion.div
                    key={session.id}
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95 }}
                    transition={{ delay: idx * 0.05 }}
                  >
                    <Link
                      to={`/chat?id=${session.id}`}
                      className="group flex items-center gap-6 p-6 bg-white rounded-2xl border border-outline-variant/10 shadow-sm hover:shadow-md hover:border-primary/20 transition-all"
                    >
                      <div className="h-12 w-12 rounded-xl bg-surface-container-high flex items-center justify-center text-primary group-hover:bg-primary group-hover:text-white transition-colors">
                        <MessageSquare size={24} />
                      </div>

                      <div className="flex-1 min-w-0">
                        <h3 className="font-bold text-on-surface text-lg truncate mb-1 group-hover:text-primary transition-colors">
                          {session.title || '未命名对话'}
                        </h3>
                        <div className="flex items-center gap-4 text-xs font-semibold text-on-surface-variant uppercase tracking-wider">
                          <div className="flex items-center gap-1.5">
                            <Calendar size={14} />
                            {formatDate(session.updated_at)}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <MessageSquare size={14} />
                            {session.message_count} 条消息
                          </div>
                        </div>
                        {session.last_message && (
                          <p className="text-xs text-on-surface-variant mt-1 truncate">{session.last_message}</p>
                        )}
                      </div>

                      <div className="flex items-center gap-4">
                        <button
                          onClick={(e) => handleDelete(e, session.id)}
                          className="p-2 text-on-surface-variant hover:text-error hover:bg-error/10 rounded-lg transition-all opacity-0 group-hover:opacity-100"
                        >
                          <Trash2 size={18} />
                        </button>
                        <ChevronRight className="text-outline group-hover:text-primary transition-colors" size={20} />
                      </div>
                    </Link>
                  </motion.div>
                ))
              ) : (
                <div className="py-20 text-center">
                  <div className="inline-flex items-center justify-center w-20 h-20 rounded-full bg-surface-container-high text-outline mb-6">
                    <History size={40} />
                  </div>
                  <h3 className="text-xl font-bold text-on-surface mb-2">未找到对话记录</h3>
                  <p className="text-on-surface-variant max-w-xs mx-auto">
                    {searchQuery ? `未找到"${searchQuery}"的相关结果` : "开始一次对话后，记录将显示在此处。"}
                  </p>
                </div>
              )}
            </AnimatePresence>
          </div>

          {total > 20 && (
            <div className="flex justify-center gap-4 mt-8">
              <button
                onClick={() => fetchSessions(page - 1)}
                disabled={page <= 1}
                className="px-4 py-2 bg-white border border-outline-variant rounded-lg text-sm disabled:opacity-40"
              >
                上一页
              </button>
              <span className="flex items-center text-sm text-on-surface-variant">
                第 {page} 页 / 共 {Math.ceil(total / 20)} 页
              </span>
              <button
                onClick={() => fetchSessions(page + 1)}
                disabled={page >= Math.ceil(total / 20)}
                className="px-4 py-2 bg-white border border-outline-variant rounded-lg text-sm disabled:opacity-40"
              >
                下一页
              </button>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};
