import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs/promises'

const tmpDir = path.join(os.tmpdir(), `antigravity-control-test-${Date.now()}`)
const stateFile = path.join(tmpDir, 'state.json')

let createApp
let createStateStore

beforeEach(async () => {
    ;({ createApp } = await import('../control-server/app.mjs'))
    ;({ createStateStore } = await import('../control-server/state_store.mjs'))
    await fs.mkdir(tmpDir, { recursive: true })
})

afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true })
})

function startTestServer() {
    const stateStore = createStateStore(stateFile)
    const app = createApp({
        stateStore,
        defaultRepoRoot: process.cwd(),
        clock: () => '2026-03-29T00:00:00.000Z',
    })

    return new Promise((resolve) => {
        app.listen(0, '127.0.0.1', () => {
            const address = app.address()
            resolve({
                app,
                baseUrl: `http://127.0.0.1:${address.port}`,
            })
        })
    })
}

describe('antigravity control server', () => {
    it('creates and updates manual jobs', async () => {
        const { app, baseUrl } = await startTestServer()

        const createResponse = await fetch(`${baseUrl}/api/jobs`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
                worker: 'opus',
                prompt: 'Investigate the current regression and report a fix plan.',
                note: 'from test',
                openWindow: false,
            })
        })
        const createPayload = await createResponse.json()

        expect(createResponse.status).toBe(201)
        expect(createPayload.job.worker).toBe('opus')
        expect(createPayload.job.status).toBe('queued')

        const updateResponse = await fetch(`${baseUrl}/api/jobs/${createPayload.job.id}/status`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
                status: 'running',
                note: 'picked up by operator'
            })
        })
        const updatePayload = await updateResponse.json()

        expect(updateResponse.status).toBe(200)
        expect(updatePayload.job.status).toBe('running')
        expect(updatePayload.job.note).toBe('picked up by operator')

        const listResponse = await fetch(`${baseUrl}/api/jobs`)
        const listPayload = await listResponse.json()

        expect(listResponse.status).toBe(200)
        expect(listPayload.jobs).toHaveLength(1)
        expect(listPayload.jobs[0].id).toBe(createPayload.job.id)

        await new Promise((resolve, reject) => app.close((error) => error ? reject(error) : resolve()))
    })
})
