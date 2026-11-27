# Clinova — Clinical Trials EDC

Electronic Data Capture for clinical trials, built for **21 CFR Part 11**. Clinova is both a web
application and a documented REST API.

| Layer    | Stack |
|----------|-------|
| Frontend | React 18 · TypeScript · Vite · Tailwind CSS v4 · TanStack Query · Recharts · lucide-react |
| Backend  | Python 3.12 · FastAPI · SQLAlchemy 2 · Pydantic 2 · JWT (python-jose) · bcrypt |
| Database | PostgreSQL 16 (SQLite accepted for local demos) |
| Optional | SMTP for invitations and go-live mail · Groq API key (`GROQ_API_KEY`) for AI CRF drafting and AI-assisted entry |

## What's in it

The study lifecycle from the requirements meeting, end to end:

1. **Study setup**: study information, documents (SHA-256 fingerprinted), enrolled sites, and a study team with role-based access per study and per site.
2. **IWRS & supplies**: study arms with allocation ratio (1:1, 2:1, …), kit definitions, kit generation (numbers shuffled across arms so they never reveal treatment), permuted-block randomization schedule, and kit assignment at randomization.
3. **CRF designer (database builder)**: forms with field declarations (item type, size, decimals, value list, mandatory, range, unit, derivation, skip logic), value lists, live preview, form approval, a visit × form schedule of activities, and edit checks.
4. **Release management**: Design → UAT → Production → Locked. Each step needs e-signed approval from two people other than the requester (segregation of duties). Readiness checks run first. On go-live every team member is e-mailed the URL and their role.
5. **Patient enrollment**: screening number = study number (4 digits) + site number (2 digits) + `S` + sequence (e.g. `230401S001`). Initials must be letters only. Status changes need a reason. IWRS randomization is available from the subject list or the randomization visit.
6. **eCRF data entry, manual**: patient list → visits with an SDV / PI sign-off / Freeze / Lock progress bar → forms in tabs, with per-field query flags and audit history. Fields are validated against their type. Mandatory fields are enforced on submit. A reason for change is required once data has been submitted.
7. **eCRF data entry, AI-based**: paste source notes and Clinova proposes a value for each field, with confidence and the evidence it used. You review and accept. Values are tagged `AI` in the audit trail, with you recorded as the author.
8. **Query management**: system (edit check), DM, CRA and medical-monitor queries. Cycle: open → site responds → close, or re-query and repeat. System queries close themselves when the data is corrected.
9. **Protocol deviations**: missed and out-of-window visits are raised automatically. The site responds with a corrective/preventive action (CAPA), and a monitor or data manager closes the deviation.
10. **Review & sign-off**: CRA source data verification (SDV) → investigator e-signature → DM freeze → DM lock (e-signature), with bulk actions. Any data change after review resets SDV and the signature.
11. **Dashboard & reports**: KPIs, form review pipeline, site review queue, query aging, enrollment trend, subject status, CSV exports (data, queries, audit trail), and a study portfolio.
12. **Study setup module** (Octalsoft layout): Study Setup, Study Documents, Study Arm, Kit Definition, Kit Generate (with Inward Details), Randomization, Enrolled Sites, Study Team, Delegation Log (PI e-signed), Study Schedule, CRF Setup (Dynamic / Static / Multi Column / Dropped CRFs, Field Declaration grid with Apply Changes, Deleted Audit and Open Design CRF, plus **Draft from protocol**), Value Lists, Edit Checks, Query Setup, Lab Pages Declaration (site/sex normal ranges), CRF Status and Dynamic Workflow (choose which of SDV / PI sign / freeze a study requires).
13. **eCRF extras**: Subject Matrix with the eCRF legend, visit attachments, Export CRF PDF (this form, whole visit, blank annotated CRF), page-wise query report, mandatory-field pop-up, autofill items, quick buttons for AE / con-meds / pain scales / unscheduled visit, and a communication centre (floating chat button) that also e-mails the team.
14. **Administration**: users (invite, reset, unlock, deactivate with a reason), e-mail outbox, and a Part 11 control map.

### Blinding
* **Open label**: everyone sees the arm.
* **Single-blind**: staff see the arm; the subject (not a system user) does not.
* **Double-blind**: only the *Unblinded Pharmacist* role sees the arm and the randomization list. Everyone else, including system administrators, sees "Blinded".

