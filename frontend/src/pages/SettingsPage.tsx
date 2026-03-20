import React, { useState, useEffect } from 'react';
import { Sidebar, TopNav } from '../components/Layout';
import {
  BadgeCheck,
  HelpCircle,
  History,
  CheckCircle2,
  Cpu,
} from 'lucide-react';
import { apiRequest } from '../services/api';
import { getStoredUser } from '../services/auth';

export const SettingsPage = () => {
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');
  const [saveError, setSaveError] = useState('');

  const [apiBaseUrl, setApiBaseUrl] = useState('https://api.zhizengzeng.com/v1');
  const [apiModel, setApiModel] = useState('gpt-4o-mini');
  const [apiTemperature, setApiTemperature] = useState('0.3');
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

    // Load API config from localStorage
    const savedApiBaseUrl = localStorage.getItem('api_base_url');
    const savedApiModel = localStorage.getItem('api_model');
    const savedApiTemperature = localStorage.getItem('api_temperature');
    if (savedApiBaseUrl) setApiBaseUrl(savedApiBaseUrl);
    if (savedApiModel) setApiModel(savedApiModel);
    if (savedApiTemperature) setApiTemperature(savedApiTemperature);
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

  const handleApiSave = () => {
    localStorage.setItem('api_base_url', apiBaseUrl);
    localStorage.setItem('api_model', apiModel);
    localStorage.setItem('api_temperature', apiTemperature);
    setApiSaveMessage('API 配置已保存');
    setTimeout(() => setApiSaveMessage(''), 3000);
  };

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

            {/* AI Info */}
            <section className="bg-white rounded-xl p-8 border border-outline-variant/10 shadow-sm relative overflow-hidden">
              <div className="absolute -right-20 -top-20 w-64 h-64 bg-secondary/5 rounded-full blur-3xl"></div>
              <div className="flex items-center gap-3 mb-8 relative z-10">
                <Cpu className="text-secondary" size={28} />
                <h2 className="font-headline text-2xl font-bold">AI 模型配置</h2>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 relative z-10 mb-8">
                {[
                  { label: '模型', value: 'GPT-4o Mini' },
                  { label: '知识库', value: '心血管急重症病例' },
                  { label: '检索方式', value: 'BM25 RAG' }
                ].map((stat, i) => (
                  <div key={i} className="p-4 bg-surface-container-low rounded-xl">
                    <p className="text-[10px] font-bold text-on-surface-variant uppercase mb-1">{stat.label}</p>
                    <p className="font-bold">{stat.value}</p>
                  </div>
                ))}
              </div>

              <div className="border-t border-outline-variant/10 pt-6 relative z-10">
                <h3 className="font-headline text-lg font-bold mb-4">API 配置</h3>
                {apiSaveMessage && (
                  <div className="mb-4 px-4 py-3 bg-secondary/10 text-secondary rounded-lg text-sm font-medium flex items-center gap-2">
                    <CheckCircle2 size={16} />
                    {apiSaveMessage}
                  </div>
                )}
                <div className="space-y-4 mb-6">
                  <div className="space-y-2">
                    <label className="block text-sm font-medium text-on-surface-variant">API 基础 URL</label>
                    <input
                      type="text"
                      className="w-full bg-surface-container-high border-none rounded-lg p-3 text-on-surface focus:ring-2 focus:ring-primary outline-none transition-all"
                      value={apiBaseUrl}
                      onChange={(e) => setApiBaseUrl(e.target.value)}
                    />
                    <p className="text-xs text-on-surface-variant">保存在本地浏览器存储中</p>
                  </div>
                  <div className="space-y-2">
                    <label className="block text-sm font-medium text-on-surface-variant">模型名称</label>
                    <input
                      type="text"
                      className="w-full bg-surface-container-high border-none rounded-lg p-3 text-on-surface focus:ring-2 focus:ring-primary outline-none transition-all"
                      value={apiModel}
                      onChange={(e) => setApiModel(e.target.value)}
                    />
                    <p className="text-xs text-on-surface-variant">例如: gpt-4o-mini</p>
                  </div>
                  <div className="space-y-2">
                    <label className="block text-sm font-medium text-on-surface-variant">温度参数 (Temperature)</label>
                    <input
                      type="number"
                      className="w-full bg-surface-container-high border-none rounded-lg p-3 text-on-surface focus:ring-2 focus:ring-primary outline-none transition-all"
                      value={apiTemperature}
                      onChange={(e) => setApiTemperature(e.target.value)}
                      step="0.1"
                      min="0"
                      max="1"
                    />
                    <p className="text-xs text-on-surface-variant">控制回复的创意程度（0=确定性，1=创意性）</p>
                  </div>
                </div>
                <button
                  onClick={handleApiSave}
                  className="px-6 py-2 bg-secondary text-white font-bold rounded-lg shadow-sm hover:opacity-90 transition-opacity"
                >
                  保存 API 配置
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
                    <span>BM25 检索增强生成（RAG）</span>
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
