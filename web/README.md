# RoomFit Web

RoomFit Web은 방을 고르고, 추천받은 배치를 3D 작업실에서 직접 고친 뒤 확정하는 React 애플리케이션입니다.

## 사용자 흐름

| 주소 | 화면 |
|---|---|
| `/` | 홈 |
| `/rooms` | 방 선택 (스캔한 방, 샘플, 직접 만들기) |
| `/workspace` | 작업실 (추천, 가구 추가·이동·회전, 검증) |
| `/layout-confirm` | 최종 확정과 쇼핑 리스트 |
| `/workspace-demo` | 서버 없이 보는 작업실 데모 |

예전 주소(`/manage-furniture`, `/preference`, `/reference-image`, `/recommendation`, `/editor`)는 `/workspace`로 연결됩니다.

## 주요 기능

- 스캔한 방, 샘플, 직접 만든 방을 구분해 선택
- 스타일·색상·필요한 가구를 정해 추천을 받고, 같은 조건으로 다른 추천 보기 (브라우저에서 계산)
- 작업실에서 가구 추가, 이동, 회전, 삭제, 되돌리기
- 충돌, 방 범위, 문·창문 앞 공간, 이동 동선을 검사해 문제를 표시
- 편집본을 서버에 저장하고, 다른 곳에서 먼저 저장한 배치가 있으면 고를 수 있게 안내

## 기술 스택

| 영역 | 사용 기술 |
|---|---|
| UI | React 19, TypeScript |
| Build | Vite 8 |
| Styling | Tailwind CSS 4 |
| 3D | Three.js, React Three Fiber, Drei |
| Routing | React Router |
| HTTP | Axios |
| Test | Vitest |

## 시작하기

Node.js의 현재 LTS 버전을 권장합니다.

```bash
npm install
npm run dev
```

개발 서버가 출력하는 주소(기본값 `http://localhost:5173`)를 브라우저에서 엽니다.

### Backend 주소 설정

기본 Backend 주소는 배포 API(`https://roomfit-khu.kro.kr`)입니다. 로컬 Backend를 사용할 때는 `web/` 폴더에 `.env.local`을 만들고 다음을 설정합니다.

```dotenv
VITE_API_BASE_URL=http://localhost:8080
```

`VITE_`로 시작하는 값은 브라우저 번들에 포함됩니다. API 키나 DB 자격 증명 같은 secret은 이 파일에 넣지 마세요.

### 휴대폰에서 확인하기

Mac과 휴대폰을 같은 Wi-Fi에 연결하고, 터미널 두 개에서 각각 실행합니다. Backend에는 Java 21이 필요합니다.

```bash
cd backend && ./gradlew bootRun
```

```bash
cd web && npm install && npm run dev:phone
```

웹 터미널에 나오는 `Network` 주소(예: `http://192.168.0.10:5173`)를 휴대폰 브라우저에서 엽니다. 이 실행 방식은 `.env.local` 설정과 관계없이 `/api` 요청을 같은 Mac의 8080번 Backend로 보내므로 운영 서버의 데이터를 바꾸지 않습니다.

- 주소가 열리지 않으면 Mac 방화벽에서 `node`의 연결을 허용했는지, 두 기기가 서로 접속할 수 있는 Wi-Fi인지 확인하세요. 학교나 카페 Wi-Fi는 기기끼리의 연결을 막는 경우가 있습니다.
- iPhone으로 실제 방을 스캔해 확인하려면 [앱 README](../app/README.md#실제-스캔을-로컬에서-확인하기)를 이어서 따라 하세요.

## 검증 명령

```bash
npm run test:run
npm run lint
npm run build
```

개발 중 테스트를 계속 실행하려면 `npm test`를 사용합니다.

## Backend 연동 계약

이 앱은 RoomFit Backend의 방, 작업실 저장, 디자인 상담, 상품, 기기 연결 API를 사용합니다. 레이아웃 조회·수정·확정 API는 예전 편집 화면에서 확정하지 않은 배치가 브라우저에 남아 있을 때만 사용합니다.

연동 상세는 [`backend/docs/frontend-api-integration.md`](../backend/docs/frontend-api-integration.md)를 참조하세요.

## 가구 카탈로그 동기화

Backend 목업 카탈로그를 기준으로 프런트엔드 데이터를 생성해야 할 때 사용합니다.

```bash
npm run catalog:generate
```

이 명령은 기본적으로 인접한 `../backend` 경로를 사용합니다. 별도 위치에서 실행한다면 스크립트 인자를 조정하세요.
