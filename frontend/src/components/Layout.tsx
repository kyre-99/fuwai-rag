import React from 'react';
import {
  MessageSquare,
  History,
  LogOut,
  Activity,
  Settings,
  Heart,
  Brain,
  Ribbon,
  Baby,
  AlertCircle
} from 'lucide-react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { logout, getStoredUser } from '../services/auth';

// 科室配置
export const DEPARTMENTS = [
  { id: 'cardiovascular', name: '心血管科', icon: Heart, color: 'text-red-500' },
  { id: 'neurology', name: '神经内科', icon: Brain, color: 'text-purple-500' },
  { id: 'oncology', name: '肿瘤科', icon: Ribbon, color: 'text-pink-500' },
  { id: 'pediatrics', name: '儿科', icon: Baby, color: 'text-blue-500' },
  { id: 'emergency', name: '急诊医学', icon: AlertCircle, color: 'text-orange-500' },
] as const;

export type DepartmentId = typeof DEPARTMENTS[number]['id'];

export const Sidebar = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const user = getStoredUser();
  const [searchParams] = useSearchParams();
  const selectedDepartment = searchParams.get('department') || 'cardiovascular';

  const navItems = [
    { icon: MessageSquare, label: '开启新对话', path: '/chat', isNew: true },
    { icon: History, label: '对话历史', path: '/history' },
  ];

  const handleNewChat = () => {
    navigate('/chat', { state: { newChat: Date.now() } });
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const handleDepartmentClick = (deptId: string) => {
    navigate(`/knowledge?department=${deptId}`);
  };

  return (
    <aside className="hidden lg:flex flex-col h-screen w-72 fixed left-0 top-0 bg-surface-container-low border-r border-outline-variant/20 pt-4 pb-8 z-40">
      <div className="px-6 mb-8 flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-primary flex items-center justify-center text-on-primary">
          <Activity size={24} />
        </div>
        <div>
          <h2 className="font-headline text-lg font-bold text-primary">临床对话助手</h2>
          <p className="text-[10px] uppercase tracking-widest text-on-surface-variant font-medium">精准 AI 临床对话</p>
        </div>
      </div>

      {user && (
        <div className="px-6 mb-4">
          <p className="text-xs text-on-surface-variant">欢迎，<span className="font-bold text-on-surface">{user.username}</span></p>
        </div>
      )}

      <nav className="flex-1 px-4 space-y-1">
        {navItems.map((item) => (
          item.isNew ? (
            <button
              key={item.path}
              onClick={handleNewChat}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg transition-all duration-200 font-medium text-sm ${
                location.pathname === item.path
                  ? 'bg-white text-primary shadow-sm font-bold'
                  : 'text-on-surface-variant hover:bg-surface-container-high'
              }`}
            >
              <item.icon size={18} />
              <span>{item.label}</span>
            </button>
          ) : (
            <Link
              key={item.path}
              to={item.path}
              className={`flex items-center gap-3 px-4 py-3 rounded-lg transition-all duration-200 font-medium text-sm ${
                location.pathname === item.path
                  ? 'bg-white text-primary shadow-sm font-bold'
                  : 'text-on-surface-variant hover:bg-surface-container-high'
              }`}
            >
              <item.icon size={18} />
              <span>{item.label}</span>
            </Link>
          )
        ))}

        {location.pathname === '/knowledge' && (
          <div className="pt-6 pb-2 px-4">
            <p className="text-[10px] font-bold text-outline uppercase tracking-wider mb-3">专科知识库</p>
            <div className="space-y-1">
              {DEPARTMENTS.map((dept) => {
                const isSelected = selectedDepartment === dept.id;
                return (
                  <button
                    key={dept.id}
                    onClick={() => handleDepartmentClick(dept.id)}
                    className={`w-full flex items-center gap-2 py-2 px-3 rounded-lg text-sm transition-all ${
                      isSelected
                        ? 'bg-primary/10 text-primary font-bold'
                        : 'text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
                    }`}
                  >
                    <dept.icon size={16} className={isSelected ? 'text-primary' : dept.color} />
                    <span>{dept.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </nav>

      <div className="px-4 mt-auto space-y-1">
        <button
          onClick={handleLogout}
          className="w-full flex items-center gap-3 text-on-surface-variant px-4 py-3 hover:bg-surface-container-high rounded-lg transition-all text-sm font-medium"
        >
          <LogOut size={18} />
          <span>退出登录</span>
        </button>
      </div>
    </aside>
  );
};

export const TopNav = () => {
  const location = useLocation();
  const user = getStoredUser();

  return (
    <header className="w-full sticky top-0 z-50 bg-surface/80 backdrop-blur-md flex justify-between items-center px-8 h-16 border-b border-outline-variant/10">
      <div className="flex items-center gap-12">
        <Link to="/" className="text-xl font-bold text-primary font-headline tracking-tight">临床智绘 AI</Link>
        <nav className="hidden md:flex gap-8 items-center">
          <Link
            to="/chat"
            className={`font-headline font-semibold tracking-tight text-sm transition-colors ${
              location.pathname === '/chat' ? 'text-primary border-b-2 border-primary pb-1' : 'text-on-surface-variant hover:text-secondary'
            }`}
          >
            对话
          </Link>
          <Link
            to="/knowledge"
            className={`font-headline font-semibold tracking-tight text-sm transition-colors ${
              location.pathname === '/knowledge' ? 'text-primary border-b-2 border-primary pb-1' : 'text-on-surface-variant hover:text-secondary'
            }`}
          >
            知识库
          </Link>
        </nav>
      </div>

      <div className="flex items-center gap-4">
        <Link to="/settings" className={`p-2 transition-all rounded-full hover:bg-surface-container ${location.pathname === '/settings' ? 'text-primary bg-primary-container/10' : 'text-on-surface-variant'}`}>
          <Settings size={20} />
        </Link>
        <div className="w-8 h-8 rounded-full bg-primary flex items-center justify-center text-white text-xs font-bold">
          {user?.username?.charAt(0).toUpperCase() || 'U'}
        </div>
      </div>
    </header>
  );
};
