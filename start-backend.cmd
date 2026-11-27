@echo off
REM Local demo on SQLite. For PostgreSQL, set DATABASE_URL in backend\.env instead.
cd /d %~dp0backend
if not exist .venv ( python -m venv .venv && .venv\Scripts\python -m pip install -r requirements.txt )
if not exist .env ( set DATABASE_URL=sqlite:///./clinova.db )
.venv\Scripts\python -m app.seed
.venv\Scripts\python -m uvicorn app.main:app --port 8100 --reload
