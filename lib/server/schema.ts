const ID = "VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin";
const HASH = "CHAR(64) CHARACTER SET ascii COLLATE ascii_bin";
const END = "ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci";

/**
 * 배열 순서가 곧 스키마 버전이다. 배포된 항목은 고치지 말고 뒤에 추가한다.
 * MySQL 의 DDL 은 되돌릴 수 없으므로, 중간에 실패해도 다시 실행할 수 있게 쓴다.
 */
export const MIGRATIONS: string[][] = [
  [
    `CREATE TABLE IF NOT EXISTS users (
      id ${ID} PRIMARY KEY,
      email VARCHAR(254) NOT NULL UNIQUE,
      name VARCHAR(30) NOT NULL,
      password_hash VARCHAR(255) NOT NULL,
      created_at BIGINT NOT NULL
    ) ${END}`,
    `CREATE TABLE IF NOT EXISTS sessions (
      token_hash ${HASH} PRIMARY KEY,
      user_id ${ID} NOT NULL,
      persistent TINYINT NOT NULL,
      expires_at BIGINT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ${END}`,
    `CREATE TABLE IF NOT EXISTS verifications (
      ticket_hash ${HASH} PRIMARY KEY,
      purpose VARCHAR(10) NOT NULL,
      email VARCHAR(254) NOT NULL,
      user_id ${ID},
      name VARCHAR(30),
      password_hash VARCHAR(255),
      code_hash ${HASH} NOT NULL,
      attempts INT NOT NULL DEFAULT 0,
      expires_at BIGINT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ${END}`,
    `CREATE TABLE IF NOT EXISTS password_resets (
      token_hash ${HASH} PRIMARY KEY,
      user_id ${ID} NOT NULL,
      expires_at BIGINT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ${END}`,
    `CREATE TABLE IF NOT EXISTS schedules (
      id ${ID} PRIMARY KEY,
      parent_id ${ID},
      name VARCHAR(60) NOT NULL,
      created_at BIGINT NOT NULL,
      FOREIGN KEY (parent_id) REFERENCES schedules(id) ON DELETE CASCADE
    ) ${END}`,
    `CREATE TABLE IF NOT EXISTS members (
      schedule_id ${ID} NOT NULL,
      user_id ${ID} NOT NULL,
      role VARCHAR(10) NOT NULL,
      PRIMARY KEY (schedule_id, user_id),
      FOREIGN KEY (schedule_id) REFERENCES schedules(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ${END}`,
    `CREATE TABLE IF NOT EXISTS invites (
      schedule_id ${ID} PRIMARY KEY,
      token VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
      expires_at BIGINT NOT NULL,
      FOREIGN KEY (schedule_id) REFERENCES schedules(id) ON DELETE CASCADE
    ) ${END}`,
    `CREATE TABLE IF NOT EXISTS cards (
      id ${ID} PRIMARY KEY,
      schedule_id ${ID} NOT NULL,
      title VARCHAR(200) NOT NULL,
      description TEXT NOT NULL,
      status VARCHAR(20) NOT NULL,
      prev_status VARCHAR(20),
      position INT NOT NULL,
      due_date CHAR(10),
      delete_by ${ID},
      delete_reason VARCHAR(200),
      created_by ${ID},
      created_at BIGINT NOT NULL,
      deleted_at BIGINT,
      KEY board (schedule_id, deleted_at, status, position),
      FOREIGN KEY (schedule_id) REFERENCES schedules(id) ON DELETE CASCADE,
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (delete_by) REFERENCES users(id) ON DELETE SET NULL
    ) ${END}`,
    `CREATE TABLE IF NOT EXISTS card_assignees (
      card_id ${ID} NOT NULL,
      user_id ${ID} NOT NULL,
      position INT NOT NULL,
      PRIMARY KEY (card_id, user_id),
      FOREIGN KEY (card_id) REFERENCES cards(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ${END}`,
    `CREATE TABLE IF NOT EXISTS checklists (
      id ${ID} PRIMARY KEY,
      card_id ${ID} NOT NULL,
      title VARCHAR(200) NOT NULL,
      position INT NOT NULL,
      deleted_at BIGINT,
      FOREIGN KEY (card_id) REFERENCES cards(id) ON DELETE CASCADE
    ) ${END}`,
    `CREATE TABLE IF NOT EXISTS items (
      id ${ID} PRIMARY KEY,
      checklist_id ${ID} NOT NULL,
      title VARCHAR(200) NOT NULL,
      done TINYINT NOT NULL DEFAULT 0,
      position INT NOT NULL,
      card_id ${ID} UNIQUE,
      deleted_at BIGINT,
      FOREIGN KEY (checklist_id) REFERENCES checklists(id) ON DELETE CASCADE,
      FOREIGN KEY (card_id) REFERENCES cards(id) ON DELETE SET NULL
    ) ${END}`,
    `CREATE TABLE IF NOT EXISTS activities (
      id ${ID} PRIMARY KEY,
      seq BIGINT NOT NULL AUTO_INCREMENT UNIQUE,
      card_id ${ID} NOT NULL,
      user_id ${ID},
      kind VARCHAR(20) NOT NULL,
      text TEXT,
      created_at BIGINT NOT NULL,
      KEY timeline (card_id, seq),
      FOREIGN KEY (card_id) REFERENCES cards(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    ) ${END}`,
    `CREATE TABLE IF NOT EXISTS notifications (
      id BIGINT PRIMARY KEY AUTO_INCREMENT,
      user_id ${ID} NOT NULL,
      actor_id ${ID},
      card_id ${ID} NOT NULL,
      kind VARCHAR(20) NOT NULL,
      text VARCHAR(200),
      created_at BIGINT NOT NULL,
      read_at BIGINT,
      KEY inbox (user_id, id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (card_id) REFERENCES cards(id) ON DELETE CASCADE
    ) ${END}`,
  ],
  [
    `ALTER TABLE notifications MODIFY card_id ${ID} NULL`,
    `ALTER TABLE notifications ADD COLUMN schedule_id ${ID} NULL,
      ADD FOREIGN KEY (schedule_id) REFERENCES schedules(id) ON DELETE CASCADE`,
    // 이미 퍼진 링크도 관리자 승인을 거치게 한다.
    "ALTER TABLE invites ADD COLUMN mode VARCHAR(10) NOT NULL DEFAULT 'approve'",
    `CREATE TABLE IF NOT EXISTS email_invites (
      id ${ID} PRIMARY KEY,
      schedule_id ${ID} NOT NULL,
      email VARCHAR(254) NOT NULL,
      role VARCHAR(10) NOT NULL,
      token_hash ${HASH} NOT NULL UNIQUE,
      invited_by ${ID},
      mail VARCHAR(10) NOT NULL,
      created_at BIGINT NOT NULL,
      expires_at BIGINT NOT NULL,
      UNIQUE KEY one_per_person (schedule_id, email),
      KEY inbox (email),
      FOREIGN KEY (schedule_id) REFERENCES schedules(id) ON DELETE CASCADE,
      FOREIGN KEY (invited_by) REFERENCES users(id) ON DELETE SET NULL
    ) ${END}`,
    `CREATE TABLE IF NOT EXISTS join_requests (
      schedule_id ${ID} NOT NULL,
      user_id ${ID} NOT NULL,
      created_at BIGINT NOT NULL,
      denied_at BIGINT,
      PRIMARY KEY (schedule_id, user_id),
      FOREIGN KEY (schedule_id) REFERENCES schedules(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ${END}`,
  ],
  [
    "ALTER TABLE cards ADD COLUMN completed_at BIGINT NULL, ADD COLUMN shared_at BIGINT NULL",
    // 이미 끝난 카드는 활동 기록에서 마지막으로 완료한 때를 찾는다.
    `UPDATE cards SET completed_at = COALESCE(
        (SELECT MAX(a.created_at) FROM activities a WHERE a.card_id = cards.id AND a.kind IN ('status', 'restored') AND a.text = 'done'), created_at)
      WHERE completed_at IS NULL AND (status = 'done' OR (status = 'delete_requested' AND prev_status = 'done'))`,
  ],
  [
    // 카카오로만 가입한 사람은 비밀번호가 없다. 나중에 정하면 이메일로도 로그인할 수 있다.
    "ALTER TABLE users MODIFY password_hash VARCHAR(255) NULL",
    "ALTER TABLE users ADD COLUMN kakao_id VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NULL, ADD UNIQUE KEY kakao (kakao_id)",
    // 이미 가입된 이메일의 카카오 계정. 그 계정으로 로그인해야 연결된다.
    `CREATE TABLE IF NOT EXISTS kakao_pending (
      token_hash ${HASH} PRIMARY KEY,
      kakao_id VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      email VARCHAR(254) NOT NULL,
      expires_at BIGINT NOT NULL
    ) ${END}`,
  ],
];
