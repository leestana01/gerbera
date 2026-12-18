// 비밀번호를 잊은 사용자에게 임시 비밀번호를 발급한다.
// 사용: node scripts/reset-password.ts <아이디>
import { randomBytes } from "node:crypto";
import { hashPassword } from "../lib/server/auth.ts";
import { getDb } from "../lib/server/db.ts";

const username = process.argv[2];
if (!username) {
  console.error("사용: node scripts/reset-password.ts <아이디>");
  process.exit(1);
}
const password = randomBytes(9).toString("base64url");
const user = getDb()
  .prepare("UPDATE users SET password_hash = ? WHERE username = ? RETURNING id")
  .get(await hashPassword(password), username) as { id: string } | undefined;
if (!user) {
  console.error("그런 아이디가 없습니다.");
  process.exit(1);
}
getDb().prepare("DELETE FROM sessions WHERE user_id = ?").run(user.id);
console.log(`임시 비밀번호: ${password}`);
