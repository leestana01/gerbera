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
export type Database = Db & { tx<T>(fn: (db: Db) => Promise<T>): Promise<T>; close(): Promise<void> };

const wrap = (target: Pool | PoolConnection): Db => {
  const all = async <T>(sql: string, ...args: Arg[]) => (await target.execute<RowDataPacket[]>(sql, args))[0] as T[];
  return {
    all,
    get: async <T>(sql: string, ...args: Arg[]) => (await all<T>(sql, ...args))[0],
    run: async (sql, ...args) => (await target.execute<ResultSetHeader>(sql, args))[0].affectedRows,
  };
};

const codeOf = (error: unknown) => (error as { code?: string } | null)?.code;
export const isDuplicate = (error: unknown) => codeOf(error) === "ER_DUP_ENTRY";

export async function openDb(config: mysql.PoolOptions): Promise<Database> {
  const pool = mysql.createPool({
    charset: "utf8mb4",
    connectionLimit: 10,
    connectTimeout: 8000,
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
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        const result = await fn(wrap(connection));
        await connection.commit();
        connection.release();
        return result;
      } catch (error) {
        await connection.rollback().then(() => connection.release(), () => connection.destroy());
        if (codeOf(error) !== "ER_LOCK_DEADLOCK" || attempt >= 3) throw error;
      }
    }
  }
  return { ...wrap(pool), tx, close: () => pool.end() };
}

/** 배포 중 두 파드가 잠시 겹쳐도 한쪽만 실행하도록 이름 있는 잠금을 쓴다. */
async function migrate(pool: Pool) {
  const connection = await pool.getConnection();
  try {
    const [[lock]] = await connection.query<RowDataPacket[]>("SELECT GET_LOCK('gerbera_migrate', 30) AS ok");
    if (lock.ok !== 1) throw new Error("마이그레이션 잠금을 얻지 못했습니다.");
    await connection.query("CREATE TABLE IF NOT EXISTS schema_version (version INT PRIMARY KEY)");
    const [[row]] = await connection.query<RowDataPacket[]>("SELECT COALESCE(MAX(version), 0) AS version FROM schema_version");
    for (let i = row.version as number; i < MIGRATIONS.length; i++) {
      for (const statement of MIGRATIONS[i]) await connection.query(statement);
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
  const clean = () => sweep(db).catch((error) => console.error("정리 작업 실패", error));
  void clean();
  setInterval(clean, 6 * 60 * 60 * 1000).unref();
  return db;
}

const DAY = 24 * 60 * 60 * 1000;

/** 만료된 인증 정보와, 되돌릴 수 있는 기간이 지난 삭제 항목을 비운다. */
export async function sweep(db: Db) {
  const now = Date.now();
  for (const table of ["sessions", "verifications", "password_resets", "invites"]) {
    await db.run(`DELETE FROM ${table} WHERE expires_at < ?`, now);
  }
  for (const table of ["items", "checklists", "cards"]) {
    await db.run(`DELETE FROM ${table} WHERE deleted_at < ?`, now - 30 * DAY);
  }
  await db.run("DELETE FROM notifications WHERE created_at < ?", now - 90 * DAY);
}
