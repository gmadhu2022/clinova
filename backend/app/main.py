"""Clinova EDC — FastAPI application."""
import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import select

from .config import get_settings
from .database import Base, SessionLocal, engine
from .models import User
from .routers import admin, auth, capture, cleaning, design, release, reports, setup_ext, studies
from .security import hash_password

settings = get_settings()
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

app = FastAPI(
    title="Clinova EDC API",
    version="1.0.0",
    description=(
        "Electronic Data Capture for clinical trials, built for 21 CFR Part 11.\n\n"
        "Authenticate with `POST /api/v1/auth/token` (OAuth2 password flow) and send the token as "
        "`Authorization: Bearer <token>`. Every write is recorded in a hash-chained audit trail."
    ),
    docs_url="/api/docs",
    redoc_url="/api/redoc",
    openapi_url="/api/openapi.json",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in settings.cors_origins.split(",") if o.strip()],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Cache-Control"] = "no-store"
    return response


@app.exception_handler(RequestValidationError)
async def validation_handler(_: Request, exc: RequestValidationError):
    errors = {}
    for e in exc.errors():
        loc = ".".join(str(x) for x in e["loc"] if x not in ("body", "query", "path"))
        errors[loc or "request"] = e["msg"]
    return JSONResponse(status_code=422, content={"detail": {"message": "Please correct the highlighted fields", "errors": errors}})


API = "/api/v1"
for r in (auth.router, admin.router, studies.router, design.router, capture.router, cleaning.router, release.router,
          reports.router, reports.portfolio, setup_ext.router):
    app.include_router(r, prefix=API)


@app.get("/api/health", tags=["System"])
def health():
    return {"status": "ok", "app": settings.app_name}


@app.on_event("startup")
def startup():
    Base.metadata.create_all(engine)
    with SessionLocal() as db:
        if not db.execute(select(User).limit(1)).scalar():
            db.add(User(email="admin@clinova.com", full_name="System Administrator", is_superuser=True,
                        password_hash=hash_password("Clinova@2026"), must_change_password=True))
            db.commit()
            logging.getLogger("clinova").warning("Created bootstrap admin admin@clinova.com / Clinova@2026 — change it now.")
    if settings.seed_demo_data:
        # Keep an existing demo study in step with the current CRF design (idempotent, never deletes data),
        # independent of how the host starts the service.
        try:
            from .seed import upgrade_demo

            with SessionLocal() as db:
                for line in upgrade_demo(db):
                    logging.getLogger("clinova").warning(line)
        except Exception:  # never block start-up on the demo upgrade
            logging.getLogger("clinova").exception("Demo study upgrade failed")
