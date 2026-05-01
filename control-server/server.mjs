import { createApp } from './app.mjs';
import { DEFAULT_HOST, DEFAULT_PORT, REPO_ROOT, STATE_FILE } from './config.mjs';
import { createStateStore } from './state_store.mjs';

const stateStore = createStateStore(STATE_FILE);
const server = createApp({
  stateStore,
  defaultRepoRoot: REPO_ROOT,
});

server.listen(DEFAULT_PORT, DEFAULT_HOST, () => {
  console.log(`Antigravity control server listening on http://${DEFAULT_HOST}:${DEFAULT_PORT}`);
  console.log(`Repo root: ${REPO_ROOT}`);
  console.log(`State file: ${STATE_FILE}`);
});
