import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getJson } from './client.js'

test('empty proxy errors explain how to start the project API', async () => {
  globalThis.fetch = async () => new Response('', { status: 500 })
  await assert.rejects(() => getJson('/api/analysis?window=2018-2020'), /project backend on port 8001/)
})

test('a server without the analysis route explains the backend mismatch', async () => {
  globalThis.fetch = async () => Response.json({ detail: 'Not Found' }, { status: 404 })
  await assert.rejects(() => getJson('/api/analysis?window=2018-2020'), /updated backend on port 8001/)
})

test('network errors identify the missing crash API', async () => {
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch') }
  await assert.rejects(() => getJson('/api/health'), /Cannot reach the crash API/)
})

test('backend validation details are preserved', async () => {
  globalThis.fetch = async () => Response.json({ detail: 'Missing crash fields for 2021' }, { status: 422 })
  await assert.rejects(() => getJson('/api/crashes/records?window=2018-2020'), /Missing crash fields for 2021/)
})

test('cancelled requests retain their cancellation identity', async () => {
  globalThis.fetch = async () => { throw new DOMException('Aborted', 'AbortError') }
  await assert.rejects(() => getJson('/api/analysis'), { name: 'AbortError' })
})
