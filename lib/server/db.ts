import mysql, { type Pool, type PoolConnection, type ResultSetHeader, type RowDataPacket } from "mysql2/promise";
import { MIGRATIONS } from "./schema.ts";

type Arg = string | number | null;

/** 풀과 트랜잭션 연결이 같은 모양으로 쓰이도록 한 얇은 래퍼. 값은 항상 바인딩한다. */
export type Db = {
  all<T>(sql: string, ...args: Arg[]): Promise<T[]>;
  get<T>(sql: string, ...args: Arg[]): Promise<T | undefined>;
  /** 바뀐 행 수를 돌려준다. */
  run(sql: string, ...args: Arg[]): Promise<number>;
};
export type Database = Db & { tx<T>(fn: (db: Db) => Promise<T>): Promise<T>; warm(): Promise<void>; close(): Promise<void> };

const wrap = (borrow: <R>(fn: (connection: PoolConnection) => Promise<R>, readOnly: boolean) => Promise<R>): Db => {
  const all = <T>(sql: string, ...args: Arg[]) =>
    borrow(async (c) => (await c.execute<RowDataPacket[]>(sql, args))[0] as T[], true);
  return {
    all,
    get: async <T>(sql: string, ...args: Arg[]) => (await all<T>(sql, ...args))[0],
    run: (sql, ...args) => borrow(async (c) => (await c.execute<ResultSetHeader>(sql, args))[0].affectedRows, false),
  };
};

const codeOf = (error: unknown) => (error as { code?: string } | null)?.code;
export const isDuplicate = (error: unknown) => codeOf(error) === "ER_DUP_ENTRY";

const UNREACHABLE = new Set([
  "ETIMEDOUT", "ECONNREFUSED", "ECONNRESET", "EPIPE", "EHOSTUNREACH", "ENOTFOUND", "EAI_AGAIN", "PROTOCOL_CONNECTION_LOST",
]);
/** 요청이 잘못된 것이 아니라 DB 에 닿지 못한 경우. 다시 시도하면 될 수 있다. */
export const isUnreachable = (error: unknown) => UNREACHABLE.has(codeOf(error) ?? "");

/** 쓸 연결을 모두 미리 열어 둔다. 요청이 새 연결을 기다리는 일이 없고, 몰리면 잠깐 줄을 선다. */
const POOL_SIZE = 12;

export async function openDb(config: mysql.PoolOptions): Promise<Database> {
  const pool = mysql.createPool({
    charset: "utf8mb4",
    connectionLimit: POOL_SIZE,
    // 이 DB 는 새 연결이 이따금 응답 없이 멈춘다. 오래 기다리느니 빨리 포기하고 다시 건다.
    connectTimeout: 2000,
    enableKeepAlive: true,
    ...config,
  });
  // 잠금을 얻은 뒤의 조회가 항상 최신 커밋을 보도록 한다 (store.ts 의 lockTrees 참고).
  pool.on("connection", (connection) => {
    connection.query("SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED");
  });
  try {
    await migrate(pool);
  } catch (error) {
    await pool.end().catch(() => {});
    throw error;
  }

  async function tx<T>(fn: (db: Db) => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      const connection = await acquire(pool);
      try {
        await connection.beginTransaction();
        const result = await fn(wrap((run) => run(connection)));
        await connection.commit();
        connection.release();
        return result;
      } catch (error) {
        await connection.rollback().then(() => connection.release(), () => connection.destroy());
        if (codeOf(error) !== "ER_LOCK_DEADLOCK" || attempt >= 3) throw error;
      }
    }
  }
  const direct = wrap(async (fn, readOnly) => {
    for (let attempt = 1; ; attempt++) {
      const connection = await acquire(pool);
      try {
        const result = await fn(connection);
        connection.release();
        return result;
      } catch (error) {
        if (!isUnreachable(error)) {
          connection.release();
          throw error;
        }
        connection.destroy();
        // 쓰기는 이미 반영됐을 수 있으므로 여기서 되풀이하지 않는다.
        if (!readOnly || attempt >= 2) throw error;
      }
    }
  });
  return { ...direct, tx, warm: () => warm(pool), close: () => pool.end() };
}

