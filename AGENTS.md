# MeetPoint 개발 지침

이 문서는 저장소 전체에 적용한다. 하위 경로에 AGENTS.md가 있으면 해당 경로에서는 더 구체적인 지침을 우선한다.

홈, 모임 방, 활동 콘텐츠를 변경할 때는 [MeetPoint 확장 기획](docs/12-product-expansion.md)에서 제품 방향과 현재 진행 단계를 확인한다.

## 기본 원칙

- 변경 대상과 동작에 직접 영향을 받는 코드를 먼저 확인한다. API 계약, 결정 문서, 테스트 설정은 변경의 동작이나 검증 기준을 판단하는 데 필요한 범위에서 읽는다.
- 사용자가 요청한 범위만 변경하고, 관련 없는 리팩터링이나 파일 이동을 함께 하지 않는다.
- 구현을 좌우하는 가정을 밝힌다. 해석에 따라 구현이 달라지면 먼저 확인하고, 작은 불확실성은 보수적으로 판단해 결과에 명시한다.
- 기존 스타일을 따르고 필요한 만큼만 구현한다. 불필요한 추상화·설정을 추가하지 않고, 이번 변경으로 쓰이지 않게 된 코드를 정리한다.
- 여러 단계의 작업은 단계별 검증 기준을 정한다. 버그는 가능하면 수정 전 재현하고, 리팩터링은 전후 동작을 비교한다.
- 실제 API 응답과 기존 테스트를 기준으로 구현한다. 계약과 코드가 다르면 임의로 추측하지 말고 차이와 최소 수정안을 보고한다.
- 운영 코드와 테스트 코드를 구분한다. 테스트를 위해 운영 테이블, 운영 데이터, 환경 설정을 임시로 훼손하지 않는다.
- 기존 `.env`는 필요한 경우 확인하고, 요청한 범위에서만 변경한다. 파일 원문과 비밀 값은 화면·로그·테스트 출력에 노출하거나 커밋하지 않는다.
- `.env.example`은 매 작업마다 만들지 않는다. 사용자가 요청하거나 새 환경 재구성에 필요한 설정 예시가 생긴 경우에만 추가·갱신하며, 기존 예시가 있으면 재사용한다. 예시에는 변수 이름과 안전한 값만 기록한다.

## 프로젝트 경계

```text
client/          Next.js 웹 클라이언트
services/server/ NestJS REST API, 도메인 로직, PostgreSQL 접근
services/solver/ Rust 계산 HTTP 서비스
infra/           Docker Compose와 실행 환경 설정
docs/            제품·도메인·API·아키텍처 문서
```

- 브라우저는 NestJS API만 호출한다. DB와 Solver를 client에서 직접 호출하지 않는다.
- Room, Participant, Candidate, ScoreResult, Decision의 원본 상태와 트랜잭션은 server가 소유한다.
- Solver는 계산에 집중하고 인증, DB 상태 변경, 최종 결정 권한을 갖지 않는다.
- OpenAI 연동이 추가되더라도 client가 직접 호출하지 않고 server를 통해 호출한다.

## Frontend: FSD 구조

- `app/**/page.tsx`와 `layout.tsx`는 라우팅과 조합을 담당하고, 복잡한 상태·검증·API 호출을 직접 갖지 않게 한다.
- `features/<feature-name>`에는 `create-room`, `copy-room-code`처럼 사용자의 목적을 기준으로 코드를 둔다.
- `entities/<entity-name>`에는 Room/Participant의 타입, 표시 모델, 도메인 관련 UI를 둔다.
- `widgets/<widget-name>`에는 생성 폼, 대기 화면처럼 여러 feature/entity를 묶은 화면 블록을 둔다.
- 공통 API 호출은 `shared/api` 또는 해당 feature의 API 모듈에 둔다. 화면 컴포넌트에서 `fetch`를 반복하지 않는다.
- 의존 방향은 `app → widgets → features → entities → shared`를 기본으로 한다. 하위 계층이 상위 계층을 import하지 않는다.
- 같은 계층의 slice끼리 내부 파일을 직접 import하지 말고, 필요한 경우 각 slice의 공개 `index.ts`를 사용한다.
- 전역 상태는 필요한 경우에만 사용한다. Room token처럼 브라우저 전용 값은 서버 렌더링 시점에 접근하지 않는다.
- `NEXT_PUBLIC_` 환경 변수에는 브라우저에 공개되어도 되는 값만 둔다. 현재 Next.js client가 자동으로 읽는 환경 파일은 `client` 디렉터리 기준이다.
- 새 UI는 기존 Tailwind 및 client 스타일 방식과 모바일 화면을 함께 고려한다.

## Backend: feature-first modular monolith

