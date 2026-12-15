import { readFile, writeFile } from 'node:fs/promises'

const databaseId = process.argv[2] ?? process.env.SKIPCAST_D1_ID
if (!databaseId || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(databaseId) ||
    databaseId === '00000000-0000-0000-0000-000000000000') {
  throw Error('Set SKIPCAST_D1_ID or pass the ID of your Cloudflare D1 database.')
}

const config = JSON.parse(await readFile(new URL('../wrangler.jsonc', import.meta.url), 'utf8'))
config.d1_databases[0].database_id = databaseId
await writeFile(new URL('../wrangler.local.jsonc', import.meta.url), JSON.stringify(config, null, 2) + '\n')
