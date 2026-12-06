from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from app.config import settings
from app.database import init_db
from app.api.auth import router as auth_router
from app.api.folders import router as folders_router
from app.api.decisions import router as decisions_router
from app.api.uploads import router as uploads_router
from app.api.transcription import router as transcription_router
from app.api.structuring import router as structuring_router
from app.api.gaps import router as gaps_router
from app.api.analysis import router as analysis_router
from app.api.roadmap import router as roadmap_router
from app.api.outcomes import router as outcomes_router
from app.api.rag import router as rag_router, bulk_router as rag_bulk_router
from app.api.domain_knowledge import router as domain_knowledge_router
from app.api.meeting_ws import router as meeting_ws_router
from app.api.webhooks import router as webhooks_router
from app.api.meeting_bot import router as meeting_bot_router


# Lifespan context manager for application initialization and teardown
@asynccontextmanager
async def lifespan(app: FastAPI):
    # Ensure storage directory exists
    try:
        _ = settings.storage_path
    except Exception as exc:
        logger.warning(f"Could not prepare storage directory: {exc}")
    # Initialize database tables and execute incremental SQLite migrations
    try:
        init_db()
    except Exception as exc:
        logger.error(f"init_db failed during lifespan: {exc}")
    yield
    # Cleanly dispose database engine on shutdown to prevent Uvicorn hanging on reload
    try:
        from app.database import engine
        engine.dispose()
    except Exception as exc:
        logger.warning(f"Error disposing database engine: {exc}")


app = FastAPI(
    title=settings.project_name,
    debug=settings.debug,
    lifespan=lifespan,
    docs_url="/docs",
    redoc_url="/redoc",
    openapi_url="/openapi.json",
)

# Configure CORS for frontend connectivity (including Google Cloud Run AI Studio previews and Cloudflare tunnels)
cors_allowed_list = [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "https://ais-dev-cdsjf4nyu3rxyb5jai7lo3-899172124060.asia-northeast1.run.app",
    "https://ais-pre-cdsjf4nyu3rxyb5jai7lo3-899172124060.asia-northeast1.run.app",
]
if isinstance(settings.cors_origins, list):
    for origin in settings.cors_origins:
        if origin not in cors_allowed_list:
            cors_allowed_list.append(origin)
elif isinstance(settings.cors_origins, str) and settings.cors_origins not in cors_allowed_list:
    cors_allowed_list.append(settings.cors_origins)

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_allowed_list,
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1|.*\.run\.app|.*\.trycloudflare\.com)(:\d+)?$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    """Enforce Cloudflare and enterprise perimeter HTTP security headers."""
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    response.headers["X-XSS-Protection"] = "1; mode=block"
    return response


import logging
import re
from starlette.exceptions import HTTPException as StarletteHTTPException
from fastapi.exceptions import RequestValidationError

logger = logging.getLogger("decisionlens.main")

CORS_ORIGIN_REGEX = re.compile(r"^https?://(localhost|127\.0\.0\.1|.*\.trycloudflare\.com)(:\d+)?$")


def _cors_headers_for(request: Request, extra_headers=None):
    """Safely inject CORS headers only for explicitly permitted origins."""
    headers = dict(extra_headers) if extra_headers else {}
    origin = request.headers.get("origin")
    if origin and (origin in settings.cors_origins or CORS_ORIGIN_REGEX.match(origin)):
        headers["Access-Control-Allow-Origin"] = origin
        headers["Access-Control-Allow-Credentials"] = "true"
        headers["Access-Control-Allow-Methods"] = "*"
        headers["Access-Control-Allow-Headers"] = "*"
    return headers


@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(request: Request, exc: StarletteHTTPException):
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": exc.detail},
        headers=_cors_headers_for(request, getattr(exc, "headers", None)),
    )


from fastapi.encoders import jsonable_encoder


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    return JSONResponse(
        status_code=422,
        content={"detail": jsonable_encoder(exc.errors())},
        headers=_cors_headers_for(request),
    )


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    logger.error(
        "Unhandled server exception on %s %s: %s",
        request.method,
        request.url.path,
        exc,
        exc_info=True,
    )
    return JSONResponse(
        status_code=500,
        content={
            "detail": "Internal server error",
            "error": str(exc) if settings.debug else "An unexpected error occurred",
        },
        headers=_cors_headers_for(request),
    )


# Mount API routers
app.include_router(auth_router, prefix="/api")
app.include_router(folders_router, prefix="/api")
app.include_router(decisions_router, prefix="/api")
app.include_router(uploads_router, prefix="/api")
app.include_router(transcription_router, prefix="/api")
app.include_router(structuring_router, prefix="/api")
app.include_router(gaps_router, prefix="/api")
app.include_router(analysis_router, prefix="/api")
app.include_router(roadmap_router, prefix="/api")
app.include_router(outcomes_router, prefix="/api")
app.include_router(rag_router, prefix="/api")
app.include_router(rag_bulk_router, prefix="/api")
app.include_router(domain_knowledge_router, prefix="/api")
app.include_router(meeting_ws_router)
app.include_router(webhooks_router, prefix="/api")
app.include_router(meeting_bot_router, prefix="/api")


@app.get("/", tags=["General"])
async def root():
    return {
        "message": f"Welcome to {settings.project_name}",
        "docs": "/docs",
        "health": "/api/health",
    }


@app.get("/api/health", tags=["Health"])
async def health_check():
    return {
        "status": "ok",
        "project": settings.project_name,
        "environment": settings.environment,
        "version": "1.0.0",
        "storage_ready": settings.storage_path.is_dir(),
    }
