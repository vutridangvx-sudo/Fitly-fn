import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CONTROL_SERVER_DIR = path.dirname(fileURLToPath(import.meta.url));

export const REPO_ROOT = path.resolve(CONTROL_SERVER_DIR, '..');
export const DEFAULT_PORT = Number.parseInt(process.env.ANTIGRAVITY_CONTROL_PORT ?? '8787', 10);
export const DEFAULT_HOST = process.env.ANTIGRAVITY_CONTROL_HOST ?? '0.0.0.0';
export const DATA_DIR = process.env.ANTIGRAVITY_CONTROL_DATA_DIR
  ? path.resolve(process.env.ANTIGRAVITY_CONTROL_DATA_DIR)
  : path.join(os.tmpdir(), 'antigravity-control-server');
export const STATE_FILE = path.join(DATA_DIR, 'state.json');
export const PUBLIC_DIR = path.join(REPO_ROOT, 'control-server', 'public');

export const SCRIPTS = {
  bootstrap: path.join(REPO_ROOT, 'scripts', 'antigravity', 'bootstrap-worktrees.sh'),
  open: path.join(REPO_ROOT, 'scripts', 'antigravity', 'open-multi-model.sh'),
};

export const WORKERS = [
  {
    slug: 'opus',
    profile: 'Opus',
    branch: 'antigravity/opus',
    worktreeName: 'virtual-tryon-opus',
  },
  {
    slug: 'sonnet',
    profile: 'Sonnet',
    branch: 'antigravity/sonnet',
    worktreeName: 'virtual-tryon-sonnet',
  },
  {
    slug: 'gemini',
    profile: 'Gemini',
    branch: 'antigravity/gemini',
    worktreeName: 'virtual-tryon-gemini',
  },
];

export const WORKER_MAP = new Map(
  WORKERS.flatMap((worker) => [
    [worker.slug, worker],
    [worker.profile.toLowerCase(), worker],
  ]),
);

export const JOB_STATUSES = [
  'queued',
  'awaiting_manual_execution',
  'running',
  'completed',
  'failed',
  'canceled',
];
