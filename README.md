# 阜外深圳医院临床 AI RAG 系统

一个基于 RAG (Retrieval-Augmented Generation) 的临床 AI 助手系统，专为心血管病例设计，支持知识图谱可视化和多轮对话。

## 功能特性

- **智能问答**: 基于 RAG 的临床问答，自动引用病例来源
- **混合检索**: 向量相似度检索 + BM25 关键词检索，提高召回率
- **知识图谱**: D3.js 可视化，支持增量展开和节点交互
- **图谱推理**: 基于知识图谱三元组的语义推理
- **多轮对话**: 保留上下文，支持连续追问
- **病例管理**: 浏览、搜索 36 个心血管急重症病例
- **PDF 上传**: 支持上传 PDF 病例并自动解析
- **用户认证**: JWT 双 token 机制，安全可靠

## 项目结构

```
fuwai-rag/
├── backend/                 # FastAPI 后端
│   ├── app/
│   │   ├── main.py         # FastAPI 应用入口
│   │   ├── config.py       # 配置管理
│   │   ├── database.py     # 数据库连接
│   │   ├── models/         # SQLAlchemy ORM 模型
│   │   │   ├── user.py     # 用户模型
│   │   │   ├── case.py     # 病例、段落、TF-IDF 索引
│   │   │   ├── chat.py     # 对话会话、消息
│   │   │   └── knowledge_graph.py # 知识图谱实体、关系
│   │   ├── schemas/        # Pydantic 请求/响应模型
│   │   ├── routers/        # API 路由
│   │   │   ├── auth.py     # 登录、注册、刷新 token
│   │   │   ├── chat.py     # 对话消息、会话管理
│   │   │   ├── cases.py    # 病例列表、段落详情
│   │   │   ├── graph.py    # 知识图谱子图、邻居节点
│   │   │   └── upload.py   # PDF 上传、病例解析
│   │   ├── services/       # 业务逻辑服务
│   │   │   ├── rag_service.py    # RAG 核心：检索 + LLM
│   │   │   ├── graph_service.py  # 知识图谱查询
│   │   │   ├── embedding_service.py # 向量嵌入
│   │   │   └── auth_service.py   # JWT 生成、密码哈希
│   │   └── core/           # 核心功能 (安全、依赖注入)
│   ├── scripts/            # 初始化脚本
│   │   ├── init_db.py      # 创建数据库表
│   │   ├── load_cases.py   # 加载 36 个病例
│   │   ├── build_tfidf_index.py # 构建 BM25 索引
│   │   ├── extract_graph.py # 提取知识图谱
│   │   └── generate_triple_embeddings.py # 三元组向量
│   ├── requirements.txt    # Python 依赖
│   └── .env.example        # 环境变量示例
├── frontend/               # React 前端
│   ├── src/
│   │   ├── pages/          # 页面组件
│   │   │   ├── ChatPage.tsx    # 主聊天界面 + 知识图谱
│   │   │   ├── KnowledgeBasePage.tsx # 病例知识库
│   │   │   ├── HistoryPage.tsx # 对话历史
│   │   │   ├── SettingsPage.tsx # 设置页面
│   │   │   ├── LoginPage.tsx   # 登录
│   │   │   └── RegisterPage.tsx # 注册
│   │   ├── components/     # 通用组件
│   │   │   └── Layout.tsx  # 页面布局
│   │   ├── services/       # API 服务
│   │   │   ├── api.ts      # Fetch 封装 + JWT 认证
│   │   │   └── auth.ts     # 登录/注册/注销
│   │   ├── App.tsx         # 主应用路由
│   │   └── main.tsx        # 入口文件
│   ├── package.json        # npm 依赖
│   └── .env.example        # 环境变量示例
├── data/                   # 临床案例数据
│   └── cardiovascular/     # 36 个心血管病例 JSON
│       ├── 阜外深圳医院临床案例·心血管急重症病例1.json
│       └── 阜外深圳医院临床案例·心血管急重症病例2.json
│   ├── emergency/          # 急诊科室 (预留)
│   ├── neurology/          # 神经内科 (预留)
│   ├── oncology/           # 肿瘤科 (预留)
│   ├── pediatrics/         # 儿科 (预留)
│   └── uploads/            # 用户上传文件
├── CLAUDE.md               # Claude Code 项目说明
└── README.md               # 本文件
```

## 技术栈

### 后端
- **框架**: FastAPI
- **数据库**: PostgreSQL + SQLAlchemy ORM
- **向量检索**: pgvector 扩展
- **认证**: JWT (access + refresh tokens) + bcrypt
- **中文分词**: jieba
- **AI 接口**: OpenAI-compatible API

### 前端
- **框架**: React 19 + TypeScript
- **构建工具**: Vite
- **样式**: TailwindCSS 4
- **可视化**: D3.js (力导向图)
- **路由**: React Router 7
- **Markdown**: react-markdown + KaTeX

## 环境要求

- Python 3.11+
- Node.js 18+
- PostgreSQL 14+ (需要 pgvector 扩展)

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

# 安装 pgvector 扩展 (可选，用于向量检索)
psql -d fuwai_rag -c "CREATE EXTENSION IF NOT EXISTS vector;"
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

