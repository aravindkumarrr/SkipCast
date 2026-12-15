import { createRemoteJWKSet, jwtVerify } from 'jose'

export interface AccessConfig {
  SKIPCAST_PASSWORD_SHA256?: string
  ACCESS_TEAM_DOMAIN?: string
  ACCESS_AUD?: string
  ACCESS_OWNER_EMAIL?: string
  LOCAL_DEVELOPMENT?: string
}

const keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>()
const passwordHashPattern = /^[a-f0-9]{64}$/
const cloudOwner = 'skipcast-owner'

export function passwordEnabled(request: Request, env: AccessConfig) {
  return new URL(request.url).protocol === 'https:' &&
    passwordHashPattern.test(env.SKIPCAST_PASSWORD_SHA256 ?? '')
}

async function validPassword(request: Request, hash: string): Promise<boolean> {
  const authorization = request.headers.get('Authorization') ?? ''
  const encoded = /^Basic ([A-Za-z0-9+/=]{1,150})$/i.exec(authorization)?.[1]
  if (!encoded) return false

  let password: string | undefined
  try {
    password = /^skipcast:([A-Za-z0-9_-]{24,96})$/.exec(atob(encoded))?.[1]
  } catch {
    return false
  }
  if (!password) return false

  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(password)))
  let mismatch = 0
  for (const [index, byte] of digest.entries())
    mismatch |= byte ^ Number.parseInt(hash.slice(index * 2, index * 2 + 2), 16)
  return mismatch === 0
}

export async function owner(request: Request, env: AccessConfig): Promise<string | null> {
  const { hostname } = new URL(request.url)
  if (env.LOCAL_DEVELOPMENT === '1' && ['127.0.0.1', 'localhost', '[::1]'].includes(hostname)) {
    return 'local@example.invalid'
  }
  const hash = env.SKIPCAST_PASSWORD_SHA256
  if (hash && passwordEnabled(request, env) && await validPassword(request, hash)) return cloudOwner

  const team = env.ACCESS_TEAM_DOMAIN?.trim().toLowerCase()
  const audience = env.ACCESS_AUD?.trim()
  const email = env.ACCESS_OWNER_EMAIL?.trim().toLowerCase()
  const token = request.headers.get('Cf-Access-Jwt-Assertion')
  if (!team || !/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(team) || !audience || !email || !token) return null

  const issuer = 'https://' + team
  try {
    let keys = keySets.get(issuer)
    if (!keys) {
      keys = createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer))
      keySets.set(issuer, keys)
    }
    const { payload } = await jwtVerify(token, keys, {
      issuer, audience, algorithms: ['RS256'], requiredClaims: ['exp', 'email'],
    })
    return typeof payload.email === 'string' && payload.email.toLowerCase() === email ? cloudOwner : null
  } catch {
    return null
  }
}

export function crossOrigin(request: Request) {
  const origin = request.headers.get('Origin')
  const site = request.headers.get('Sec-Fetch-Site')
  return (origin !== null && origin !== new URL(request.url).origin) || site === 'cross-site'
}
