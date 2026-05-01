import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';

import { JOB_STATUSES, PUBLIC_DIR, REPO_ROOT } from './config.mjs';
import { ScriptRunnerError, bootstrapWorktrees, listWorkers, normalizeWorker, openWorkers, resolveRepoRoot } from './scripts.mjs';

const STATIC_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET,POST,OPTIONS',
    'access-control-allow-headers': 'Content-Type',
    'content-type': 'application/json; charset=utf-8',
  });
  response.end(`${JSON.stringify(payload, null, 2)}\n`);
}

function sendText(response, statusCode, message) {
  response.writeHead(statusCode, {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET,POST,OPTIONS',
    'access-control-allow-headers': 'Content-Type',
    'content-type': 'text/plain; charset=utf-8',
  });
  response.end(message);
}

async function parseJsonBody(request) {
  const chunks = [];

  for await (const chunk of request) {
    chunks.push(chunk);
  }

  if (chunks.length === 0) {
    return {};
  }

  const raw = Buffer.concat(chunks).toString('utf8');
  return JSON.parse(raw);
}

async function serveStatic(response, requestPath) {
  const normalizedPath = requestPath === '/' ? '/index.html' : requestPath;
  const filePath = path.join(PUBLIC_DIR, normalizedPath);
  const relativePath = path.relative(PUBLIC_DIR, filePath);

  if (relativePath.startsWith('..')) {
    return false;
  }

  try {
    const content = await fs.readFile(filePath);
    const extension = path.extname(filePath);

    response.writeHead(200, {
      'content-type': STATIC_TYPES[extension] || 'application/octet-stream',
    });
    response.end(content);
    return true;
  } catch {
    return false;
  }
}

function badRequest(message) {
  return { statusCode: 400, payload: { error: message } };
}

