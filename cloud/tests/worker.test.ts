import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { URL as NodeURL } from 'node:url'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { cloudTranscript } from '../../frontend/src/lib/cloudTranscript.ts'
import worker from '../src/worker.ts'

const videoId = 'M7lc1UVf-VE'
const video = {
  id: videoId, title: 'Sample', channel: 'Sample channel',
  description: '', thumbnail: 'https://i.ytimg.com/vi/' + videoId + '/hqdefault.jpg', duration: 120,
}

function makeDb() {
  const db = new DatabaseSync(':memory:')
  db.exec(readFileSync(new NodeURL('../migrations/0001_state.sql', import.meta.url), 'utf8'))
  return {
    prepare(sql: string) {
      const statement = db.prepare(sql)
      return {
        bind(...args: string[]) {
          return {
            async first(column: string) { return statement.get(...args)?.[column] ?? null },
            async all() { return { results: statement.all(...args) } },
            async run() { return statement.run(...args) },
          }
        },
      }
    },
  } as unknown as D1Database
}

function environment() {
  return {
    DB: makeDb(),
    ASSETS: { fetch: async () => new Response('<title>SkipCast</title>') } as unknown as Fetcher,
  }
}

function call(env: Parameters<typeof worker.fetch>[1], path: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}) {
  return worker.fetch(new Request('http://localhost:8787' + path, {
    method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  }), env)
}

test('production access requires a signed Access assertion with matching issuer, audience, and owner', async (context) => {
  const { publicKey, privateKey } = await generateKeyPair('RS256')
  const key = await exportJWK(publicKey)
  const team = 'skipcast-worker-test.cloudflareaccess.com'
  const audience = 'skipcast-test-audience'
  const issuer = 'https://' + team
  const email = 'owner@example.org'
  context.mock.method(globalThis, 'fetch', async (url: URL) => {
    assert.equal(url.toString(), issuer + '/cdn-cgi/access/certs')
    return Response.json({ keys: [{ ...key, kid: 'test-key', use: 'sig' }] })
  })
  const env = { ...environment(), ACCESS_TEAM_DOMAIN: team, ACCESS_AUD: audience, ACCESS_OWNER_EMAIL: email }
  const token = (address: string, aud = audience) =>
    new SignJWT({ email: address }).setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
      .setIssuer(issuer).setAudience(aud).setExpirationTime('5m').sign(privateKey)
  async function check(path: string, value?: string) {
    return worker.fetch(new Request('https://skipcast.example.workers.dev' + path, {
      headers: { ...(value ? { 'Cf-Access-Jwt-Assertion': value } : {}), 'Cf-Access-Authenticated-User-Email': email },
    }), env)
  }
  assert.equal((await check('/')).status, 403)
  assert.equal((await check('/api/settings', 'forged')).status, 403)
  assert.equal((await check('/api/settings', await token('other@example.org'))).status, 403)
  assert.equal((await check('/api/settings', await token(email, 'wrong'))).status, 403)
  assert.equal((await check('/', await token(email))).status, 200)
  assert.equal((await check('/api/settings', await token(email))).status, 200)
})

test('only an opt-in loopback session can bypass Access during local development', async () => {
  const env = { ...environment(), LOCAL_DEVELOPMENT: '1' }
  assert.equal((await call(env, '/api/health')).status, 200)
  assert.equal((await worker.fetch(new Request('https://skipcast.example.workers.dev/api/health'), env)).status, 403)
  const rejected = await call(env, '/api/queue', 'PUT', [], { Origin: 'https://example.org' })
  assert.equal(rejected.status, 403)
  assert.equal((await call(env, '/api/queue', 'PUT', [])).status, 200)
})

