# 阜外深圳医院临床 AI RAG 系统

一个基于 RAG (Retrieval-Augmented Generation) 的临床 AI 助手系统，专为心血管病例设计，支持知识图谱可视化和多轮对话。

## 项目结构

```
fuwai-rag/
├── backend/                 # FastAPI 后端
│   ├── app/
│   │   ├── main.py         # FastAPI 应用入口
│   │   ├── config.py       # 配置管理
│   │   ├── database.py     # 数据库连接
│   │   ├── models/         # SQLAlchemy ORM 模型
│   │   ├── schemas/        # Pydantic 请求/响应模型
│   │   ├── routers/        # API 路由
│   │   ├── services/       # 业务逻辑服务
│   │   └── core/           # 核心功能 (安全、依赖注入)
│   ├── scripts/            # 初始化脚本
│   ├── requirements.txt    # Python 依赖
│   └── .env.example        # 环境变量示例
├── frontend/               # React 前端
│   ├── src/
│   │   ├── pages/          # 页面组件
│   │   ├── components/     # 通用组件
│   │   ├── services/       # API 服务
│   │   ├── App.tsx         # 主应用
│   │   └── main.tsx        # 入口文件
│   ├── package.json        # npm 依赖
│   └── .env.example        # 环境变量示例
├── data/                   # 临床案例数据 (JSON)
├── CLAUDE.md               # Claude Code 项目说明
└── README.md               # 本文件
```

## 技术栈

### 后端
- **框架**: FastAPI
- **数据库**: PostgreSQL + SQLAlchemy ORM
- **认证**: JWT (access + refresh tokens) + bcrypt
- **中文分词**: jieba
- **AI 接口**: OpenAI-compatible API

### 前端
- **框架**: React 19 + TypeScript
- **构建工具**: Vite
- **样式**: TailwindCSS 4
- **可视化**: D3.js (知识图谱)
- **路由**: React Router 7

## 环境要求

- Python 3.11+
- Node.js 18+
- PostgreSQL 14+

## 快速开始

### 1. 克隆项目

```bash
git clone <repository-url>
cd fuwai-rag
```

### 2. 配置数据库

确保 PostgreSQL 已安装并运行：

```bash
# 创建数据库
createdb fuwai_rag

# 或者使用 psql
psql -U postgres -c "CREATE DATABASE fuwai_rag;"
```

### 3. 配置后端

```bash
cd backend

# 创建 Python 虚拟环境
python -m venv .venv
source .venv/bin/activate  # Linux/macOS
# 或 .venv\Scripts\activate  # Windows

# 安装依赖
pip install -r requirements.txt

# 复制环境变量文件
cp .env.example .env
```

编辑 `backend/.env` 文件，配置以下变量：

```ini
# 数据库连接
DATABASE_URL=postgresql://postgres:your_password@localhost:5432/fuwai_rag

# JWT 密钥 (生成一个随机的 256 位密钥)
SECRET_KEY=your-secret-key-here

# JWT 过期时间
ACCESS_TOKEN_EXPIRE_MINUTES=30
REFRESH_TOKEN_EXPIRE_DAYS=7

# OpenAI 兼容 API 配置
OPENAI_API_KEY=your-api-key
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_MODEL=gpt-4o-mini

# CORS 允许的前端地址
CORS_ORIGINS=http://localhost:3000
```

### 4. 初始化后端数据

```bash
# 确保在 backend 目录下，虚拟环境已激活

# 创建数据库表
python scripts/init_db.py

# 加载临床案例数据 (36 个心血管病例)
python scripts/load_cases.py

# 构建 BM25 索引用于检索
python scripts/build_tfidf_index.py

# 提取知识图谱实体和关系
python scripts/extract_graph.py
```

### 5. 启动后端服务

```bash
# 开发模式
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000

# 生产模式
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

后端 API 文档: http://localhost:8000/docs

### 6. 配置前端

```bash
cd ../frontend

# 安装依赖
npm install

# 复制环境变量文件
cp .env.example .env
```

编辑 `frontend/.env` 文件：

```ini
VITE_API_URL=http://localhost:8000/api/v1
```

### 7. 启动前端服务

```bash
# 开发模式
npm run dev

# 生产构建
npm run build
npm run preview
```

前端访问地址: http://localhost:3000

## API 端点

| 端点 | 方法 | 描述 |
|------|------|------|
| `/api/v1/auth/login` | POST | 用户登录，返回 JWT tokens |
| `/api/v1/auth/register` | POST | 用户注册 |
| `/api/v1/chat/message` | POST | 发送消息，返回 AI 回复及引用来源 |
| `/api/v1/chat/sessions/{id}` | GET | 获取对话历史 |
| `/api/v1/cases` | GET | 获取病例列表 |
| `/api/v1/cases/sections/{id}` | GET | 获取病例段落详情 |
| `/api/v1/graph/subgraph` | GET | 获取知识图谱子图 |
| `/api/v1/graph/neighbors` | GET | 获取节点邻居 (增量展开) |

## 核心功能

### RAG 检索流程

1. 使用 jieba 对查询进行中文分词
2. 通过 PostgreSQL JSONB 操作符筛选相关段落
3. BM25 算法评分，返回 Top 5 相关段落
4. 构建带引用标记的上下文提示词
5. 调用 LLM 生成回复
6. 解析回复中的引用和实体提及

### 知识图谱

- 从病例中提取疾病、症状、药物、手术等实体
- D3.js 力导向图可视化
- 点击节点增量展开邻居节点
- 节点颜色按实体类型区分

### 认证流程

- JWT 双 token 机制 (access + refresh)
- localStorage 存储 token
- 401 响应时自动刷新 token

## 默认账户

系统初始化后，可通过以下命令创建管理员账户：

```bash
# 使用 Python 创建用户
cd backend
python -c "
from app.database import SessionLocal
from app.models.user import User
from app.core.security import get_password_hash

db = SessionLocal()
user = User(email='admin@example.com', hashed_password=get_password_hash('admin123'), is_active=True)
db.add(user)
db.commit()
print('Admin user created: admin@example.com / admin123')
"
```

## 开发命令

### 后端

```bash
cd backend
source .venv/bin/activate

# 运行开发服务器
uvicorn app.main:app --reload

# 数据库迁移
alembic revision --autogenerate -m "description"
alembic upgrade head
```

### 前端

```bash
cd frontend

# 开发服务器
npm run dev

# 类型检查
npm run lint

# 构建生产版本
npm run build
```

## 许可证

本项目仅供内部使用。