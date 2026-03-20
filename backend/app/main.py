from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import settings
from .routers import auth, chat, cases, graph, user

app = FastAPI(title="临床智绘 AI Backend", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router, prefix="/api/v1/auth", tags=["auth"])
app.include_router(user.router, prefix="/api/v1/users", tags=["users"])
app.include_router(chat.router, prefix="/api/v1/chat", tags=["chat"])
app.include_router(cases.router, prefix="/api/v1/cases", tags=["cases"])
app.include_router(graph.router, prefix="/api/v1/graph", tags=["graph"])


@app.get("/health")
def health():
    return {"status": "ok"}