export function createApp({ stateStore, defaultRepoRoot = REPO_ROOT, clock = () => new Date().toISOString() }) {
  return http.createServer(async (request, response) => {
    const baseUrl = `http://${request.headers.host || '127.0.0.1'}`;
    const url = new URL(request.url || '/', baseUrl);

    if (request.method === 'OPTIONS') {
      response.writeHead(204, {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'GET,POST,OPTIONS',
        'access-control-allow-headers': 'Content-Type',
      });
      response.end();
      return;
    }

    try {
      if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html' || url.pathname === '/app.js')) {
        const served = await serveStatic(response, url.pathname);
        if (served) {
          return;
        }
      }

      if (request.method === 'GET' && url.pathname === '/health') {
        const resolvedRepoRoot = await resolveRepoRoot(defaultRepoRoot);
        sendJson(response, 200, {
          ok: true,
          service: 'antigravity-control-server',
          repoRoot: resolvedRepoRoot,
          stateFile: stateStore.filePath,
          now: clock(),
        });
        return;
      }

      if (request.method === 'GET' && url.pathname === '/api/workers') {
        const repoRoot = await resolveRepoRoot(url.searchParams.get('repoPath') || defaultRepoRoot);
        const workers = await listWorkers(repoRoot);
        sendJson(response, 200, {
          repoRoot,
          workers,
        });
        return;
      }

      if (request.method === 'POST' && url.pathname === '/api/bootstrap') {
        const body = await parseJsonBody(request);
        const repoRoot = await resolveRepoRoot(body.repoPath || defaultRepoRoot);
        const result = await bootstrapWorktrees(repoRoot);
        sendJson(response, 200, result);
        return;
      }

      if (request.method === 'POST' && url.pathname === '/api/workers/open-all') {
        const body = await parseJsonBody(request);
        const repoRoot = await resolveRepoRoot(body.repoPath || defaultRepoRoot);
        const result = await openWorkers({
          repoRoot,
          dryRun: Boolean(body.dryRun),
        });
        sendJson(response, 200, result);
        return;
      }

      const workerOpenMatch = url.pathname.match(/^\/api\/workers\/([^/]+)\/open$/);
      if (request.method === 'POST' && workerOpenMatch) {
        const body = await parseJsonBody(request);
        const worker = normalizeWorker(workerOpenMatch[1]);
        const repoRoot = await resolveRepoRoot(body.repoPath || defaultRepoRoot);
        const result = await openWorkers({
          repoRoot,
          workerSlug: worker.slug,
          dryRun: Boolean(body.dryRun),
        });
        sendJson(response, 200, result);
        return;
      }

      if (request.method === 'GET' && url.pathname === '/api/jobs') {
        const jobs = await stateStore.listJobs();
        sendJson(response, 200, { jobs });
        return;
      }

      if (request.method === 'POST' && url.pathname === '/api/jobs') {
        const body = await parseJsonBody(request);
        const worker = normalizeWorker(body.worker);
        const prompt = String(body.prompt || '').trim();

        if (!prompt) {
          const result = badRequest('prompt is required');
          sendJson(response, result.statusCode, result.payload);
          return;
        }

        const repoRoot = await resolveRepoRoot(body.repoPath || defaultRepoRoot);
        let launchResult = null;

        if (body.openWindow) {
          launchResult = await openWorkers({
            repoRoot,
            workerSlug: worker.slug,
            dryRun: Boolean(body.dryRun),
          });
        }

        const createdAt = clock();
        const status = body.openWindow ? 'awaiting_manual_execution' : 'queued';
        const job = await stateStore.createJob({
          worker: worker.slug,
          profile: worker.profile,
          repoRoot,
          prompt,
          note: String(body.note || '').trim() || null,
          status,
          createdAt,
          updatedAt: createdAt,
          launchResult,
        });

        sendJson(response, 201, { job });
        return;
      }

      const jobMatch = url.pathname.match(/^\/api\/jobs\/(job_\d{6})$/);
      if (request.method === 'GET' && jobMatch) {
        const job = await stateStore.getJob(jobMatch[1]);
        if (!job) {
          sendJson(response, 404, { error: 'job not found' });
          return;
        }

        sendJson(response, 200, { job });
        return;
      }

      const jobStatusMatch = url.pathname.match(/^\/api\/jobs\/(job_\d{6})\/status$/);
      if (request.method === 'POST' && jobStatusMatch) {
        const body = await parseJsonBody(request);
        const status = String(body.status || '').trim();
        const note = String(body.note || '').trim() || null;

        if (!JOB_STATUSES.includes(status)) {
          const result = badRequest(`status must be one of: ${JOB_STATUSES.join(', ')}`);
          sendJson(response, result.statusCode, result.payload);
          return;
        }

        const job = await stateStore.updateJob(jobStatusMatch[1], () => ({
          status,
          note,
          updatedAt: clock(),
        }));

        sendJson(response, 200, { job });
        return;
      }

      const jobOpenMatch = url.pathname.match(/^\/api\/jobs\/(job_\d{6})\/open$/);
      if (request.method === 'POST' && jobOpenMatch) {
        const job = await stateStore.getJob(jobOpenMatch[1]);
        if (!job) {
          sendJson(response, 404, { error: 'job not found' });
          return;
        }

        const result = await openWorkers({
          repoRoot: job.repoRoot,
          workerSlug: job.worker,
          dryRun: false,
        });

        const updatedJob = await stateStore.updateJob(job.id, (currentJob) => ({
          ...currentJob,
          status: 'awaiting_manual_execution',
          updatedAt: clock(),
          launchResult: result,
        }));

        sendJson(response, 200, { job: updatedJob });
        return;
      }

      sendJson(response, 404, { error: 'not found' });
    } catch (error) {
      if (error instanceof SyntaxError) {
        sendJson(response, 400, { error: 'invalid JSON body' });
        return;
      }

      if (error instanceof ScriptRunnerError) {
        sendJson(response, 500, {
          error: error.message,
          details: error.details,
        });
        return;
      }

      if (error instanceof Error && error.message.startsWith('Job not found:')) {
        sendJson(response, 404, { error: 'job not found' });
        return;
      }

      sendText(response, 500, `Unhandled error: ${error?.stack || error}`);
    }
  });
}
