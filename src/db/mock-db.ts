import { Column, SQL, Table, getTableColumns, getTableName, is } from "drizzle-orm";
import { PgDialect, type PgDatabase } from "drizzle-orm/pg-core";
import type * as schema from "./schema.ts";

type Row = Record<string, unknown>;
type RowContext = Record<string, Row>;

interface MockStore {
  tables: Map<string, Row[]>;
  sequences: Map<string, number>;
}

declare global {
  var __microtrapMockDbStore: MockStore | undefined;
}

const COMPOSITE_UNIQUE_KEYS: Record<string, string[][]> = {
  account_filters: [["userId", "filterId"]],
  cleaning_reminders: [["filterId", "thresholdCycleStart"]],
  manufacturer_employees: [["organisationId", "userId"]],
  government_employees: [["organisationId", "userId"]],
};

const dialect = new PgDialect();
const tableMetaCache = new Map<
  string,
  {
    sqlToJs: Map<string, string>;
    jsToCol: Record<string, Column>;
    uniqueSingleKeys: string[];
  }
>();

function getStore(): MockStore {
  if (!globalThis.__microtrapMockDbStore) {
    globalThis.__microtrapMockDbStore = {
      tables: new Map<string, Row[]>(),
      sequences: new Map<string, number>(),
    };
  }
  return globalThis.__microtrapMockDbStore;
}

function registerTable(table: Table): string {
  const name = getTableName(table);
  if (!tableMetaCache.has(name)) {
    const cols = getTableColumns(table);
    const sqlToJs = new Map<string, string>();
    const uniqueSingleKeys: string[] = [];
    for (const [jsKey, col] of Object.entries(cols)) {
      sqlToJs.set(col.name, jsKey);
      if (col.isUnique) {
        uniqueSingleKeys.push(jsKey);
      }
    }
    tableMetaCache.set(name, { sqlToJs, jsToCol: cols, uniqueSingleKeys });
  }
  return name;
}

function getTableRows(tableName: string): Row[] {
  const store = getStore();
  let rows = store.tables.get(tableName);
  if (!rows) {
    rows = [];
    store.tables.set(tableName, rows);
  }
  return rows;
}

function nextId(tableName: string): number {
  const store = getStore();
  const next = (store.sequences.get(tableName) ?? 0) + 1;
  store.sequences.set(tableName, next);
  return next;
}

function cloneValue<T>(val: T): T {
  if (val === null || val === undefined) return val;
  if (val instanceof Date) return new Date(val.getTime()) as T;
  if (typeof val === "object") {
    try {
      return structuredClone(val);
    } catch {
      return val;
    }
  }
  return val;
}

function resolveColValue(ctx: RowContext, tableName: string, sqlColName: string): unknown {
  const row = ctx[tableName];
  if (!row) return undefined;
  const meta = tableMetaCache.get(tableName);
  const jsKey = meta?.sqlToJs.get(sqlColName) ?? sqlColName;
  return row[jsKey];
}

function toComparable(val: unknown): number | string | boolean | null {
  if (val === null || val === undefined) return null;
  if (val instanceof Date) return val.getTime();
  if (typeof val === "string") {
    // Handle ISO timestamps emitted by PgDialect for Date params
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(val)) {
      const ms = Date.parse(val);
      if (!Number.isNaN(ms)) return ms;
    }
    return val;
  }
  if (typeof val === "number" || typeof val === "boolean") return val;
  return String(val);
}

function compareValues(a: unknown, b: unknown): number {
  const ca = toComparable(a);
  const cb = toComparable(b);
  if (ca === null && cb === null) return 0;
  if (ca === null) return -1;
  if (cb === null) return 1;
  if (typeof ca === "number" && typeof cb === "number") return ca - cb;
  if (typeof ca === "boolean" && typeof cb === "boolean") return Number(ca) - Number(cb);
  return String(ca).localeCompare(String(cb));
}

function splitTopLevel(expr: string, keyword: "and" | "or"): string[] {
  const parts: string[] = [];
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let start = 0;
  const target = ` ${keyword} `;

  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      continue;
    }
    if (inSingle || inDouble) continue;
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (depth === 0 && expr.slice(i, i + target.length).toLowerCase() === target) {
      parts.push(expr.slice(start, i).trim());
      start = i + target.length;
      i += target.length - 1;
    }
  }
  parts.push(expr.slice(start).trim());
  return parts.filter(Boolean);
}

