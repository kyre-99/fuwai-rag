import React, { useState } from 'react';
import { Shield, ArrowRight, Activity } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { login } from '../services/auth';

export const LoginPage = () => {
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password.trim()) {
      setError('请输入用户名和密码');
      return;
    }
    setIsLoading(true);
    setError('');
    try {
      await login(username, password);
      navigate('/chat');
    } catch (err: any) {
      setError(err.message || '登录失败，请重试');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-6 relative overflow-hidden bg-surface">
      <div className="absolute inset-0 z-0 bg-pattern opacity-50"></div>

      <main className="relative z-10 w-full max-w-5xl grid grid-cols-1 lg:grid-cols-2 bg-white rounded-xl shadow-2xl overflow-hidden border border-outline-variant/20">
        {/* Left Side */}
        <section className="hidden lg:flex flex-col justify-between p-12 bg-primary relative overflow-hidden">
          <div className="absolute inset-0 z-0 opacity-20 mix-blend-overlay">
            <img
              src="https://images.unsplash.com/photo-1576091160550-2173dba999ef?auto=format&fit=crop&q=80&w=2070"
              alt="Medical background"
              className="w-full h-full object-cover"
            />
          </div>

          <div className="relative z-10">
            <div className="flex items-center gap-3 mb-12">
              <Activity className="text-white" size={32} />
              <h1 className="font-headline text-2xl font-extrabold tracking-tight text-white">临床智绘 AI</h1>
            </div>
            <h2 className="font-headline text-4xl font-bold leading-tight text-white mb-6">
              为下一代临床医生提供<span className="text-secondary-container">精准 AI 对话。</span>
            </h2>
            <p className="text-white/80 text-lg max-w-md">
              在安全、专业的办公空间中访问高保真诊断、神经映射和临床知识图谱。
            </p>
          </div>

          <div className="relative z-10 flex gap-6">
            <div className="flex -space-x-3">
              {[1, 2, 3].map((i) => (
                <img
                  key={i}
                  className="w-10 h-10 rounded-full border-2 border-primary"
                  src={`https://i.pravatar.cc/150?u=${i}`}
                  alt="User"
                />
              ))}
              <div className="w-10 h-10 rounded-full border-2 border-primary bg-secondary-container flex items-center justify-center text-xs font-bold text-primary">
                +4k
              </div>
            </div>
            <p className="text-sm text-white/70 flex items-center italic">
              深受 4,000 多名认证医学专家的信赖。
            </p>
          </div>
        </section>

        {/* Right Side */}
        <section className="p-8 md:p-12 lg:p-16 flex flex-col justify-center bg-white">
          <div className="mb-10">
            <h3 className="font-headline text-2xl font-bold text-on-surface mb-2">系统登录</h3>
            <p className="text-on-surface-variant">请进行身份验证以访问临床对话环境。</p>
          </div>

          <form className="space-y-6" onSubmit={handleSubmit}>
            {error && (
              <div className="px-4 py-3 bg-error/10 text-error rounded-lg text-sm font-medium">
                {error}
              </div>
            )}
            <div>
              <label className="block text-sm font-medium text-on-surface-variant mb-2">用户名</label>
              <input
                className="block w-full px-4 py-3.5 bg-surface-container-high border-none rounded-lg focus:ring-2 focus:ring-primary transition-all placeholder:text-outline/60 text-on-surface"
                placeholder="输入用户名"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
              />
            </div>
            <div>
              <div className="flex justify-between items-center mb-2">
                <label className="block text-sm font-medium text-on-surface-variant">密码</label>
              </div>
              <input
                type="password"
                className="block w-full px-4 py-3.5 bg-surface-container-high border-none rounded-lg focus:ring-2 focus:ring-primary transition-all placeholder:text-outline/60 text-on-surface"
                placeholder="••••••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
              />
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full bg-primary text-white font-headline font-bold py-4 rounded-lg shadow-lg shadow-primary/20 hover:opacity-90 transition-all flex items-center justify-center gap-2 group disabled:opacity-60"
            >
              {isLoading ? '登录中...' : '登录终端'}
              {!isLoading && <ArrowRight className="group-hover:translate-x-1 transition-transform" size={20} />}
            </button>
          </form>

          <div className="mt-12 pt-8 border-t border-outline-variant/20">
            <div className="flex flex-col sm:flex-row justify-between items-center gap-4 text-xs text-outline">
              <div className="flex items-center gap-1.5">
                <Shield className="text-secondary" size={14} />
                <span>符合 HIPAA 和 GDPR 标准的加密环境</span>
              </div>
            </div>
          </div>

          <p className="mt-8 text-center text-sm text-on-surface-variant">
            还没有账号？ <Link to="/register" className="text-primary font-bold hover:underline">点击注册</Link>
          </p>
        </section>
      </main>

      <footer className="absolute bottom-6 w-full text-center z-10 hidden sm:block">
        <p className="text-xs text-outline/60 uppercase tracking-widest font-semibold">
          © 2024 临床智绘 AI 系统 • 知识优先架构
        </p>
      </footer>
    </div>
  );
};
