# Antigravity Control Server

This is a lightweight local control plane for the Antigravity multi-model setup in this repo.

## What v1 does

- Bootstraps the three worktrees through the existing shell script.
- Opens all workers or one worker at a time.
- Creates manual jobs for `Opus`, `Sonnet`, or `Gemini`.
- Persists job state in a JSON file so the dashboard can survive restarts.
- Serves a simple mobile-friendly dashboard over HTTP.

## What v1 does not do

- It does not inject prompts into Antigravity automatically.
- It does not scrape Antigravity chat output.
- It does not capture a real window screenshot yet.
- It does not expose your Anthropic or Claude API key.

This is a remote control surface, not a full Antigravity automation engine.

## Run

```bash
npm run control-server
```

Default URL:

```text
http://127.0.0.1:8787
```

If you want to open it from your phone, use your Mac's LAN IP:

```text
http://YOUR-MAC-IP:8787
```

## Configuration

- `ANTIGRAVITY_CONTROL_PORT`
  - Default: `8787`
- `ANTIGRAVITY_CONTROL_HOST`
  - Default: `0.0.0.0`
- `ANTIGRAVITY_CONTROL_DATA_DIR`
  - Default: OS temp directory under `antigravity-control-server`
- `ANTIGRAVITY_APP`
  - Optional override for the Antigravity `.app` path

## Endpoints

- `GET /health`
- `GET /api/workers`
- `POST /api/bootstrap`
- `POST /api/workers/open-all`
- `POST /api/workers/:worker/open`
- `GET /api/jobs`
- `POST /api/jobs`
- `GET /api/jobs/:jobId`
- `POST /api/jobs/:jobId/status`
- `POST /api/jobs/:jobId/open`

## Job flow

1. Create a job from mobile.
2. Optionally open the mapped worker window.
3. Copy the saved prompt from the dashboard.
4. Paste it into the selected Antigravity worker manually.
5. Update the job status from the dashboard as it moves through `running`, `completed`, or `failed`.

## Security notes

- Keep this server on a trusted local network only.
- Prefer a VPN or Tailscale if you need access outside your home or office.
- Do not put API keys into the mobile page.
- Do not expose this server directly to the public internet.

## Single-worker launcher mode

The existing launcher now supports:

```bash
WORKER_SLUG=opus bash scripts/antigravity/open-multi-model.sh
WORKER_SLUG=sonnet bash scripts/antigravity/open-multi-model.sh
WORKER_SLUG=gemini bash scripts/antigravity/open-multi-model.sh
```

That is how the control server opens one worker at a time.
