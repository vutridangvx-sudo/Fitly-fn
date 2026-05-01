import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';

import { SCRIPTS, WORKERS, WORKER_MAP } from './config.mjs';

const execFileAsync = promisify(execFile);

export class ScriptRunnerError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'ScriptRunnerError';
    this.details = details;
  }
}

function trimOutput(value) {
  return typeof value === 'string' ? value.trim() : '';
}

async function runCommand(command, args, options = {}) {
  try {
    const { stdout, stderr } = await execFileAsync(command, args, {
      maxBuffer: 4 * 1024 * 1024,
      ...options,
    });

    return {
      stdout: trimOutput(stdout),
      stderr: trimOutput(stderr),
    };
  } catch (error) {
    throw new ScriptRunnerError(
      error?.message || `Command failed: ${command}`,
      {
        command,
        args,
        stdout: trimOutput(error?.stdout),
        stderr: trimOutput(error?.stderr),
        exitCode: typeof error?.code === 'number' ? error.code : null,
      },
    );
  }
}

export function normalizeWorker(workerValue) {
  const worker = WORKER_MAP.get(String(workerValue || '').trim().toLowerCase());
  if (!worker) {
    throw new ScriptRunnerError(`Unknown worker '${workerValue}'. Expected one of: opus, sonnet, gemini`);
  }

  return worker;
}

export async function resolveRepoRoot(inputPath) {
  const targetPath = inputPath || process.cwd();
  const { stdout } = await runCommand('git', ['-C', targetPath, 'rev-parse', '--show-toplevel']);
  return stdout;
}

function parseWorktreeList(stdout) {
  const entries = [];
  let current = null;

  for (const line of stdout.split('\n')) {
    if (!line) {
      if (current) {
        entries.push(current);
        current = null;
      }
      continue;
    }

    if (line.startsWith('worktree ')) {
      current = { path: line.slice('worktree '.length) };
      continue;
    }

    if (!current) {
      continue;
    }

    if (line.startsWith('branch ')) {
      current.branchRef = line.slice('branch '.length);
    }

    if (line.startsWith('HEAD ')) {
      current.head = line.slice('HEAD '.length);
    }
  }

  if (current) {
    entries.push(current);
  }

  return entries;
}

export async function listWorkers(repoRoot) {
  const resolvedRepoRoot = await resolveRepoRoot(repoRoot);
  const worktreeParent = path.dirname(resolvedRepoRoot);
  const { stdout } = await runCommand('git', ['-C', resolvedRepoRoot, 'worktree', 'list', '--porcelain']);
  const worktreeEntries = parseWorktreeList(stdout);

  return WORKERS.map((worker) => {
    const worktreePath = path.join(worktreeParent, worker.worktreeName);
    const expectedBranchRef = `refs/heads/${worker.branch}`;
    const entry = worktreeEntries.find((item) => item.path === worktreePath);

    return {
      ...worker,
      repoRoot: resolvedRepoRoot,
      worktreePath,
      registered: Boolean(entry),
      status: entry
        ? entry.branchRef === expectedBranchRef
          ? 'ready'
          : 'branch_mismatch'
        : 'missing',
      actualBranchRef: entry?.branchRef ?? null,
      head: entry?.head ?? null,
    };
  });
}

export async function bootstrapWorktrees(repoRoot) {
  const resolvedRepoRoot = await resolveRepoRoot(repoRoot);
  const result = await runCommand('bash', [SCRIPTS.bootstrap, resolvedRepoRoot], {
    cwd: resolvedRepoRoot,
  });

  return {
    repoRoot: resolvedRepoRoot,
    ...result,
  };
}

export async function openWorkers({ repoRoot, workerSlug = null, dryRun = false }) {
  const resolvedRepoRoot = await resolveRepoRoot(repoRoot);
  const env = {
    ...process.env,
  };

  if (workerSlug) {
    env.WORKER_SLUG = normalizeWorker(workerSlug).slug;
  }

  if (dryRun) {
    env.DRY_RUN = '1';
  }

  const result = await runCommand('bash', [SCRIPTS.open, resolvedRepoRoot], {
    cwd: resolvedRepoRoot,
    env,
  });

  return {
    repoRoot: resolvedRepoRoot,
    worker: workerSlug ? normalizeWorker(workerSlug).slug : null,
    dryRun,
    ...result,
  };
}
