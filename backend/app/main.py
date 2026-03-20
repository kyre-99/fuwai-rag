from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
import os

from .config import settings
from .routers import auth, chat, cases, graph, user, api_config, upload

app = FastAPI(title="临床智绘 AI Backend", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# 静态文件服务 - 用于图片访问
static_dir = "/root/Project/fuwai-rag/backend/static"
os.makedirs(static_dir, exist_ok=True)
app.mount("/static", StaticFiles(directory=static_dir), name="static")

app.include_router(auth.router, prefix="/api/v1/auth", tags=["auth"])
app.include_router(user.router, prefix="/api/v1/users", tags=["users"])
app.include_router(chat.router, prefix="/api/v1/chat", tags=["chat"])
app.include_router(cases.router, prefix="/api/v1/cases", tags=["cases"])
app.include_router(graph.router, prefix="/api/v1/graph", tags=["graph"])
app.include_router(api_config.router, prefix="/api/v1/api-config", tags=["api-config"])
app.include_router(upload.router, prefix="/api/v1/upload", tags=["upload"])


@app.get("/health")
def health():
    return {"status": "ok"}
