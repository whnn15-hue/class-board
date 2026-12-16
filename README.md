# 우리 보드 (class-board)

학생, 교사 연수에서 함께 쓰는 실시간 게시판(패들렛 대체)입니다. 무료 서비스(Supabase, Netlify)만으로 운영해요.

설치: [docs/설치하기.md](docs/설치하기.md)

## 지금 설치된 곳

- 사이트: https://class-board-fawn.vercel.app (Vercel, GitHub main에 올리면 저절로 바뀌어요)
- Supabase 프로젝트: `qhralhkxtcgmwnwgknyf` (서울, ap-northeast-2)
- MCP 서버: `https://qhralhkxtcgmwnwgknyf.supabase.co/functions/v1/mcp?key=…` (키는 저장소에 없어요)

## 할 수 있는 것

- 레이아웃 6가지: 담벼락, 그리드, 스트림, 칸 나누기(섹션), 캔버스(자유 배치), 타임라인
- 글: 제목, 내용, 사진(자동으로 줄여서 올림), 링크, 유튜브, 카드 색
- 반응: 좋아요, 찬반, 별점 / 댓글
- 실시간: 누가 쓰면 모든 화면에 바로 떠요
- 참여: 로그인 없이 링크나 QR 코드로 들어와요. 내가 쓴 글만 고치고 지울 수 있어요
- 선생님: 승인 후 공개, 글쓰기 잠금, 섹션 관리, 글 옮기기(끌어다 놓기), 엑셀(CSV) 내보내기, 인쇄와 PDF
- 선생님 코드: 어느 컴퓨터에서든 코드를 넣으면 모든 보드를 관리
- Claude 연결(MCP): Claude에게 말로 보드 만들기, 글 올리기, 요약, 승인, 댓글
- 체험 모드: `web/config.js`를 비워 두면 서버 없이 이 브라우저에서만 돌아가요

## 구성

| 폴더 | 내용 |
| --- | --- |
| `web/` | 화면 (빌드 없이 그대로 올리는 정적 사이트) |
| `supabase/migrations/` | 데이터베이스 설계와 권한 (표는 잠그고 함수로만 읽고 써요) |
| `supabase/functions/mcp/` | Claude용 MCP 서버 (Supabase Edge Function) |
| `docs/` | 설치 안내 |

## 비밀 정보

- `web/config.js`에는 공개해도 되는 anon 키만 넣어요.
- `MCP_TOKEN`, service_role 키, 선생님 코드는 저장소에 올리지 않아요.
