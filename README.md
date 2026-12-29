# Gerbera

폴더처럼 중첩되는 일정마다 칸반 보드가 하나씩 있는 일정 관리 도구.

## 개념

- **일정** — 폴더 구조. 권한(관리자/멤버)은 상위에서 하위로 상속되고, 모든 일정에는 관리자가 한 명 이상 있다.
- **카드** — 작업 전 · 작업 중 · 작업 완료 · 공유 완료 · 삭제 요청. 만든 사람이 담당자로 바로 지정된다. 멤버는 삭제를 요청만 할 수 있고, 실제 삭제는 관리자만 한다. 삭제한 카드는 30일 동안 되돌릴 수 있다. 끝낸 카드는 한 번에 공유 완료로 넘기고, 공유 완료 화면에서 공유한 날·완료한 날·담당자별로 돌아본다. 사람을 들이는 것도 관리자만 할 수 있다. 이메일로 초대하거나(미가입자 포함), 공유 링크를 켜거나, 참여 요청을 승인한다. 공유 링크는 기본으로 꺼져 있다.
- **계정** — 이메일 하나에 계정 하나. 이메일과 비밀번호로 가입하거나 카카오로 가입한다. 카카오 계정은 계정에 붙는 로그인 수단이라, 이미 가입된 이메일로 카카오 로그인을 하면 그 계정에 비밀번호로 로그인해야 연결된다. 카카오로 가입한 계정은 비밀번호를 정하면 이메일로도 로그인할 수 있고, 설정에서 카카오를 연결하거나 끊을 수 있다(비밀번호가 있을 때만).
- **체크리스트 → 아이템** — 아이템은 백로그 카드로 추가할 수 있고, 그 뒤로 제목과 완료 여부가 양방향으로 연동된다. 한쪽을 지워도 다른 쪽은 남는다.

단축키: `N` 새 카드 · `⌘K` 찾기 · `⌘\` 사이드바 접기 · `Esc` 카드 닫기 · 카드에 초점을 두고 `Space` 로 들어 방향키로 이동

## 개발

Node 26 이상과 MySQL 8.0.16 이상이 필요하다.

```bash
docker run -d --name gerbera-mysql -p 3306:3306 -e MYSQL_ROOT_PASSWORD=local -e MYSQL_DATABASE=gerbera mysql:9.5

cat > .env.local <<'ENV'
MYSQL_HOST=127.0.0.1
MYSQL_USER=root
MYSQL_PASSWORD=local
MYSQL_DATABASE=gerbera
ENV

npm install
npm run dev        # http://localhost:3000, 테이블은 처음 접속할 때 만들어진다
```

`SMTP_HOST` 가 없으면 개발 서버는 메일을 보내는 대신 인증 번호와 링크를 터미널에 출력한다.

```bash
# 도메인 규칙·권한·인증 테스트. 모든 행을 지우므로 이름이 _test 로 끝나는 스키마에서만 실행된다.
docker exec gerbera-mysql mysql -plocal -e 'CREATE DATABASE gerbera_test'
MYSQL_PASSWORD=local npm test
npm run lint && npm run typecheck
```

| 경로 | 역할 |
| --- | --- |
| `lib/ops.ts` | 모든 변경(op)의 스키마 |
| `lib/apply.ts` | 상태 전이 규칙과 낙관적 갱신 (서버·클라이언트 공용) |
| `lib/server/store.ts` | 권한 검사, 조회, 변경 |
| `lib/server/auth.ts` | 가입·인증 번호·재설정·세션 |
| `lib/server/mail.ts` | 메일 문구와 발송 |
| `lib/server/db.ts` | MySQL 연결, 트랜잭션, 정리 작업 |
| `lib/server/schema.ts` | 마이그레이션 (뒤에 추가만 한다) |
| `lib/client/data.ts` | 조회, 쓰기 큐, 실시간 구독 |

## 환경 변수

| 이름 | 기본값 | 설명 |
| --- | --- | --- |
| `MYSQL_HOST` `MYSQL_USER` `MYSQL_PASSWORD` `MYSQL_DATABASE` | - | 필수. 연결은 항상 TLS 로 한다 |
| `MYSQL_PORT` | `3306` | |
| `APP_URL` | `http://localhost:3000` | 메일에 넣는 링크의 주소 |
| `SMTP_HOST` `SMTP_PORT` `SMTP_USER` `SMTP_PASSWORD` | 포트 `587` | 운영에서는 필수 |
| `MAIL_FROM` | `no-reply@klr.kr` | 보내는 주소 |
| `KAKAO_REST_API_KEY` | - | 있으면 카카오 로그인 버튼이 보인다 |
| `KAKAO_CLIENT_SECRET` | - | 카카오 앱에서 클라이언트 시크릿을 켜 두었다면 필수 |

카카오 앱에는 리다이렉트 URI `{APP_URL}/api/auth/kakao/callback` 을 등록하고, 동의 항목에서 닉네임과 카카오계정(이메일)을 켠다. 카카오가 확인한 이메일이 없으면 가입하지 않는다.

실시간 알림(SSE)과 시도 횟수 제한을 프로세스 메모리에 두므로 **복제본은 1개**로 둔다. 교체 배포 중 잠깐 두 개가 겹치는 것은 괜찮다.

## 배포

`develop` 은 검사만 하고, `main` 만 운영에 배포한다(dev 서버는 없다). GitHub Actions 가 검사 후 이미지를 GHCR 에 올리고(`prod-N`), gitops 저장소의 태그가 바뀌면 ArgoCD 가 배포한다.

DB 비밀번호와 SMTP 인증 정보는 각 네임스페이스의 Secret `gerbera-mysql`, `gerbera-smtp` 에서, 카카오 키는 `gerbera-kakao`(없어도 된다)에서 읽는다.
