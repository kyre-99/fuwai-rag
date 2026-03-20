import React, { useState } from 'react';
import { User, Phone, Lock, ArrowRight, ShieldCheck, Info } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { register } from '../services/auth';

export const RegisterPage = () => {
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password.trim()) {
      setError('请输入用户名和密码');
      return;
    }
    if (password !== confirmPassword) {
      setError('两次输入的密码不一致');
      return;
    }
    setIsLoading(true);
    setError('');
    try {
      await register(username, password, phone || undefined);
      navigate('/chat');
    } catch (err: any) {
      setError(err.message || '注册失败，请重试');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-6 relative overflow-hidden bg-surface">
      <div className="absolute inset-0 -z-10 overflow-hidden">
        <div className="absolute -top-[10%] -left-[5%] w-[40%] h-[40%] rounded-full bg-secondary-container opacity-20 blur-[120px]"></div>
        <div className="absolute top-[40%] -right-[10%] w-[35%] h-[35%] rounded-full bg-primary opacity-15 blur-[100px]"></div>
      </div>

      <main className="w-full max-w-xl">
        <div className="glass-panel rounded-xl shadow-2xl overflow-hidden border border-outline-variant/20">
          <div className="p-10">
            <header className="mb-10">
              <div className="flex items-center gap-3 mb-6">
                <div className="w-12 h-12 rounded-lg bg-primary flex items-center justify-center text-white">
                  <ShieldCheck size={28} />
                </div>
                <h1 className="font-headline text-2xl font-bold tracking-tight text-primary">临床智绘 AI</h1>
              </div>
              <h2 className="font-headline text-3xl font-extrabold text-on-surface mb-2">创建临床医生档案</h2>
              <p className="text-on-surface-variant font-medium">加入我们的精准 AI 训练生态系统，追求卓越诊断。</p>
            </header>

            <form className="space-y-6" onSubmit={handleSubmit}>
              {error && (
                <div className="px-4 py-3 bg-error/10 text-error rounded-lg text-sm font-medium">
                  {error}
                </div>
              )}
              <div className="space-y-2">
                <label className="block text-sm font-semibold text-on-surface-variant">用户名</label>
                <div className="relative">
                  <User className="absolute left-4 top-1/2 -translate-y-1/2 text-outline" size={20} />
                  <input
                    className="block w-full pl-12 pr-4 py-3.5 bg-surface-container-high border-0 rounded-lg focus:ring-2 focus:ring-primary transition-all text-on-surface"
                    placeholder="例如：jvane_md"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    autoComplete="username"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label className="block text-sm font-semibold text-on-surface-variant">手机号码（可选）</label>
                <div className="relative">
                  <Phone className="absolute left-4 top-1/2 -translate-y-1/2 text-outline" size={20} />
                  <input
                    className="block w-full pl-12 pr-4 py-3.5 bg-surface-container-high border-0 rounded-lg focus:ring-2 focus:ring-primary transition-all text-on-surface"
                    placeholder="+86 138 0000 0000"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <label className="block text-sm font-semibold text-on-surface-variant">密码</label>
                  <div className="relative">
                    <Lock className="absolute left-4 top-1/2 -translate-y-1/2 text-outline" size={20} />
                    <input
                      type="password"
                      className="block w-full pl-12 pr-4 py-3.5 bg-surface-container-high border-0 rounded-lg focus:ring-2 focus:ring-primary transition-all text-on-surface"
                      placeholder="••••••••"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete="new-password"
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <label className="block text-sm font-semibold text-on-surface-variant">确认密码</label>
                  <div className="relative">
                    <Lock className="absolute left-4 top-1/2 -translate-y-1/2 text-outline" size={20} />
                    <input
                      type="password"
                      className="block w-full pl-12 pr-4 py-3.5 bg-surface-container-high border-0 rounded-lg focus:ring-2 focus:ring-primary transition-all text-on-surface"
                      placeholder="••••••••"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      autoComplete="new-password"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-6 flex flex-col gap-4">
                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full py-4 bg-primary text-white rounded-lg font-bold text-lg shadow-md hover:opacity-90 transition-all flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  {isLoading ? '注册中...' : '完成注册'}
                  {!isLoading && <ArrowRight size={20} />}
                </button>

                <div className="relative flex py-4 items-center">
                  <div className="flex-grow border-t border-outline-variant/30"></div>
                  <span className="flex-shrink mx-4 text-xs font-bold uppercase tracking-widest text-outline">已经注册过？</span>
                  <div className="flex-grow border-t border-outline-variant/30"></div>
                </div>

                <Link
                  to="/login"
                  className="w-full py-4 bg-secondary-container text-primary rounded-lg font-bold transition-all hover:bg-secondary-container/80 text-center"
                >
                  登录工作空间
                </Link>
              </div>
            </form>
          </div>

          <footer className="bg-surface-container-low px-10 py-4 flex items-center justify-between border-t border-outline-variant/10">
            <div className="flex items-center gap-2">
              <ShieldCheck className="text-secondary" size={16} />
              <span className="text-[10px] font-bold text-on-surface-variant uppercase tracking-widest">企业级加密</span>
            </div>
            <span className="text-[10px] font-medium text-outline">v1.0.0</span>
          </footer>
        </div>
      </main>
    </div>
  );
};
