<div align="center">

# ☁️ Cloud IaC Agent

**Turn a hand-built AWS setup into Terraform you can review, reuse and trust.**

![Status](https://img.shields.io/badge/status-prototype-orange)
![Data](https://img.shields.io/badge/data-sample%20only-blue)
![Real AWS scanner](https://img.shields.io/badge/real%20AWS%20scanner-not%20built-red)
![Python](https://img.shields.io/badge/python-3.10-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Terraform](https://img.shields.io/badge/Terraform%20%2F%20OpenTofu-compatible-7B42BC?logo=terraform&logoColor=white)

*A person approves everything. The tool never changes a cloud account.*

</div>

---

## 🧭 The idea in one minute

Many companies built their AWS setup by clicking around the console, with no Infrastructure as Code (IaC). Nobody
has a blueprint, and copying each resource into fixed code does not give a team something it can reuse.

**Where this is going:** read the setup, map how its parts depend on each other, find the parts that repeat, and turn
them into reusable Terraform modules, with evidence that each module matches what is running. **The module part is not
built yet.**

**What works today:** the project reads a description of a setup and produces:

| 📋 A report | 🧱 Terraform (current) | 🔧 Terraform (proposed) |
| --- | --- | --- |
| Risks and wasted spend, each with a written reason, a fix and a sourced estimate | Code that describes the setup **as it is**, with `import` blocks so Terraform adopts what exists | A second copy with a few safe fixes, plus a `fixes.diff` to review |

## ⚠️ Read this first: what is real and what is not

- **All data is invented** (`sample/estate.json`) **or an estate file you upload yourself.**
- **Reusable modules are NOT built.** Today's Terraform is flat: one folder per `app` tag, one block per resource.
- **The scanner for a real AWS account is NOT finished.** `app/scanning/` holds a read-only EC2 collector and mapper,
  tested on hand-made answers only. Nothing in the app calls them, and they have never run on a real account. In the
  web app, "Connect AWS" is shown as *coming soon*.
- `app/scanning/rules.py` is a small early sketch that nothing imports. It is not a scanner.
- Dollar figures are **estimates**, for **one region** (`us-east-1`), each with its method, source and date.
- The tool never runs `plan` or `apply`.
- Accuracy on real accounts has **not** been measured.

## 🔄 How it works

```mermaid
flowchart LR
    A[Estate file<br/>JSON] --> B[Strict checks<br/>untrusted input]
    B --> C[14 fixed rules]
    C --> D[Report<br/>risk + cost]
    B --> E[Terraform templates]
    E --> F[current/]
    E --> G[proposed/<br/>safe fixes]
    F --> H[fixes.diff]
    G --> H
    E --> I[GAPS.txt<br/>what could not be written]
    I --> D
```

1. **Estate** – resources and how they depend on each other, validated by `app/estate.py`.
2. **Findings** – 14 fixed rules in code. A rule fires only on an explicit bad value. A missing setting is never a
   finding; it is listed under *could not check*.
3. **Report** – `report.md` and `report.json`: findings, estimated savings and a coverage section.
4. **Terraform** – written from templates, never by a language model. Missing data (for example an AMI) becomes a
   listed **gap**, never an invented value. One folder per `app` tag, `shared` first, with an `APPLY_ORDER.md`.
5. **Proposed fixes** – a second copy of the Terraform plus the diff.

> The Terraform is generated before the report, because the report needs to know which resources got Terraform and
> which gaps exist (`app/pipeline.py`).

### 🔍 The 14 checks

| Rule | Severity | Kind | Applies to |
| --- | :---: | :---: | --- |
| `sg-admin-open` | 🔴 high | risk | security group |
| `sg-db-ports-open` | 🔴 high | risk | security group |
| `sg-all-traffic-open` | 🔴 high | risk | security group |
| `s3-no-public-access-block` | 🔴 high | risk | S3 bucket |
| `rds-public` | 🔴 high | risk | RDS instance |
| `rds-no-backups` | 🟠 medium | risk | RDS instance |
| `rds-unencrypted` | 🟠 medium | risk | RDS instance |
| `ec2-imdsv1` | 🟠 medium | risk | EC2 instance |
| `ec2-public-ip` | 🟠 medium | risk | EC2 instance |
| `ebs-unattached` | 🟠 medium | cost | EBS volume |
| `ebs-gp2` | 🔵 low | cost | EBS volume |
| `ec2-stopped-long` | 🔵 low | cost | EC2 instance |
| `snapshot-old` | 🔵 low | cost | EBS snapshot |
| `eip-unassociated` | 🔵 low | cost | Elastic IP |

Four of the five cost rules have price estimators (`app/reporting/pricing.py`); a stopped server is not estimated yet. Prices are dated in that file and exist
for `us-east-1` only; otherwise the report says "not estimated". Snapshot figures are upper bounds ("up to"). When
one resource has several cost findings, only the largest estimate is counted, so savings are never added twice.

### 🧱 Terraform support

Templates exist for **three** types: **security group**, **S3 bucket** and **EC2 instance**. Other types (RDS, EBS
volumes and snapshots, Elastic IPs, VPCs) may be checked by rules but get no Terraform. They show up in the gaps list
as "not supported yet".

Fix mode proposes only three changes and never deletes anything:

| Fix | What it does |
| --- | --- |
| Open SSH or remote desktop | Limits the rule to `var.admin_cidr`, a variable with **no default** that refuses `0.0.0.0/0`, so a person must choose the range |
| S3 bucket without a public access block | Adds a block with all four protections on |
| EC2 instance allowing IMDSv1 | Requires IMDSv2 |

Everything else is marked *needs a person* or *not yet supported*.

---

## 🚀 Quick start (no database, no Docker)

Windows PowerShell, from the repository folder:

```powershell
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
python -m scripts.run_demo
```

This reads `sample/estate.json` and writes to `build/demo/`:

```text
build/demo/
├── report.md
├── report.json
└── terraform/
    ├── current/<layer>/main.tf   (+ APPLY_ORDER.md)
    ├── proposed/<layer>/main.tf  (+ APPLY_ORDER.md)
    ├── fixes.diff
    └── GAPS.txt
```

Add `--llm` to let an optional local model reword explanations (off by default; the report works without it).
The script prints a **SAMPLE DATA** banner and a short summary. The sample numbers are pinned in
`tests/test_pipeline.py`.

<details>
<summary><b>Check the generated Terraform</b> (downloads the AWS provider)</summary>

Run in each folder under `build/demo/terraform/current` and `build/demo/terraform/proposed`:

```powershell
tofu init -backend=false
tofu validate
```

Do **not** run `tofu plan` or `tofu apply` on this output.

</details>

## 🖥️ Run the full app (API, worker, web)

You need PostgreSQL 16 and Redis 7. Copy `.env.example` to `.env` and replace the `CHANGE_ME` placeholders.
**Never commit `.env`.**

<details>
<summary><b>Environment variables</b></summary>

| Variable | Used for |
| --- | --- |
| `DATABASE_URL` | the app and migrations |
| `TEST_DATABASE_URL` | tests (the database name must end in `_test`) |
| `POSTGRES_PASSWORD` | Docker Compose (it refuses to start without it) |
| `REDIS_URL` | the queue; empty disables Redis |
| `LLM_BACKEND`, `OLLAMA_MODEL` | optional explanations (`ollama` is the default) |

</details>

<details>
<summary><b>Docker Compose notes</b></summary>

`docker-compose.yaml` defines `db` (published on host port **5433**), `redis`, `api` (port 8000) and `worker`.
It does **not** publish Redis to the host. The Dockerfile copies only `app` and `sample`, so run migrations from your
own machine. If you run the API and worker on your machine instead, point `DATABASE_URL` and `REDIS_URL` at a
Postgres and a Redis you can reach.

</details>

```powershell
alembic upgrade head                 # create or update the tables
uvicorn app.main:app --reload        # API on http://127.0.0.1:8000  (docs at /docs)
python -m app.worker                 # runs queued scans (needs Redis)
cd site
npm install
npm run dev                          # web app; /api is forwarded to 127.0.0.1:8000
```

| Where | What you get |
| --- | --- |
| `/` | Public website: how it works, checks, security, sample report, FAQ, request access, privacy and terms drafts |
| `/app/connect` | Choose a source: the sample estate or an uploaded file (Connect AWS is *coming soon*) |
| `/app/scans` | Scan list, with live progress |
| `/app/scans/<id>` | One scan: overview, Findings, Terraform (current, proposed, diff, zip) and Checks tabs |
| `/app/policies`, `/app/settings` | Placeholders ("not available yet") |

Only one scan can be queued or running at a time.

### 📊 Local dashboard (developer tool)

```powershell
pip install -r requirements-ui.txt
python -m dashboard.app              # http://127.0.0.1:8080  (set DASHBOARD_PORT to change)
```

It runs the same pipeline on the sample estate and does not need a database.

## 🧪 Tests

**Python (pytest).** Most tests run with nothing else installed. Tests marked `database` need PostgreSQL and
`TEST_DATABASE_URL`, and fail (not skip) without it. Redis is not used in tests (the queue is faked).

```powershell
python -m pytest -m "not database"    # no database needed
python -m pytest -v                   # everything
pip install -r requirements-dev.txt   # once: the linter
ruff check .
```

**Web (Vitest and TypeScript),** from `site/`:

```powershell
npm run test
npm run typecheck
npm run build
```

> Known issue noted by the maintainer: on Windows, Vitest can fail on every file if the terminal path starts with a
> lower-case drive letter (`c:`). Start the terminal in `C:\...` instead.

**Automatic checks.** [`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on every push and pull request:
the linter, all Python tests with Postgres and Redis, the site's typecheck, tests and build, and a
[Gitleaks](https://github.com/gitleaks/gitleaks) secret scan of the commit history. It deploys nothing.

---

## 🗺️ Repository map

<details>
<summary><b>Show the folders</b></summary>

```text
app/
  main.py             FastAPI app and the older /scans routes
  api_v1.py           /api/v1: estate validation, scans, progress events (SSE)
  public_api.py       /api/v1: rules list, sample report, access requests
  scan_results.py     /api/v1: report and Terraform files of a finished scan, zip download
  scan_runner.py      the worker's job: 5 stages with progress, safe error messages, sweepers
  jobs.py, worker.py  queue (Redis + RQ) and the worker process
  estate.py           strict estate file checks
  pipeline.py         estate file -> report + Terraform (used by the demo, dashboard and worker)
  findings/           rule registry and the 14 rules
  generation/         Terraform: hcl.py (safe text), templates.py, generator.py, diff.py
  reporting/          report builder, written explanations, prices, fix status, optional LLM explainer
  llm_core/           pluggable model backends and validated structured output with retries
  ordering.py         creation order, layers, loop detection
  database.py, cache.py, schemas.py, scan_store.py
  scanning/           EC2 collector and mapper (not connected yet); rules.py is an unused early sketch
dashboard/            local NiceGUI page (view.py holds the logic)
migrations/           Alembic migrations 0001 to 0005
sample/estate.json    the invented estate (15 resources, 3 layers)
scripts/              run_demo.py (the main one); older demos and export_showcase.py
site/                 React web app (public website and /app)
tests/                pytest suite
```

**Other root files.** `main.py` is an early "notes" toy API from the first lessons (the real app is
`app.main:app`). `db_check.py` and `scratch.py` are early learning scripts; `db_check.py` writes rows to whatever
database `DATABASE_URL` points to, so do not run it against data you care about. `site/public/data` and
`scripts/export_showcase.py` hold an old snapshot export that the site no longer reads.

**Database tables** (created by Alembic): `scans`, `resources`, `resource_dependencies`, `findings`,
`estate_uploads`, `access_requests`.

</details>

## 🛡️ Safety design

| Principle | How |
| --- | --- |
| **Untrusted text stays inert** | Terraform strings escape `${` and `%{`. Markdown puts customer text in code spans and strips link characters. The dashboard uses plain labels only |
| **Paths are allow-listed** | The API serves only a fixed set of generated file names from a scan's own folder, with no symlinks and a size limit. `write_files` refuses any path outside its folder |
| **Inputs are capped** | Estate files and uploads are limited to 1 MB. The access-request form has length limits, a honeypot field and a per-address rate limit counted in memory in one process |
| **Rules decide, the model only rewords** | The optional model must return a valid shape and cannot include a `$`. If it fails, the report falls back to fixed text. Resource names are not put in its prompt |
| **No credentials** | No AWS keys are used or stored anywhere in this code |

## 🚧 Not built yet

- [ ] **Reusable modules:** the dependency graph, finding repeated groups, choosing variables, and the trust checks
- [ ] The rest of the real AWS scanner, and any test on a real or sandbox account
- [ ] Terraform templates for RDS, EBS, VPC and more; detecting existing Terraform
- [ ] Sign-in and organisations; multiple accounts and regions; real billing or usage data
- [ ] Deployment (checks run automatically; nothing is deployed)
- [ ] Measured accuracy (false positives, and how often imported Terraform gives a clean `plan`)

## 📝 Notes

- The `anthropic` model backend is selectable with `LLM_BACKEND=anthropic`, but the `anthropic` package is not in
  `requirements.txt`. The default backend is a local Ollama model.
- `docs/` and `CLAUDE.md` are listed in `.gitignore`, so they are not part of the committed repository.
- Python 3.10 is what the Dockerfile uses.
