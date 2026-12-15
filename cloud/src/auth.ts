import { createRemoteJWKSet, jwtVerify } from 'jose'

export interface AccessConfig {
  ACCESS_TEAM_DOMAIN?: string
  ACCESS_AUD?: string
  ACCESS_OWNER_EMAIL?: string
  LOCAL_DEVELOPMENT?: string
}

const keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>()

export async function owner(request: Request, env: AccessConfig): Promise<string | null> {
  const { hostname } = new URL(request.url)
  if (env.LOCAL_DEVELOPMENT === '1' && ['127.0.0.1', 'localhost', '[::1]'].includes(hostname)) {
    return 'local@example.invalid'
  }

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
    return typeof payload.email === 'string' && payload.email.toLowerCase() === email ? email : null
  } catch {
    return null
  }
}

export function crossOrigin(request: Request) {
  const origin = request.headers.get('Origin')
  const site = request.headers.get('Sec-Fetch-Site')
  return (origin !== null && origin !== new URL(request.url).origin) || site === 'cross-site'
}
