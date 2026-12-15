# Vercel + Neon 테스트 배포

테스트 프로젝트에서 모임을 만들고 Rust 계산 결과까지 확인하는 절차다. GitHub 저장소 루트의 `vercel.json`은 웹에만 공개 경로를 부여한다. Next.js에서 NestJS로, NestJS에서 Rust Solver로 연결할 때는 Vercel Services의 내부 연결을 사용한다. Neon Free의 PostgreSQL 주소는 인터넷을 통해 연결되며 DB 연결 문자열은 서버 환경에 둔다. [Vercel Services](https://vercel.com/docs/services) · [Neon 요금제](https://neon.com/docs/introduction/plans)

## 테스트 DB 만들기

1. Neon에서 **Free** 조직에 테스트 전용 프로젝트를 만든다. 새 프로젝트의 **Connect**에서 **Pooling**을 끄고 직접 연결 문자열을 준비한다. 서비스 동작에 사용할 연결 문자열은 Pooling을 켜서 따로 준비한다. 두 문자열 모두 콘솔에서 제공한 TLS 설정을 유지한다.
2. PowerShell에서 아래 명령을 실행한다. `Read-Host`가 나타나면 방금 만든 테스트 DB의 직접 연결 문자열을 붙여넣는다. 문자열은 화면에 표시되지 않는다.

```powershell
Push-Location services/server
$previousDatabaseUrl = $env:DATABASE_URL
$previousNodeEnv = $env:NODE_ENV
$migrationConnection = Read-Host 'Neon 테스트 DB 직접 연결 문자열' -AsSecureString
try {
  $env:DATABASE_URL = [System.Net.NetworkCredential]::new('', $migrationConnection).Password
  $env:NODE_ENV = 'production'
  pnpm migration:run
  if ($LASTEXITCODE -ne 0) { throw '테스트 DB 마이그레이션 실패' }
} finally {
  $env:DATABASE_URL = $previousDatabaseUrl
  $env:NODE_ENV = $previousNodeEnv
  $migrationConnection.Dispose()
  Pop-Location
}
```

## Vercel 테스트 프로젝트 만들기

1. 저장소 루트에서 `pnpm dlx vercel login`으로 로그인하고 `pnpm dlx vercel link`로 **Hobby** 워크스페이스의 새 테스트 프로젝트를 연결한다. **Root Directory**는 저장소 루트이고 **Framework Preset**은 **Services**다. Vercel Services와 Queues는 베타 기능이다. [서비스 설정](https://vercel.com/kb/guide/vercel-services) · [큐 설정](https://vercel.com/docs/queues/quickstart)
2. **Settings → Environment Variables**에서 아래 값을 설정한다. Vercel의 자동 시스템 변수 노출을 켠다. 프로젝트의 첫 배포는 Vercel에서 Production으로 분류될 수 있으므로, 테스트 프로젝트에서만 Production과 Preview에 같은 **테스트용** 값을 적용한다. [Vercel 첫 배포 동작](https://vercel.com/docs/deployments/environments#first-deployment)

| 변수 | 값 |
| --- | --- |
| `DATABASE_URL` | 새 Neon 테스트 DB의 풀링 연결 문자열 |
| `API_PROXY_SHARED_SECRET` | 32바이트를 16진수로 표현한 64자리 난수. PowerShell에서 `Set-Clipboard -Value (node -p "require('node:crypto').randomBytes(32).toString('hex')")`로 복사하고 Vercel에만 붙여넣는다. |
| `NEXT_PUBLIC_API_BASE_URL` | `/` |
| `PORT` | `4000`. Rust 이미지가 이미 사용하는 HTTP 포트에 Vercel 컨테이너를 연결한다. |
| `SOLVER_RESPONSE_TIMEOUT_MS` | `10000`. 첫 계산의 콜드 스타트를 포함할 여유를 둔다. |

`MEETPOINT_API_URL`과 `SOLVER_BASE_URL`은 Vercel의 내부 서비스 연결이 주입한다. 기본 `CLIENT_ORIGIN`은 해당 배포의 `VERCEL_URL`로 정해진다. 처음 테스트할 때는 Vercel 배포 화면에 표시된 **개별 배포 주소**를 사용한다. 고정 주소로 테스트하려면 `CLIENT_ORIGIN`에 그 HTTPS 출처를 추가하고 다시 배포한다. [컨테이너 포트 설정](https://vercel.com/kb/guide/docker) · [Vercel 시스템 변수](https://vercel.com/docs/environment-variables/system-environment-variables)

3. 저장소 루트에서 `pnpm dlx vercel deploy`로 현재 작업 사본을 테스트 프로젝트에 배포한다. 테스트 데이터와 무료 플랜 설정을 확인한 뒤 진행한다. [Vercel CLI 배포](https://vercel.com/docs/projects/deploy-from-cli)

## 공유 전 확인

테스트 데이터로 방을 만든다. 별도 브라우저 세션 두 곳에서 참여해 후보 두 개에 응답하고, 방장이 계산을 요청한다. 화면에서 계산이 완료되는지 확인하고 새로고침 후에도 결과가 보이는지 확인한다. Vercel 배포 또는 큐 로그에서 같은 계산의 요청과 처리를 확인한다.

로컬 통합 테스트는 큐 전송 실패 시 PostgreSQL 롤백과 동일 작업 재수신을 검증한다. 실제 Vercel 배포에서는 플랫폼이 처리 함수를 실행하는지, Rust와 Neon 연결이 정상인지 별도로 확인한다. 현재 요청 제한은 프로세스별 메모리에 저장되므로, 이 구성을 여러 인스턴스가 처리하는 공개 운영에 쓰려면 공유 제한 저장소가 필요하다.
