# Gerbera

폴더처럼 중첩되는 일정마다 칸반 보드가 하나씩 있는 일정 관리 도구.

## 개념

- **일정** — 폴더 구조. 권한(관리자/멤버)은 상위에서 하위로 상속되고, 모든 일정에는 관리자가 한 명 이상 있다.
- **카드** — 작업 전 · 작업 중 · 작업 완료 · 삭제 요청. 만든 사람이 담당자로 바로 지정된다. 멤버는 삭제를 요청만 할 수 있고, 실제 삭제는 관리자만 한다.
- **체크리스트 → 아이템** — 아이템은 백로그 카드로 추가할 수 있고, 그 뒤로 제목과 완료 여부가 양방향으로 연동된다. 한쪽을 지워도 다른 쪽은 남는다.

단축키: `N` 새 카드 · `⌘K` 찾기 · `⌘\` 사이드바 접기 · `Esc` 카드 닫기 · 카드에 초점을 두고 `Space` 로 들어 방향키로 이동

## 개발

Node 26 이상이 필요하다 (내장 `node:sqlite` 와 TypeScript 실행을 사용).

```bash
npm install
npm run dev        # http://localhost:3000, DB 는 ./data 에 생성
npm test           # 도메인 규칙·권한 테스트
npm run lint && npm run typecheck
```

| 경로 | 역할 |
| --- | --- |
| `lib/ops.ts` | 모든 변경(op)의 스키마 |
| `lib/apply.ts` | 상태 전이 규칙과 낙관적 갱신 (서버·클라이언트 공용) |
| `lib/server/store.ts` | 권한 검사, 조회, 변경 |
| `lib/server/db.ts` | SQLite 연결과 마이그레이션 |
| `lib/client/data.ts` | 조회, 쓰기 큐, 실시간 구독 |

## 환경 변수

| 이름 | 기본값 | 설명 |
| --- | --- | --- |
| `DATA_DIR` | `./data` | SQLite 파일 위치 |
| `SQLITE_NOLOCK` | - | `1` 이면 파일 락을 끈다. 프로세스가 하나뿐인 NFS 환경 전용 |

SQLite 와 메모리 이벤트 버스를 쓰므로 **복제본은 항상 1개**여야 한다.

## 배포

`develop` → dev, `main` → prod. GitHub Actions 가 검사 후 이미지를 GHCR 에 올리고(`dev-N`, `prod-N`), gitops 저장소의 태그가 바뀌면 ArgoCD 가 배포한다.

비밀번호 초기화: `kubectl -n gerbera exec deploy/gerbera -- node scripts/reset-password.ts <아이디>`
