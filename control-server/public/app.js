const state = {
  workers: [],
  jobs: [],
};

function $(selector) {
  return document.querySelector(selector);
}

function logResponse(payload) {
  $('#log').textContent = typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2);
}

async function request(url, options = {}) {
  const response = await fetch(url, {
    headers: {
      'content-type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });

  const contentType = response.headers.get('content-type') || '';
  const payload = contentType.includes('application/json')
    ? await response.json()
    : await response.text();

  logResponse(payload);

  if (!response.ok) {
    throw new Error(typeof payload === 'string' ? payload : payload.error || 'Request failed');
  }

  return payload;
}

function renderWorkers() {
  const container = $('#workers');
  container.innerHTML = '';

  for (const worker of state.workers) {
    const card = document.createElement('article');
    card.className = 'panel';
    card.innerHTML = `
      <h2>${worker.profile}</h2>
      <p><span class="worker-status ${worker.status}">${worker.status}</span></p>
      <p>${worker.worktreePath}</p>
      <p>${worker.branch}</p>
      <div class="actions">
        <button data-open-worker="${worker.slug}">Open ${worker.profile}</button>
        <button data-create-job="${worker.slug}" class="secondary">Prefill job</button>
      </div>
    `;
    container.appendChild(card);
  }
}

function renderJobs() {
  const container = $('#jobs');
  container.innerHTML = '';

  for (const job of state.jobs) {
    const card = document.createElement('article');
    card.className = 'panel';
    card.innerHTML = `
      <h2>${job.id}</h2>
      <p class="job-meta">${job.profile} | ${job.status}</p>
      <p>${job.note || 'No note'}</p>
      <pre>${job.prompt}</pre>
      <div class="actions">
        <button data-open-job="${job.id}">Open Worker</button>
        <button data-status="${job.id}:running" class="secondary">Mark Running</button>
        <button data-status="${job.id}:completed" class="secondary">Mark Completed</button>
        <button data-status="${job.id}:failed" class="secondary">Mark Failed</button>
      </div>
    `;
    container.appendChild(card);
  }
}

async function refresh() {
  const [workersPayload, jobsPayload] = await Promise.all([
    request('/api/workers'),
    request('/api/jobs'),
  ]);

  state.workers = workersPayload.workers;
  state.jobs = jobsPayload.jobs;
  renderWorkers();
  renderJobs();
}

$('#refresh').addEventListener('click', () => {
  refresh().catch((error) => logResponse(error.message));
});

$('#bootstrap').addEventListener('click', async () => {
  try {
    await request('/api/bootstrap', { method: 'POST', body: '{}' });
    await refresh();
  } catch (error) {
    logResponse(error.message);
  }
});

$('#open-all').addEventListener('click', async () => {
  try {
    await request('/api/workers/open-all', { method: 'POST', body: '{}' });
  } catch (error) {
    logResponse(error.message);
  }
});

$('#job-form').addEventListener('submit', async (event) => {
  event.preventDefault();

  try {
    await request('/api/jobs', {
      method: 'POST',
      body: JSON.stringify({
        worker: $('#worker').value,
        prompt: $('#prompt').value,
        note: $('#note').value,
        openWindow: $('#open-window').checked,
      }),
    });

    $('#prompt').value = '';
    $('#note').value = '';
    $('#open-window').checked = false;
    await refresh();
  } catch (error) {
    logResponse(error.message);
  }
});

document.addEventListener('click', async (event) => {
  const target = event.target;
  if (!(target instanceof HTMLElement)) {
    return;
  }

  const workerSlug = target.dataset.openWorker;
  const jobIdToOpen = target.dataset.openJob;
  const statusAction = target.dataset.status;
  const prefillWorker = target.dataset.createJob;

  try {
    if (workerSlug) {
      await request(`/api/workers/${workerSlug}/open`, { method: 'POST', body: '{}' });
      return;
    }

    if (jobIdToOpen) {
      await request(`/api/jobs/${jobIdToOpen}/open`, { method: 'POST', body: '{}' });
      await refresh();
      return;
    }

    if (statusAction) {
      const [jobId, status] = statusAction.split(':');
      await request(`/api/jobs/${jobId}/status`, {
        method: 'POST',
        body: JSON.stringify({ status }),
      });
      await refresh();
      return;
    }

    if (prefillWorker) {
      $('#worker').value = prefillWorker;
      $('#prompt').focus();
    }
  } catch (error) {
    logResponse(error.message);
  }
});

refresh().catch((error) => logResponse(error.message));
