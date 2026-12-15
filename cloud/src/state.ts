export class Store {
  private db: D1Database
  private owner: string
  constructor(db: D1Database, owner: string) {
    this.db = db
    this.owner = owner
  }

  async get<T>(kind: string, key: string): Promise<T | undefined> {
    const payload = await this.db.prepare(
      'SELECT payload FROM state WHERE owner = ? AND kind = ? AND key = ?',
    ).bind(this.owner, kind, key).first<string>('payload')
    return payload === null ? undefined : JSON.parse(payload) as T
  }

  async all<T>(kind: string): Promise<T[]> {
    const { results } = await this.db.prepare(
      'SELECT payload FROM state WHERE owner = ? AND kind = ? ORDER BY updated_at DESC, key',
    ).bind(this.owner, kind).all<{ payload: string }>()
    return results.map(({ payload }) => JSON.parse(payload) as T)
  }

  async set<T>(kind: string, key: string, value: T): Promise<T> {
    await this.db.prepare(
      'INSERT INTO state (owner, kind, key, payload, updated_at) VALUES (?, ?, ?, ?, ?) ' +
      'ON CONFLICT(owner, kind, key) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at',
    ).bind(this.owner, kind, key, JSON.stringify(value), Date.now()).run()
    return value
  }

  async delete(kind: string, keys: string[]) {
    if (!keys.length) return
    await this.db.prepare(
      'DELETE FROM state WHERE owner = ? AND kind = ? AND key IN (SELECT value FROM json_each(?))',
    ).bind(this.owner, kind, JSON.stringify(keys)).run()
  }
}
