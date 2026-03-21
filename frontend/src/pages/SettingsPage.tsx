import React, { useState, useEffect } from 'react';
import { Sidebar, TopNav } from '../components/Layout';
import {
  BadgeCheck,
  HelpCircle,
  History,
  CheckCircle2,
  Cpu,
  Key,
  FileText,
  AlertCircle,
  Check,
  Layers,
  Network,
} from 'lucide-react';
import { apiRequest } from '../services/api';
import { getStoredUser } from '../services/auth';

interface ApiConfigStatus {
  has_mineru_api: boolean;
  has_llm_api: boolean;
  llm_api_base: string | null;
  llm_model: string | null;
  embedding_model: string | null;
}

interface ApiConfigResponse {
  id: string | null;
  user_id: string;
  mineru_api_key: string | null;
  llm_api_key: string | null;
  llm_api_base: string;
  llm_model: string;
  embedding_model: string;
  triple_similarity_threshold: number;
  mineru_api_key_masked: string | null;
  llm_api_key_masked: string | null;
}

export const SettingsPage = () => {
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');
  const [saveError, setSaveError] = useState('');

  // API Configuration
  const [mineruApiKey, setMineruApiKey] = useState('');
  const [llmApiKey, setLlmApiKey] = useState('');
  const [llmApiBase, setLlmApiBase] = useState('https://api.openai.com/v1');
  const [llmModel, setLlmModel] = useState('gpt-4o-mini');
  const [embeddingModel, setEmbeddingModel] = useState('text-embedding-3-small');
  const [tripleSimilarityThreshold, setTripleSimilarityThreshold] = useState(0.7);
  const [apiStatus, setApiStatus] = useState<ApiConfigStatus | null>(null);
  const [apiConfig, setApiConfig] = useState<ApiConfigResponse | null>(null);
  const [isApiSaving, setIsApiSaving] = useState(false);
  const [apiSaveMessage, setApiSaveMessage] = useState('');

  useEffect(() => {
    apiRequest('/users/me')
      .then((user: any) => {
        setUsername(user.username || '');
        setPhone(user.phone || '');
      })
      .catch(() => {
        const stored = getStoredUser();
        if (stored) {
          setUsername(stored.username || '');
          setPhone(stored.phone || '');
        }
      });

    // Load API config status and config
    Promise.all([
      apiRequest('/api-config/status'),
      apiRequest('/api-config'),
    ])
      .then(([status, config]: [ApiConfigStatus, ApiConfigResponse]) => {
        setApiStatus(status);
        setApiConfig(config);
        setLlmApiBase(config.llm_api_base || 'https://api.openai.com/v1');
        setLlmModel(config.llm_model || 'gpt-4o-mini');
        setEmbeddingModel(config.embedding_model || 'text-embedding-3-small');
        setTripleSimilarityThreshold(config.triple_similarity_threshold || 0.7);
      })
      .catch(console.error);
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword && newPassword !== confirmPassword) {
      setSaveError('两次密码不一致');
      return;
    }
    setIsSaving(true);
    setSaveMessage('');
    setSaveError('');
    try {
      const payload: any = {};
      if (username) payload.username = username;
      if (phone) payload.phone = phone;
      if (newPassword) payload.password = newPassword;
      await apiRequest('/users/me', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      setSaveMessage('个人资料已更新');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      setSaveError(err.message || '保存失败');
    } finally {
      setIsSaving(false);
    }
  };

  const handleApiSave = async () => {
    setIsApiSaving(true);
    setApiSaveMessage('');
    try {
      const payload: any = {};
      if (mineruApiKey) payload.mineru_api_key = mineruApiKey;
      if (llmApiKey) payload.llm_api_key = llmApiKey;
      payload.llm_api_base = llmApiBase;
      payload.llm_model = llmModel;
      payload.embedding_model = embeddingModel;
      payload.triple_similarity_threshold = tripleSimilarityThreshold;

      await apiRequest('/api-config', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });

      setApiSaveMessage('API 配置已保存');
      setMineruApiKey('');
      setLlmApiKey('');

      // Refresh config
      const [status, config] = await Promise.all([
        apiRequest('/api-config/status'),
        apiRequest('/api-config'),
      ]);
      setApiStatus(status);
      setApiConfig(config);

      setTimeout(() => setApiSaveMessage(''), 3000);
    } catch (err: any) {
      setApiSaveMessage('保存失败: ' + err.message);
    } finally {
      setIsApiSaving(false);
    }
  };

  const handleUseSystemDefault = async (field: 'mineru' | 'llm') => {
    setIsApiSaving(true);
    try {
      const payload: any = {};
      if (field === 'mineru') {
        payload.mineru_api_key = ''; // Empty string means use system default
      } else {
        payload.llm_api_key = '';
      }

      await apiRequest('/api-config', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });

      // Refresh config
      const [status, config] = await Promise.all([
        apiRequest('/api-config/status'),
        apiRequest('/api-config'),
      ]);
      setApiStatus(status);
      setApiConfig(config);
    } catch (err: any) {
      console.error(err);
    } finally {
      setIsApiSaving(false);
    }
  };

  const isUsingSystemMineru = apiConfig?.mineru_api_key_masked?.includes('系统默认');
  const isUsingSystemLlm = apiConfig?.llm_api_key_masked?.includes('系统默认');

  return (
    <div className="flex min-h-screen bg-surface">
      <Sidebar />
      <div className="flex-1 flex flex-col lg:ml-72">
        <TopNav />

        <main className="flex-1 p-8 lg:p-12 max-w-5xl mx-auto w-full">
          <header className="mb-12">
            <h1 className="font-headline text-4xl font-extrabold text-on-surface tracking-tight mb-2">工作区配置</h1>
            <p className="text-on-surface-variant text-lg">管理您的身份和临床智能参数。</p>
          </header>

          <div className="grid grid-cols-1 gap-10">
            {/* Personal Information */}
            <section className="bg-white rounded-xl p-8 border border-outline-variant/10 shadow-sm">
              <div className="flex items-center gap-3 mb-8">
                <BadgeCheck className="text-primary" size={28} />
                <h2 className="font-headline text-2xl font-bold">个人信息</h2>
              </div>

              <form onSubmit={handleSave}>
                {saveMessage && (
                  <div className="mb-6 px-4 py-3 bg-secondary/10 text-secondary rounded-lg text-sm font-medium flex items-center gap-2">
                    <CheckCircle2 size={16} />
                    {saveMessage}
                  </div>
                )}
                {saveError && (
                  <div className="mb-6 px-4 py-3 bg-error/10 text-error rounded-lg text-sm font-medium">
                    {saveError}
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  <div className="space-y-2">
                    <label className="block text-sm font-medium text-on-surface-variant">用户名</label>
                    <input
                      className="w-full bg-surface-container-high border-none rounded-lg p-3 text-on-surface focus:ring-2 focus:ring-primary outline-none transition-all"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="block text-sm font-medium text-on-surface-variant">联系电话</label>
                    <input
                      className="w-full bg-surface-container-high border-none rounded-lg p-3 text-on-surface focus:ring-2 focus:ring-primary outline-none transition-all"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+86 138 0000 0000"
                    />
                  </div>

                  <div className="md:col-span-2 space-y-2 pt-4 border-t border-outline-variant/10">
                    <label className="block text-sm font-medium text-on-surface-variant">修改密码（留空则不修改）</label>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <input
                        type="password"
                        placeholder="新密码"
                        className="w-full bg-surface-container-high border-none rounded-lg p-3 outline-none focus:ring-2 focus:ring-primary"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        autoComplete="new-password"
                      />
                      <input
                        type="password"
                        placeholder="确认密码"
                        className="w-full bg-surface-container-high border-none rounded-lg p-3 outline-none focus:ring-2 focus:ring-primary"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        autoComplete="new-password"
                      />
                    </div>
                  </div>
                </div>

                <div className="mt-8 flex justify-end">
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="px-8 py-2.5 bg-primary text-white font-bold rounded-lg shadow-sm hover:opacity-90 transition-opacity disabled:opacity-60"
                  >
                    {isSaving ? '保存中...' : '更新个人资料'}
                  </button>
                </div>
              </form>
            </section>

            {/* API Keys Configuration */}
            <section className="bg-white rounded-xl p-8 border border-outline-variant/10 shadow-sm relative overflow-hidden">
              <div className="absolute -right-20 -top-20 w-64 h-64 bg-primary/5 rounded-full blur-3xl"></div>
              <div className="flex items-center gap-3 mb-6 relative z-10">
                <Key className="text-primary" size={28} />
                <h2 className="font-headline text-2xl font-bold">API 密钥配置</h2>
              </div>

              {/* Status indicators */}
              <div className="grid grid-cols-3 gap-4 mb-6 relative z-10">
                <div className={`p-4 rounded-xl ${apiStatus?.has_mineru_api ? 'bg-secondary/10' : 'bg-error/10'}`}>
                  <div className="flex items-center gap-2 mb-1">
                    <FileText size={16} className={apiStatus?.has_mineru_api ? 'text-secondary' : 'text-error'} />
                    <span className="text-sm font-medium">MinerU API</span>
                  </div>
                  <p className={`text-xs ${apiStatus?.has_mineru_api ? 'text-secondary' : 'text-error'}`}>
                    {apiStatus?.has_mineru_api ? (isUsingSystemMineru ? '使用系统默认' : '已配置') : '未配置'}
                  </p>
                </div>
                <div className={`p-4 rounded-xl ${apiStatus?.has_llm_api ? 'bg-secondary/10' : 'bg-error/10'}`}>
                  <div className="flex items-center gap-2 mb-1">
                    <Cpu size={16} className={apiStatus?.has_llm_api ? 'text-secondary' : 'text-error'} />
                    <span className="text-sm font-medium">LLM API</span>
                  </div>
                  <p className={`text-xs ${apiStatus?.has_llm_api ? 'text-secondary' : 'text-error'}`}>
                    {apiStatus?.has_llm_api ? `${isUsingSystemLlm ? '使用系统默认' : '已配置'} (${apiStatus?.llm_model})` : '未配置'}
                  </p>
                </div>
                <div className={`p-4 rounded-xl ${apiStatus?.has_llm_api ? 'bg-secondary/10' : 'bg-error/10'}`}>
                  <div className="flex items-center gap-2 mb-1">
                    <Layers size={16} className={apiStatus?.has_llm_api ? 'text-secondary' : 'text-error'} />
                    <span className="text-sm font-medium">Embedding</span>
                  </div>
                  <p className={`text-xs ${apiStatus?.has_llm_api ? 'text-secondary' : 'text-error'}`}>
                    {apiStatus?.has_llm_api ? `${apiStatus?.embedding_model}` : '未配置'}
                  </p>
                </div>
              </div>

              {apiSaveMessage && (
                <div className={`mb-4 px-4 py-3 rounded-lg text-sm font-medium flex items-center gap-2 ${apiSaveMessage.includes('失败') ? 'bg-error/10 text-error' : 'bg-secondary/10 text-secondary'}`}>
                  {apiSaveMessage.includes('失败') ? <AlertCircle size={16} /> : <CheckCircle2 size={16} />}
                  {apiSaveMessage}
                </div>
              )}

              <div className="space-y-6 relative z-10">
                {/* MinerU API */}
                <div className="border-b border-outline-variant/10 pb-6">
                  <h3 className="font-headline text-lg font-bold mb-3 flex items-center gap-2">
                    <FileText size={18} />
                    MinerU PDF 解析 API
                  </h3>
                  <div className="space-y-2">
                    <label className="block text-sm font-medium text-on-surface-variant">API Key</label>
                    <div className="flex gap-2">
                      <input
                        type="password"
                        className="flex-1 bg-surface-container-high border-none rounded-lg p-3 text-on-surface focus:ring-2 focus:ring-primary outline-none transition-all"
                        value={mineruApiKey}
                        onChange={(e) => setMineruApiKey(e.target.value)}
                        placeholder={apiConfig?.mineru_api_key_masked || '输入 MinerU API Key'}
                      />
                      {!isUsingSystemMineru && (
                        <button
                          onClick={() => handleUseSystemDefault('mineru')}
                          className="px-4 py-2 bg-surface-container text-on-surface-variant rounded-lg text-sm hover:bg-surface-container-high transition-colors"
                          title="恢复使用系统默认"
                        >
                          使用默认
                        </button>
                      )}
                    </div>
                    {isUsingSystemMineru && (
                      <p className="text-xs text-secondary flex items-center gap-1">
                        <Check size={12} />
                        当前使用系统默认配置，输入新密钥可覆盖
                      </p>
                    )}
                    <p className="text-xs text-on-surface-variant">
                      用于解析上传的 PDF 文件，
                      <a href="https://mineru.net/apiManage/docs" target="_blank" rel="noopener noreferrer" className="text-primary ml-1 hover:underline">官方文档</a>
                    </p>
                  </div>
                </div>

                {/* LLM API */}
                <div>
                  <h3 className="font-headline text-lg font-bold mb-3 flex items-center gap-2">
                    <Cpu size={18} />
                    大语言模型 API（OpenAI 兼容）
                  </h3>
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <label className="block text-sm font-medium text-on-surface-variant">API Key</label>
                      <div className="flex gap-2">
                        <input
                          type="password"
                          className="flex-1 bg-surface-container-high border-none rounded-lg p-3 text-on-surface focus:ring-2 focus:ring-primary outline-none transition-all"
                          value={llmApiKey}
                          onChange={(e) => setLlmApiKey(e.target.value)}
                          placeholder={apiConfig?.llm_api_key_masked || '输入 LLM API Key'}
                        />
                        {!isUsingSystemLlm && (
                          <button
                            onClick={() => handleUseSystemDefault('llm')}
                            className="px-4 py-2 bg-surface-container text-on-surface-variant rounded-lg text-sm hover:bg-surface-container-high transition-colors"
                            title="恢复使用系统默认"
                          >
                            使用默认
                          </button>
                        )}
                      </div>
                      {isUsingSystemLlm && (
                        <p className="text-xs text-secondary flex items-center gap-1">
                          <Check size={12} />
                          当前使用系统默认配置，输入新密钥可覆盖
                        </p>
                      )}
                    </div>
                    <div className="space-y-2">
                      <label className="block text-sm font-medium text-on-surface-variant">API Base URL</label>
                      <input
                        type="text"
                        className="w-full bg-surface-container-high border-none rounded-lg p-3 text-on-surface focus:ring-2 focus:ring-primary outline-none transition-all"
                        value={llmApiBase}
                        onChange={(e) => setLlmApiBase(e.target.value)}
                        placeholder="https://api.openai.com/v1"
                      />
                      <p className="text-xs text-on-surface-variant">OpenAI 兼容的 API 地址</p>
                    </div>
                    <div className="space-y-2">
                      <label className="block text-sm font-medium text-on-surface-variant">模型名称</label>
                      <input
                        type="text"
                        className="w-full bg-surface-container-high border-none rounded-lg p-3 text-on-surface focus:ring-2 focus:ring-primary outline-none transition-all"
                        value={llmModel}
                        onChange={(e) => setLlmModel(e.target.value)}
                        placeholder="gpt-4o-mini"
                      />
                      <p className="text-xs text-on-surface-variant">建议使用 gpt-4o-mini 或其他高性价比模型</p>
                    </div>
                    <div className="space-y-2">
                      <label className="block text-sm font-medium text-on-surface-variant">Embedding 模型</label>
                      <input
                        type="text"
                        className="w-full bg-surface-container-high border-none rounded-lg p-3 text-on-surface focus:ring-2 focus:ring-primary outline-none transition-all"
                        value={embeddingModel}
                        onChange={(e) => setEmbeddingModel(e.target.value)}
                        placeholder="text-embedding-3-small"
                      />
                      <p className="text-xs text-on-surface-variant">用于病例向量检索，使用与上方相同的 API Key</p>
                    </div>

                    {/* Graph Reasoning Settings */}
                    <div className="pt-4 border-t border-outline-variant/10">
                      <h4 className="font-medium text-on-surface mb-3 flex items-center gap-2">
                        <Network size={16} className="text-secondary" />
                        图谱推理设置
                      </h4>
                      <div className="space-y-2">
                        <label className="block text-sm font-medium text-on-surface-variant">
                          三元组相似度阈值: <span className="font-bold text-primary">{tripleSimilarityThreshold.toFixed(2)}</span>
                        </label>
                        <input
                          type="range"
                          min="0.5"
                          max="0.9"
                          step="0.05"
                          value={tripleSimilarityThreshold}
                          onChange={(e) => setTripleSimilarityThreshold(parseFloat(e.target.value))}
                          className="w-full h-2 bg-surface-container-high rounded-lg appearance-none cursor-pointer accent-primary"
                        />
                        <div className="flex justify-between text-xs text-on-surface-variant">
                          <span>0.50 (宽松)</span>
                          <span>0.90 (严格)</span>
                        </div>
                        <p className="text-xs text-on-surface-variant">
                          图谱推理模式下，只使用相似度 ≥ 阈值的三元组作为知识来源。较高的阈值返回更精准但更少的结果。
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-8 flex justify-end relative z-10">
                <button
                  onClick={handleApiSave}
                  disabled={isApiSaving}
                  className="px-6 py-2.5 bg-primary text-white font-bold rounded-lg shadow-sm hover:opacity-90 transition-opacity disabled:opacity-60"
                >
                  {isApiSaving ? '保存中...' : '保存 API 配置'}
                </button>
              </div>
            </section>

            {/* Support */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-10">
              <div className="bg-primary text-white rounded-xl p-8 flex flex-col justify-between">
                <div>
                  <HelpCircle className="text-4xl mb-4" size={32} />
                  <h3 className="font-headline text-xl font-bold mb-2">需要技术协助？</h3>
                  <p className="text-white/80 text-sm">联系医院 IT 架构团队以获取直接的 API 支持或安全许可。</p>
                </div>
                <button className="mt-6 self-start px-6 py-2 bg-white text-primary rounded-lg font-bold text-sm hover:bg-secondary-container transition-colors">提交 IT 工单</button>
              </div>

              <div className="bg-surface-container-high rounded-xl p-8 border border-outline-variant/10">
                <History className="text-on-surface-variant mb-4" size={32} />
                <h3 className="font-headline text-xl font-bold mb-2">系统信息</h3>
                <p className="text-on-surface-variant text-sm mb-4">阜外深圳医院临床 AI 系统</p>
                <ul className="space-y-2">
                  <li className="flex items-center gap-2 text-xs">
                    <div className="w-1.5 h-1.5 rounded-full bg-secondary"></div>
                    <span>FastAPI + PostgreSQL 后端</span>
                  </li>
                  <li className="flex items-center gap-2 text-xs">
                    <div className="w-1.5 h-1.5 rounded-full bg-secondary"></div>
                    <span>MinerU PDF 解析 + LLM 字段提取</span>
                  </li>
                  <li className="flex items-center gap-2 text-xs">
                    <div className="w-1.5 h-1.5 rounded-full bg-secondary"></div>
                    <span>向量检索 + BM25 混合 RAG</span>
                  </li>
                </ul>
              </div>
            </div>
          </div>

          <footer className="mt-16 text-center text-on-surface-variant text-xs font-medium pb-8">
            © 2024 临床智绘 AI 系统 · 阜外深圳医院
          </footer>
        </main>
      </div>
    </div>
  );
};