import fs from 'node:fs/promises';
import path from 'node:path';

const DEFAULT_STATE = {
  nextJobSequence: 1,
  jobs: [],
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export function createStateStore(filePath) {
  let initPromise;
  let writeChain = Promise.resolve();

  async function ensureInitialized() {
    if (!initPromise) {
      initPromise = (async () => {
        await fs.mkdir(path.dirname(filePath), { recursive: true });
        try {
          await fs.access(filePath);
        } catch {
          await fs.writeFile(filePath, `${JSON.stringify(DEFAULT_STATE, null, 2)}\n`, 'utf8');
        }
      })();
    }

    return initPromise;
  }

  async function readState() {
    await ensureInitialized();
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  }

  async function writeState(nextState) {
    await fs.writeFile(filePath, `${JSON.stringify(nextState, null, 2)}\n`, 'utf8');
    return clone(nextState);
  }

  async function updateState(updater) {
    writeChain = writeChain.then(async () => {
      const current = await readState();
      const next = await updater(clone(current));
      return writeState(next);
    });

    return writeChain;
  }

  return {
    filePath,
    async listJobs() {
      const state = await readState();
      return clone(state.jobs).sort((a, b) => b.sequence - a.sequence);
    },
    async getJob(jobId) {
      const state = await readState();
      const job = state.jobs.find((item) => item.id === jobId);
      return job ? clone(job) : null;
    },
    async createJob(jobInput) {
      const nextState = await updateState((state) => {
        const sequence = state.nextJobSequence;
        const job = {
          id: `job_${String(sequence).padStart(6, '0')}`,
          sequence,
          ...jobInput,
        };

        state.nextJobSequence += 1;
        state.jobs.push(job);
        return state;
      });

      return nextState.jobs.find((item) => item.sequence === nextState.nextJobSequence - 1);
    },
    async updateJob(jobId, updater) {
      const nextState = await updateState((state) => {
        const index = state.jobs.findIndex((item) => item.id === jobId);
        if (index === -1) {
          throw new Error(`Job not found: ${jobId}`);
        }

        state.jobs[index] = {
          ...state.jobs[index],
          ...updater(clone(state.jobs[index])),
        };

        return state;
      });

      return nextState.jobs.find((item) => item.id === jobId) ?? null;
    },
  };
}