### 21 CFR Part 11 controls
| Requirement | Implementation |
|---|---|
| 11.10(d) access | Unique e-mail user names, bcrypt hashes, study/site role checks on every API call |
| 11.10(e) audit trail | Append-only `audit_log`. Each row stores user, UTC time, old value, new value, reason, IP, and a SHA-256 hash chained to the previous row. `GET /api/v1/admin/audit/verify` re-checks the whole chain |
| 11.10(f) operational checks | Enforced sequence: submit → SDV → sign → freeze → lock. Design changes only in the DESIGN environment |
| 11.50 / 11.70 signatures | Signer name, time and meaning are shown and stored, linked to the record with a manifest hash |
| 11.200 signing | Password re-entry for every signature |
| 11.300 passwords | Complexity rules, 90-day expiry, history of 5, forced change of temporary passwords, lockout after 5 failures, 30-minute idle sign-out |

## Run locally (Windows, no Docker)

Requirements: Python 3.12+ and Node 20+. The backend uses **port 8100**; the UI proxies `/api` to it.

```bat
start-backend.cmd     :: API on http://localhost:8100
start-frontend.cmd    :: UI  on http://localhost:5173  (API page: sidebar → API; Swagger: /api/docs)
```

Without a `backend\.env` file, the backend uses SQLite (`backend\clinova.db`) and loads the demo study.
To use PostgreSQL, copy `backend\.env.example` to `backend\.env`, set `DATABASE_URL`, then run
`python -m app.seed` once.

Manual equivalent:
```bash
cd backend
python -m venv .venv && .venv/Scripts/pip install -r requirements.txt
set DATABASE_URL=sqlite:///./clinova.db
.venv/Scripts/python -m app.seed            # --reset to rebuild the demo
.venv/Scripts/python -m uvicorn app.main:app --port 8100
cd ../frontend && npm install && npm run dev
```

## Run with Docker (PostgreSQL)

```bash
cp backend/.env.example backend/.env     # set SECRET_KEY, SMTP_*, GROQ_API_KEY
docker compose up --build
```
UI at http://localhost:8080, API docs at http://localhost:8080/api/docs.

## Demo accounts (password `Clinova@2026`)

| User | Role |
|---|---|
| admin@clinova.com | System administrator / study admin |
| dm@clinova.com | Data manager (queries, freeze, lock, release) |
| crc@clinova.com | CRC, site 01 (enrollment, data entry, query responses) |
| crc2@clinova.com | CRC, site 02 (sees only site 02) |
| pi@clinova.com | Principal investigator, site 01 (e-signature) |
| cra@clinova.com | Monitor (SDV, queries) |
| sponsor@clinova.com / mm@clinova.com | Sponsor / medical monitor (release approval) |
| pharmacist@clinova.com | Unblinded pharmacist (sees arms) |
| auditor@clinova.com | Read-only auditor |

The demo study `HCR/III/POLPARAPI/03/2023` is a double-blind Phase III study (Polmacoxib + Paracetamol
vs Etoricoxib + Paracetamol). It has 3 sites, 13 CRFs, 6 visits, 9 edit checks and 80 kits. It was
released through UAT to Production with e-signed approvals. Its 7 subjects include data entered,
system queries, a DM query cycle, SDV, PI signatures, a locked form and protocol deviations.

## API

* Swagger UI: `/api/docs`, ReDoc: `/api/redoc`, OpenAPI JSON: `/api/openapi.json`
* Authenticate with `POST /api/v1/auth/token` (OAuth2 password form), then send `Authorization: Bearer <token>`.
* The API enforces the same role and site permissions as the UI and records every write in the audit trail.

## Project layout
```
backend/app/
  main.py            app, CORS, security headers, startup
  models.py          data model (study build, IWRS, capture, cleaning, Part 11)
  audit.py           hash-chained audit trail + verification
  security.py deps.py   auth, password policy, RBAC, e-signature
  services/          randomization, edit checks, AI extraction, mailer
  routers/           auth, admin, studies, design, capture, cleaning, release, reports
  seed.py            builds the demo study through the API
frontend/src/
  components/        Logo (animated), Layout, UI kit, FieldInput, ESign, QueryThread, AuditDrawer
  pages/             Dashboard, Subjects, DataEntry, FormEntry, AIEntry, Queries, Deviations,
                     Review, StudySetup, Iwrs, Designer, Release, Reports, Audit, Admin, Developers
```

## Before production use
* Set a strong `SECRET_KEY`, serve over HTTPS, and configure SMTP.
* Schema changes currently use `create_all`. Add Alembic migrations before the first schema change on a live database.
* Computer system validation (IQ/OQ/PQ) of your deployment is still required for regulated use. The controls above support it but do not replace it.