# 复制环境变量文件并编辑
cp .env.example .env
```

编辑 `backend/.env` 文件，配置以下变量：

```ini
# 数据库连接
DATABASE_URL=postgresql://postgres:your_password@localhost:5432/fuwai_rag

# JWT 密钥 (生成一个随机的 256 位密钥)
SECRET_KEY=your-secret-key-here

# OpenAI 兼容 API 配置 (必需)
OPENAI_API_KEY=your-api-key
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_MODEL=gpt-4o-mini

# Embedding 配置
EMBEDDING_MODEL=text-embedding-3-small
EMBEDDING_DIMENSION=1536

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

# 生成三元组向量嵌入 (需要 pgvector)
python scripts/generate_triple_embeddings.py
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

# 复制环境变量文件并编辑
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

## 数据库模型

| 表名 | 描述 |
|------|------|
| `users` | 用户账户 (email, hashed_password, is_active) |
| `clinical_cases` | 病例主表 (case_number, title, diseases, treatments) |
| `case_sections` | 病例段落 (section_type, content, tfidf_vector JSONB) |
| `tfidf_index` | BM25 索引 (term, idf) |
| `chat_sessions` | 对话会话 (user_id, title, updated_at) |
| `chat_messages` | 对话消息 (role, content, sources JSONB, entities JSONB) |
| `graph_entities` | 知识图谱实体 (name, entity_type, embedding) |
| `graph_relationships` | 知识图谱关系 (source_id, target_id, relationship, embedding) |

## API 端点

| 端点 | 方法 | 描述 |
|------|------|------|
| `/api/v1/auth/login` | POST | 用户登录，返回 JWT tokens |
| `/api/v1/auth/register` | POST | 用户注册 |
| `/api/v1/auth/refresh` | POST | 刷新 access token |
| `/api/v1/chat/message` | POST | 发送消息，返回 AI 回复及引用来源 |
| `/api/v1/chat/reasoning` | POST | 图谱推理模式 |
| `/api/v1/chat/sessions` | GET | 获取对话会话列表 |
| `/api/v1/chat/sessions/{id}` | GET | 获取对话历史 |
| `/api/v1/cases` | GET | 获取病例列表 |
| `/api/v1/cases/{id}` | GET | 获取病例详情 |
| `/api/v1/cases/sections/{id}` | GET | 获取病例段落详情 |
| `/api/v1/graph/subgraph` | GET | 获取知识图谱子图 |
| `/api/v1/graph/neighbors` | GET | 获取节点邻居 (增量展开) |
| `/api/v1/upload/pdf` | POST | 上传 PDF 病例 |
| `/api/v1/api-config` | GET | 获取系统 API 配置 |

## 核心功能详解

### RAG 检索流程

```
用户问题 → jieba分词 → 混合检索(向量70% + BM25 30%) → Top 2 病例
    → 构建带引用标记的上下文 → LLM生成回复 → 解析引用 + 匹配实体
```

1. **混合检索**: 向量相似度检索语义相关内容，BM25 检索关键词匹配
2. **引用标注**: LLM 在回复中自动标注 `[1][2]` 引用来源
3. **实体匹配**: 从知识图谱中匹配回复中的实体名称

### 知识图谱推理流程

```
用户问题 → Embedding → 语义检索三元组 → 构建知识上下文 → LLM推理回答
    → 返回回答 + 关键三元组 + 可视化图谱
```

- 支持多轮追问，累积问题改写提高检索精度
- 三元组相似度阈值可调 (0.5-0.9)
- D3.js 实时可视化推理路径

### 认证流程

- JWT 双 token 机制 (access token 30分钟 + refresh token 7天)
- localStorage 存储 token
- 401 响应时自动刷新 token
- 所有请求自动携带 Authorization header

## 默认账户

系统初始化后，可通过以下命令创建管理员账户：

```bash
cd backend
source .venv/bin/activate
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

# 数据库迁移 (如果使用 Alembic)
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

## 部署建议

### Docker 部署 (推荐)

```bash
# 后端
docker build -t fuwai-backend ./backend
docker run -d -p 8000:8000 --env-file .env fuwai-backend

# 前端
docker build -t fuwai-frontend ./frontend
docker run -d -p 3000:80 fuwai-frontend
```

### 生产环境配置

1. 使用 HTTPS
2. 设置强密码和随机 SECRET_KEY
3. 配置 PostgreSQL 连接池
4. 启用 Gzip 响应压缩
5. 使用 CDN 加速静态资源

## 常见问题

**Q: pgvector 安装失败？**
A: 确保 PostgreSQL 版本 >= 14，并安装 pgvector 扩展。部分云数据库可能需要额外配置。

**Q: 向量检索没有结果？**
A: 检查 embedding 是否已生成，运行 `python scripts/generate_triple_embeddings.py`

**Q: 前端 401 错误？**
A: 检查 JWT token 是否过期，前端会自动刷新，确保 refresh token 有效。

## 许可证

本项目仅供内部研究和教育使用。

## 贡献指南

1. Fork 项目
2. 创建功能分支 (`git checkout -b feature/amazing-feature`)
3. 提交更改 (`git commit -m 'Add amazing feature'`)
4. 推送到分支 (`git push origin feature/amazing-feature`)
5. 创建 Pull Request