function stripOuterParens(expr: string): string {
  let trimmed = expr.trim();
  while (trimmed.startsWith("(") && trimmed.endsWith(")")) {
    let depth = 0;
    let inSingle = false;
    let inDouble = false;
    let wrapsEntire = true;
    for (let i = 0; i < trimmed.length; i++) {
      const ch = trimmed[i];
      if (ch === "'" && !inDouble) inSingle = !inSingle;
      else if (ch === '"' && !inSingle) inDouble = !inDouble;
      else if (!inSingle && !inDouble) {
        if (ch === "(") depth++;
        else if (ch === ")") depth--;
        if (depth === 0 && i < trimmed.length - 1) {
          wrapsEntire = false;
          break;
        }
      }
    }
    if (!wrapsEntire) break;
    trimmed = trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function resolveTerm(term: string, ctx: RowContext, params: unknown[]): unknown {
  const t = term.trim();
  const paramMatch = /^\$(\d+)$/.exec(t);
  if (paramMatch) {
    const idx = Number.parseInt(paramMatch[1]!, 10) - 1;
    return params[idx];
  }
  const colMatch = /^"([^"]+)"\."([^"]+)"$/.exec(t);
  if (colMatch) {
    return resolveColValue(ctx, colMatch[1]!, colMatch[2]!);
  }
  if (t.toLowerCase() === "true") return true;
  if (t.toLowerCase() === "false") return false;
  if (t.toLowerCase() === "null") return null;
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  if (t.startsWith("'") && t.endsWith("'")) return t.slice(1, -1);
  return undefined;
}

function evalSqlPredicate(rawExpr: string, ctx: RowContext, params: unknown[]): boolean {
  const expr = stripOuterParens(rawExpr);
  if (!expr || expr.toLowerCase() === "true") return true;
  if (expr.toLowerCase() === "false") return false;

  const orParts = splitTopLevel(expr, "or");
  if (orParts.length > 1) {
    return orParts.some((part) => evalSqlPredicate(part, ctx, params));
  }

  const andParts = splitTopLevel(expr, "and");
  if (andParts.length > 1) {
    return andParts.every((part) => evalSqlPredicate(part, ctx, params));
  }

  const isNullMatch = /^("[^"]+"\."[^"]+")\s+is\s+(not\s+)?null$/i.exec(expr);
  if (isNullMatch) {
    const val = resolveTerm(isNullMatch[1]!, ctx, params);
    const isNull = val === null || val === undefined;
    return isNullMatch[2] ? !isNull : isNull;
  }

  const inMatch = /^("[^"]+"\."[^"]+")\s+(not\s+)?in\s*\(([^)]+)\)$/i.exec(expr);
  if (inMatch) {
    const left = toComparable(resolveTerm(inMatch[1]!, ctx, params));
    const items = inMatch[3]!.split(",").map((s) => toComparable(resolveTerm(s, ctx, params)));
    const matched = left !== null && items.some((item) => item === left);
    return inMatch[2] ? !matched : matched;
  }

  const cmpMatch = /^(.+?)\s*(=|<>|!=|>=|<=|>|<)\s*(.+)$/.exec(expr);
  if (cmpMatch) {
    const left = resolveTerm(cmpMatch[1]!, ctx, params);
    const op = cmpMatch[2]!;
    const right = resolveTerm(cmpMatch[3]!, ctx, params);
    if (left === null || left === undefined || right === null || right === undefined) {
      return false;
    }
    const cl = toComparable(left);
    const cr = toComparable(right);
    switch (op) {
      case "=":
        return cl === cr;
      case "<>":
      case "!=":
        return cl !== cr;
      case ">":
        return compareValues(left, right) > 0;
      case ">=":
        return compareValues(left, right) >= 0;
      case "<":
        return compareValues(left, right) < 0;
      case "<=":
        return compareValues(left, right) <= 0;
      default:
        return false;
    }
  }

  return true;
}

function matchesSqlCondition(cond: SQL | undefined, ctx: RowContext): boolean {
  if (!cond) return true;
  const { sql, params } = dialect.sqlToQuery(cond);
  return evalSqlPredicate(sql, ctx, params);
}

function buildRowWithDefaults(table: Table, values: Row): Row {
  const tableName = registerTable(table);
  const cols = getTableColumns(table);
  const row: Row = {};

  for (const [jsKey, col] of Object.entries(cols)) {
    const provided = values[jsKey];
    if (provided !== undefined) {
      row[jsKey] = cloneValue(provided);
      continue;
    }
    if (col.primary && col.dataType === "number") {
      row[jsKey] = nextId(tableName);
      continue;
    }
    if (col.hasDefault) {
      if (col.dataType === "date") {
        row[jsKey] = new Date();
      } else if (
        col.default !== undefined &&
        (typeof col.default !== "object" ||
          col.default === null ||
          !("queryChunks" in (col.default as object)))
      ) {
        row[jsKey] = cloneValue(col.default);
      } else {
        row[jsKey] = null;
      }
      continue;
    }
    row[jsKey] = null;
  }
  return row;
}

function findConflictingRow(
  table: Table,
  candidate: Row,
  explicitTargets?: Column[],
): Row | undefined {
  const tableName = registerTable(table);
  const meta = tableMetaCache.get(tableName)!;
  const rows = getTableRows(tableName);

  if (explicitTargets && explicitTargets.length > 0) {
    const targetKeys = explicitTargets.map((col) => meta.sqlToJs.get(col.name) ?? col.name);
    return rows.find((existing) =>
      targetKeys.every(
        (key) =>
          candidate[key] !== null &&
          candidate[key] !== undefined &&
          toComparable(existing[key]) === toComparable(candidate[key]),
      ),
    );
  }

  for (const key of meta.uniqueSingleKeys) {
    const val = candidate[key];
    if (val === null || val === undefined) continue;
    const found = rows.find((r) => toComparable(r[key]) === toComparable(val));
    if (found) return found;
  }

  const compositeSets = COMPOSITE_UNIQUE_KEYS[tableName];
  if (compositeSets) {
    for (const keySet of compositeSets) {
      const found = rows.find((r) =>
        keySet.every(
          (key) =>
            candidate[key] !== null &&
            candidate[key] !== undefined &&
            toComparable(r[key]) === toComparable(candidate[key]),
        ),
      );
      if (found) return found;
    }
  }

  return undefined;
}

class MockSelectBuilder {
  private baseTable: Table | null = null;
  private joins: Array<{ type: "inner" | "left"; table: Table; on: SQL }> = [];
  private whereCond: SQL | undefined;
  private orderByItems: Array<Column | SQL> = [];
  private limitVal: number | undefined;
  private offsetVal = 0;

  constructor(private readonly fields?: Record<string, unknown>) {}

  from(table: Table) {
    this.baseTable = table;
    registerTable(table);
    return this;
  }

  innerJoin(table: Table, on: SQL) {
    registerTable(table);
    this.joins.push({ type: "inner", table, on });
    return this;
  }

  leftJoin(table: Table, on: SQL) {
    registerTable(table);
    this.joins.push({ type: "left", table, on });
    return this;
  }

  where(cond: SQL | undefined) {
    this.whereCond = cond;
    return this;
  }

  orderBy(...items: Array<Column | SQL>) {
    this.orderByItems.push(...items);
    return this;
  }

  limit(n: number) {
    this.limitVal = n;
    return this;
  }

  offset(n: number) {
    this.offsetVal = n;
    return this;
  }

  private execute(): Row[] {
    if (!this.baseTable) return [];
    const baseName = registerTable(this.baseTable);
    let contexts: RowContext[] = getTableRows(baseName).map((r) => ({ [baseName]: r }));

    for (const join of this.joins) {
      const joinName = registerTable(join.table);
      const joinRows = getTableRows(joinName);
      const nextContexts: RowContext[] = [];
      for (const ctx of contexts) {
        let matchedAny = false;
        for (const jr of joinRows) {
          const candidate: RowContext = { ...ctx, [joinName]: jr };
          if (matchesSqlCondition(join.on, candidate)) {
            nextContexts.push(candidate);
            matchedAny = true;
          }
        }
        if (!matchedAny && join.type === "left") {
          nextContexts.push({ ...ctx });
        }
      }
      contexts = nextContexts;
    }

    if (this.whereCond) {
      contexts = contexts.filter((ctx) => matchesSqlCondition(this.whereCond, ctx));
    }

    if (this.fields && Object.keys(this.fields).length > 0) {
      const entries = Object.entries(this.fields);
      const isCountOnly = entries.every(
        ([, val]) => is(val, SQL) && dialect.sqlToQuery(val).sql.toLowerCase().includes("count("),
      );
      if (isCountOnly) {
        const out: Row = {};
        for (const [alias] of entries) {
          out[alias] = contexts.length;
        }
        return [out];
      }
    }

    if (this.orderByItems.length > 0) {
      contexts.sort((a, b) => {
        for (const item of this.orderByItems) {
          let tableName = "";
          let sqlColName = "";
          let descDir = false;
          if (is(item, Column)) {
            tableName = registerTable(item.table);
            sqlColName = item.name;
          } else if (is(item, SQL)) {
            const q = dialect.sqlToQuery(item).sql.trim();
            const m = /^"([^"]+)"\."([^"]+)"(?:\s+(asc|desc))?$/i.exec(q);
            if (m) {
              tableName = m[1]!;
              sqlColName = m[2]!;
              descDir = m[3]?.toLowerCase() === "desc";
            }
          }
          if (!tableName || !sqlColName) continue;
          const va = resolveColValue(a, tableName, sqlColName);
          const vb = resolveColValue(b, tableName, sqlColName);
          const cmp = compareValues(va, vb);
          if (cmp !== 0) return descDir ? -cmp : cmp;
        }
        return 0;
      });
    }

    if (this.offsetVal > 0 || this.limitVal !== undefined) {
      const end = this.limitVal !== undefined ? this.offsetVal + this.limitVal : undefined;
      contexts = contexts.slice(this.offsetVal, end);
    }

    if (!this.fields) {
      return contexts.map((ctx) => cloneValue(ctx[baseName] ?? {}));
    }

    return contexts.map((ctx) => {
      const projected: Row = {};
      for (const [alias, sel] of Object.entries(this.fields!)) {
        if (is(sel, Column)) {
          const tName = registerTable(sel.table);
          projected[alias] = cloneValue(resolveColValue(ctx, tName, sel.name));
        } else if (is(sel, Table)) {
          const tName = registerTable(sel);
          projected[alias] = ctx[tName] ? cloneValue(ctx[tName]) : null;
        } else {
          projected[alias] = null;
        }
      }
      return projected;
    });
  }

  then<TResult1 = Row[], TResult2 = never>(
    onfulfilled?: ((value: Row[]) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve()
      .then(() => this.execute())
      .then(onfulfilled, onrejected);
  }

  catch<TResult = never>(
    onrejected?: ((reason: unknown) => TResult | PromiseLike<TResult>) | null,
  ): Promise<Row[] | TResult> {
    return this.then(undefined, onrejected);
  }

  finally(onfinally?: (() => void) | null): Promise<Row[]> {
    return this.then().finally(onfinally);
  }
}

class MockInsertBuilder {
  private inputRows: Row[] = [];
  private conflictMode: "none" | "doNothing" | "doUpdate" = "none";
  private conflictTarget: Column[] = [];
  private conflictSet: Row = {};
  private shouldReturn = false;

  constructor(private readonly table: Table) {
    registerTable(table);
  }

  values(val: Row | Row[]) {
    this.inputRows = Array.isArray(val) ? val : [val];
    return this;
  }

  onConflictDoNothing() {
    this.conflictMode = "doNothing";
    return this;
  }

  onConflictDoUpdate(opts: { target: Column | Column[]; set: Row }) {
    this.conflictMode = "doUpdate";
    this.conflictTarget = Array.isArray(opts.target) ? opts.target : [opts.target];
    this.conflictSet = opts.set;
    return this;
  }

  returning() {
    this.shouldReturn = true;
    return this;
  }

  private execute(): Row[] {
    const tableName = registerTable(this.table);
    const rows = getTableRows(tableName);
    const results: Row[] = [];

    for (const input of this.inputRows) {
      const candidate = buildRowWithDefaults(this.table, input);
      if (this.conflictMode !== "none") {
        const existing = findConflictingRow(
          this.table,
          candidate,
          this.conflictTarget.length > 0 ? this.conflictTarget : undefined,
        );
        if (existing) {
          if (this.conflictMode === "doUpdate") {
            for (const [k, v] of Object.entries(this.conflictSet)) {
              if (v !== undefined) {
                existing[k] = cloneValue(v);
              }
            }
            results.push(cloneValue(existing));
          }
          continue;
        }
      }
      rows.push(candidate);
      results.push(cloneValue(candidate));
    }

    return this.shouldReturn ? results : [];
  }

  then<TResult1 = Row[], TResult2 = never>(
    onfulfilled?: ((value: Row[]) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve()
      .then(() => this.execute())
      .then(onfulfilled, onrejected);
  }

  catch<TResult = never>(
    onrejected?: ((reason: unknown) => TResult | PromiseLike<TResult>) | null,
  ): Promise<Row[] | TResult> {
    return this.then(undefined, onrejected);
  }

  finally(onfinally?: (() => void) | null): Promise<Row[]> {
    return this.then().finally(onfinally);
  }
}

class MockUpdateBuilder {
  private patch: Row = {};
  private whereCond: SQL | undefined;
  private shouldReturn = false;

  constructor(private readonly table: Table) {
    registerTable(table);
  }

  set(values: Row) {
    this.patch = values;
    return this;
  }

  where(cond: SQL | undefined) {
    this.whereCond = cond;
    return this;
  }

  returning() {
    this.shouldReturn = true;
    return this;
  }

  private execute(): Row[] {
    const tableName = registerTable(this.table);
    const rows = getTableRows(tableName);
    const updated: Row[] = [];

    for (const row of rows) {
      if (matchesSqlCondition(this.whereCond, { [tableName]: row })) {
        for (const [k, v] of Object.entries(this.patch)) {
          if (v !== undefined) {
            row[k] = cloneValue(v);
          }
        }
        updated.push(cloneValue(row));
      }
    }

    return this.shouldReturn ? updated : [];
  }

  then<TResult1 = Row[], TResult2 = never>(
    onfulfilled?: ((value: Row[]) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve()
      .then(() => this.execute())
      .then(onfulfilled, onrejected);
  }

  catch<TResult = never>(
    onrejected?: ((reason: unknown) => TResult | PromiseLike<TResult>) | null,
  ): Promise<Row[] | TResult> {
    return this.then(undefined, onrejected);
  }

  finally(onfinally?: (() => void) | null): Promise<Row[]> {
    return this.then().finally(onfinally);
  }
}

class MockDeleteBuilder {
  private whereCond: SQL | undefined;
  private shouldReturn = false;

  constructor(private readonly table: Table) {
    registerTable(table);
  }

  where(cond: SQL | undefined) {
    this.whereCond = cond;
    return this;
  }

  returning() {
    this.shouldReturn = true;
    return this;
  }

  private execute(): Row[] {
    const tableName = registerTable(this.table);
    const rows = getTableRows(tableName);
    const kept: Row[] = [];
    const deleted: Row[] = [];

    for (const row of rows) {
      if (matchesSqlCondition(this.whereCond, { [tableName]: row })) {
        deleted.push(cloneValue(row));
      } else {
        kept.push(row);
      }
    }
    getStore().tables.set(tableName, kept);
    return this.shouldReturn ? deleted : [];
  }

  then<TResult1 = Row[], TResult2 = never>(
    onfulfilled?: ((value: Row[]) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve()
      .then(() => this.execute())
      .then(onfulfilled, onrejected);
  }

  catch<TResult = never>(
    onrejected?: ((reason: unknown) => TResult | PromiseLike<TResult>) | null,
  ): Promise<Row[] | TResult> {
    return this.then(undefined, onrejected);
  }

  finally(onfinally?: (() => void) | null): Promise<Row[]> {
    return this.then().finally(onfinally);
  }
}

export type DrizzleDbType = PgDatabase<Record<string, never>, typeof schema>;

export function createMockDb(): DrizzleDbType {
  const mockDb = {
    select: (fields?: Record<string, unknown>) => new MockSelectBuilder(fields),
    insert: (table: Table) => new MockInsertBuilder(table),
    update: (table: Table) => new MockUpdateBuilder(table),
    delete: (table: Table) => new MockDeleteBuilder(table),
    transaction: async <T>(cb: (tx: DrizzleDbType) => Promise<T>): Promise<T> => {
      return cb(mockDb as unknown as DrizzleDbType);
    },
    execute: async () => ({ rows: [] }),
  };
  return mockDb as unknown as DrizzleDbType;
}