test('HTTPS password login challenges Safari and protects pages, assets, and APIs', async () => {
  const password = 'sample_password_with_at_least_24_characters'
  const env = {
    ...environment(),
    SKIPCAST_PASSWORD_SHA256: createHash('sha256').update(password).digest('hex'),
  }
  async function visit(path: string, value?: string, protocol = 'https') {
    return worker.fetch(new Request(protocol + '://skipcast.example.workers.dev' + path, {
      headers: value ? { Authorization: 'Basic ' + btoa(value) } : {},
    }), env)
  }

  for (const path of ['/', '/assets/app.js', '/api/history']) {
    const blocked = await visit(path)
    assert.equal(blocked.status, 401)
    assert.match(blocked.headers.get('www-authenticate') ?? '', /^Basic realm="SkipCast"/)
    assert.equal(blocked.headers.get('cache-control'), 'private, no-store')
    assert.equal((await visit(path, 'skipcast:' + password)).status, 200)
  }
  assert.equal((await visit('/api/history', 'someone-else:' + password)).status, 401)
  assert.equal((await visit('/api/history', 'skipcast:invalid_password_over_24_chars')).status, 401)
  assert.equal((await visit('/', 'skipcast:' + password, 'http')).status, 403)
})

test('queue, settings, and history round-trip through D1-shaped persistence', async () => {
  const env = { ...environment(), LOCAL_DEVELOPMENT: '1' }
  const settings = await (await call(env, '/api/settings')).json() as { mode: string }
  assert.equal(settings.mode, 'auto')
  const saved = await call(env, '/api/settings', 'PUT', { ...settings, mode: 'prompt' })
  assert.equal(saved.status, 200)
  assert.equal((await (await call(env, '/api/settings')).json() as { mode: string }).mode, 'prompt')
  const items = [{ id: 'queue-entry', video }]
  assert.equal((await call(env, '/api/queue', 'PUT', items)).status, 200)
  assert.deepEqual(await (await call(env, '/api/queue')).json(), items)
  assert.equal((await call(env, '/api/history', 'PUT', { video, position: 42 })).status, 200)
  const history = await (await call(env, '/api/history')).json() as Array<{ position: number }>
  assert.equal(history[0].position, 42)
  assert.deepEqual(await (await call(env, '/api/history/delete', 'POST', [videoId])).json(), [])
})

test('SponsorBlock results and a manual scan feed the existing analysis contract', async (context) => {
  const env = { ...environment(), LOCAL_DEVELOPMENT: '1' }
  let lookups = 0
  context.mock.method(globalThis, 'fetch', async (url: URL) => {
    if (url.hostname === 'www.youtube.com') return Response.json({ title: 'Sample', author_name: 'Sample channel' })
    assert.equal(url.hostname, 'sponsor.ajay.app')
    assert.equal(url.searchParams.get('videoID'), videoId)
    lookups++
    return Response.json([{ segment: [12, 20], category: 'sponsor', UUID: 'test-sponsor' }])
  })
  assert.equal((await call(env, '/api/video?url=' + videoId)).status, 200)
  const path = '/api/video/' + videoId
  const results = await (await call(env, path + '/analysis', 'POST')).json() as { segments: Array<{ start: number; id: string }> }
  assert.deepEqual(results.segments.map((item) => [item.id, item.start]), [['test-sponsor', 11.5]])
  await call(env, path + '/analysis', 'POST')
  assert.equal(lookups, 1)

  const captions = cloudTranscript('[00:12] This episode is sponsored by Acme.\n[00:20] Back to the show.\n[00:30] Please subscribe.')
  const withTranscript = await (await call(env, path + '/transcript', 'PUT', captions)).json() as {
    transcript: unknown[]; segments: Array<{ category: string; confidence: number; id: string }>
  }
  assert.equal(withTranscript.transcript.length, 3)
  assert.ok(withTranscript.segments.some((segment) => segment.category === 'self_promo_cta'))
  assert.equal(withTranscript.segments.find((segment) => segment.id === 'test-sponsor')?.confidence, 1)
  const edited = await (await call(env, path + '/overrides', 'PUT', [{ target: 'test-sponsor', segment: null }])).json() as typeof withTranscript
  assert.ok(edited.segments.every((segment) => segment.id !== 'test-sponsor'))
})

test('falls back to manual captions when the lookup fails', async (context) => {
  const env = { ...environment(), LOCAL_DEVELOPMENT: '1' }
  context.mock.method(globalThis, 'fetch', async () => new Response('unavailable', { status: 503 }))
  const response = await call(env, '/api/video/' + videoId + '/analysis', 'POST')
  assert.equal(response.status, 200)
  const result = await response.json() as { transcript_error: string; message: string }
  assert.match(result.message, /temporarily unavailable/)
  assert.match(result.transcript_error, /Paste timestamped captions/)
})