- 작은 기능은 현재의 `src/rooms`, `src/participants`처럼 feature 폴더 안에 유지한다. 기능이 커질 때만 `presentation`, `application`, `domain`, `infrastructure`로 세분화한다.
- Controller는 HTTP 입력·인증·응답 매핑만 담당한다.
- Service/application은 유스케이스와 트랜잭션 경계를 담당한다.
- Domain은 외부 프레임워크에 덜 의존하는 규칙과 상태 전이를 담당한다.
- TypeORM entity/repository, HTTP client, Solver/OpenAI adapter는 infrastructure 경계에 둔다.
- `common`에는 정말 여러 기능에서 공유하는 코드만 둔다. 특정 Room 규칙을 `common`에 넣지 않는다.
- Room 생성과 Participant 생성처럼 원자성이 필요한 변경은 하나의 명확한 트랜잭션 경계에서 처리하고 rollback을 테스트한다.
- DTO validation, 인증 실패, 공개 응답 필드와 민감 필드 분리를 테스트로 고정한다.
- migration은 `services/server/src/database/migrations`에 추가하고 `synchronize`로 스키마를 변경하지 않는다.

## Solver와 인프라

- `services/solver`는 Rust/Cargo 표준 구조를 따르고, HTTP 입력·출력 schema와 계산 순수성을 분리한다.
- Solver가 DB나 사용자 인증을 직접 소유하지 않도록 한다. 필요한 데이터는 server가 검증한 입력 snapshot으로 전달한다.
- `infra/docker-compose.yml`은 로컬 의존 서비스의 진입점으로 유지한다. 컨테이너 간 연결에는 서비스 DNS를, 브라우저가 호출하는 URL에는 공개 가능한 client 환경 변수를 사용한다.
- 인프라 설정은 코드로 재현 가능하게 작성하고 healthcheck, 명시적 포트, named volume 등 기존 방식을 유지한다.
- 환경별 설정은 개발·테스트·운영을 분리한다. 비밀 값은 Git에서 제외한 환경별 `.env` 또는 배포 환경 주입으로 관리하고 저장소에 넣지 않는다. Secret Manager는 실제 필요나 사용자 요청이 있을 때만 도입한다.
- 새 인프라를 도입할 때는 먼저 현재 Docker Compose와 실행 스크립트로 충분한지 확인하고, Kubernetes나 Terraform 같은 도구를 필요 이상으로 추가하지 않는다.

## 문서와 API 계약

- API 변경 전 `docs/04-api-contract.md`와 해당 controller/e2e 테스트를 함께 확인한다.
- 계약 문서, DTO, 실제 응답, client 타입이 서로 다르면 어느 것이 기준인지 확인하고 최소 범위로 정렬한다.
- 기능을 추가하면 필요한 경우 결정 문서나 실행 방법을 갱신하되, 코드와 무관한 문서 변경은 섞지 않는다.

## 검증 기본값

- 바뀐 동작을 검증하는 검사부터 실행한다. CI가 해당 동작을 별도 빌드나 통합 테스트로 검증하면 그 경로를 우선한다. 순수 문서 변경은 문서 내용과 변경된 링크를 확인한다.
- 실행한 핵심 검사와 결과를 보고한다. 결과 판단에 필요한 검사를 실행하지 못했으면 이유와 남은 위험을 밝힌다. 아래 명령은 각 패키지 디렉터리에서 실행한다.

```text
client:          pnpm lint, pnpm build
services/server: pnpm lint, pnpm test, pnpm test:e2e, pnpm build
services/solver: cargo fmt --check, cargo check, cargo test
```

DB나 외부 서비스가 필요한 검증은 실행 전 의존성 상태를 확인하고, 테스트 데이터는 식별 가능한 임시 데이터로 제한하며 기존 개발 데이터는 삭제하지 않는다.

## Git 커밋 추천 형식

사용자가 커밋 추천을 요청하면 아래 형식을 그대로 사용한다. `{역할}` 중 변경 범위를 가장 잘 설명하는 값으로 쓴다.

```text
{역할}: 구현 기능 설명 (1줄)

- 세부 구현 기능 설명 (1줄)
- 세부 구현 기능 설명 (1줄)
- ...(계속 작성)

{역할}
- feat: 새로운 기능 구현
- chore: 코드 실행과 상관없는 코드 작성
- style: 스타일 변경
- docs: 주석 및 문서 작성
- remove: 파일 삭제
- refactor: 코드 리팩토링
```

- 제목은 한 줄로 쓰고, 본문은 실제 변경 사항만 항목별로 쓴다.
- 한 커밋에 역할과 성격이 섞이면 커밋을 나누는 것을 우선 추천한다.
- 브랜치 조작, `git add`, `commit`, `push`는 사용자가 명시적으로 요청한 경우에만 실행한다.
