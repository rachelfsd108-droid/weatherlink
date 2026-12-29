// Gives Node's built-in SQLite the same small interface as Cloudflare D1.
import { DatabaseSync } from 'node:sqlite';

export function openDb(file) {
  const raw = new DatabaseSync(file);
  const statement = (sql, args = []) => ({
    bind: (...values) => statement(sql, values),
    first: async () => raw.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: raw.prepare(sql).all(...args) }),
    run: async () => { raw.prepare(sql).run(...args); },
    now: () => raw.prepare(sql).run(...args),
  });
  return {
    prepare: (sql) => statement(sql),
    async batch(list) {
      raw.exec('BEGIN');
      try {
        list.forEach((s) => s.now());
        raw.exec('COMMIT');
      } catch (err) {
        raw.exec('ROLLBACK');
        throw err;
      }
    },
    close: () => raw.close(),
  };
}