async function acquire(pool: Pool): Promise<PoolConnection> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await pool.getConnection();
    } catch (error) {
      if (!isUnreachable(error) || attempt >= 4) throw error;
    }
  }
}

/** 사용자의 요청이 새 연결을 기다리지 않도록 미리 열어 두고, 끊긴 연결은 걸러 낸다. */
async function warm(pool: Pool) {
  const opened = await Promise.allSettled(Array.from({ length: POOL_SIZE }, () => acquire(pool)));
  await Promise.all(opened.map(async (result) => {
    if (result.status === "rejected") return;
    await result.value.ping().then(() => result.value.release(), () => result.value.destroy());
  }));
}

/** 배포 중 두 파드가 잠시 겹쳐도 한쪽만 실행하도록 이름 있는 잠금을 쓴다. */
async function migrate(pool: Pool) {
  const connection = await acquire(pool);
  try {
    const [[lock]] = await connection.query<RowDataPacket[]>("SELECT GET_LOCK('gerbera_migrate', 30) AS ok");
    if (lock.ok !== 1) throw new Error("마이그레이션 잠금을 얻지 못했습니다.");
    await connection.query("CREATE TABLE IF NOT EXISTS schema_version (version INT PRIMARY KEY)");
    const [[row]] = await connection.query<RowDataPacket[]>("SELECT COALESCE(MAX(version), 0) AS version FROM schema_version");
    for (let i = row.version as number; i < MIGRATIONS.length; i++) {
      for (const statement of MIGRATIONS[i]) {
        await connection.query(statement).catch((error) => {
          if (codeOf(error) !== "ER_DUP_FIELDNAME") throw error; // 중간에 멈췄던 실행에서 이미 추가한 열
        });
      }
      await connection.query("INSERT INTO schema_version VALUES (?)", [i + 1]);
    }
  } finally {
    // 연결을 닫으면 이름 있는 잠금도 함께 풀린다.
    connection.destroy();
  }
}

const holder = globalThis as typeof globalThis & { __gerberaDb?: Promise<Database> };

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`환경 변수 ${name} 이(가) 필요합니다.`);
  return value;
}

export function getDb(): Promise<Database> {
  holder.__gerberaDb ??= connect().catch((error) => {
    holder.__gerberaDb = undefined; // 다음 요청에서 다시 시도한다.
    throw error;
  });
  return holder.__gerberaDb;
}

async function connect() {
  const db = await openDb({
    host: required("MYSQL_HOST"),
    port: Number(process.env.MYSQL_PORT ?? 3306),
    user: required("MYSQL_USER"),
    password: required("MYSQL_PASSWORD"),
    database: required("MYSQL_DATABASE"),
    // VCN 내부의 자체 서명 인증서. 검증은 못 하지만 구간 암호화는 한다.
    ssl: { rejectUnauthorized: false },
  });
  await db.warm();
  setInterval(() => void db.warm(), 30_000).unref();
  const clean = () => sweep(db).catch((error) => console.error("정리 작업 실패", error));
  void clean();
  setInterval(clean, 6 * 60 * 60 * 1000).unref();
  return db;
}

const DAY = 24 * 60 * 60 * 1000;

/** 만료된 인증 정보와, 되돌릴 수 있는 기간이 지난 삭제 항목을 비운다. */
export async function sweep(db: Db) {
  const now = Date.now();
  for (const table of ["sessions", "verifications", "password_resets", "invites", "kakao_pending"]) {
    await db.run(`DELETE FROM ${table} WHERE expires_at < ?`, now);
  }
  for (const table of ["items", "checklists", "cards"]) {
    await db.run(`DELETE FROM ${table} WHERE deleted_at < ?`, now - 30 * DAY);
  }
  await db.run("DELETE FROM email_invites WHERE expires_at < ?", now - 30 * DAY);
  await db.run("DELETE FROM join_requests WHERE denied_at < ?", now - 7 * DAY);
  await db.run("DELETE FROM notifications WHERE created_at < ?", now - 90 * DAY);
}
