/**
 * A VectorStoreSQLite on a real, in-memory SQLite database.
 *
 * `Zotero.DB` is a thin layer over node:sqlite, and the tables come from the
 * store's own createTables(), so the schema cannot drift from the real one.
 */

import './zotero-stub';  // must come before the store, which builds a singleton on import
import { installZoteroStub, ZoteroStub } from './zotero-stub';
import { VectorStoreSQLite } from '../../src/core/vector-store-sqlite';

/** What is used of node:sqlite: the installed Node types predate the module. */
export interface DatabaseSync {
  exec(sql: string): void;
  prepare(sql: string): { all(...params: any[]): any[]; setReturnArrays?(on: boolean): void };
}

// Some Node versions announce node:sqlite as experimental the moment it loads,
// so it is required here, with that one warning held back.
const emitWarning = process.emitWarning;
process.emitWarning = ((warning: any, ...rest: any[]) => {
  if (!String(warning).includes('SQLite')) (emitWarning as any).call(process, warning, ...rest);
}) as typeof process.emitWarning;
const sqlite: { DatabaseSync: new (path: string) => DatabaseSync } = require('node:sqlite');
process.emitWarning = emitWarning;

// The store logs every step through the toolkit, which also prints each line to
// the console with a stack trace. The stub's debugLog still records them.
console.groupCollapsed = console.groupEnd = console.trace = () => {};

function makeDB(db: DatabaseSync) {
  let inTransaction = false;

  const run = (sql: string, params: any = [], returnArrays = false): any[] => {
    const statement = db.prepare(sql);
    if (returnArrays) statement.setReturnArrays?.(true);
    const values = (Array.isArray(params) ? params : [params]).map((v) => v ?? null);
    return statement.all(...values);
  };

  return {
    queryAsync: async (sql: string, params?: any, options?: { onRow?: (row: any, cancel: () => void) => void }) => {
      if (!options?.onRow) return run(sql, params);
      let cancelled = false;
      for (const row of run(sql, params, true)) {
        const values = Object.values(row);
        options.onRow({ getResultByIndex: (i: number) => values[i] }, () => { cancelled = true; });
        if (cancelled) break;
      }
      return undefined;
    },
    valueQueryAsync: async (sql: string, params?: any) => {
      const [row] = run(sql, params);
      return row ? Object.values(row)[0] : false;
    },
    columnQueryAsync: async (sql: string, params?: any) =>
      run(sql, params).map((row) => Object.values(row)[0]),
    executeTransaction: async (body: () => Promise<void>) => {
      db.exec('BEGIN');
      inTransaction = true;
      try {
        await body();
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      } finally {
        inTransaction = false;
      }
    },
    inTransaction: () => inTransaction,
  };
}

/**
 * `secondStore()` is another store on the same database and `Zotero`, as a
 * dialog window has: each bundle builds its own.
 *
 * `zotero.itemIds` is what the library holds: `${libraryID}/${itemKey}` to local
 * item ID. A paper absent from it has no local item.
 */
export async function openTestStore(
  prefs: Record<string, unknown> = {},
): Promise<{ store: VectorStoreSQLite; secondStore: () => VectorStoreSQLite; db: DatabaseSync; zotero: ZoteroStub }> {
  const db = new sqlite.DatabaseSync(':memory:');
  db.exec(`ATTACH ':memory:' AS zotseek`);

  const zotero = installZoteroStub(prefs);
  zotero.itemIds = new Map<string, number>();
  zotero.DB = makeDB(db);
  zotero.Libraries.userLibraryID = 1;
  zotero.Items.getIDFromLibraryAndKey = (libraryID: number, key: string) =>
    zotero.itemIds.get(`${libraryID}/${key}`) ?? false;

  const secondStore = () => {
    const other = new VectorStoreSQLite();
    (other as any).ensureInit = async () => {};
    return other;
  };
  const store = secondStore();
  await (store as any).createTables();

  return { store, secondStore, db, zotero };
}
