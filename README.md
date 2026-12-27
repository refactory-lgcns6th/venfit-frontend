# venfit-frontend

벤핏 웹 화면(React, Vite, TypeScript). 개발 규칙은 [`AGENTS.md`](AGENTS.md)에 있음.

## 로컬에서 실행하기

Node 24 이상이 필요함.

```sh
npm ci
npm run dev   # http://localhost:5173
```

`/api` 요청은 `http://localhost:8080`의 백엔드로 전달됨. 다른 주소는 환경 변수 `BACKEND_URL`로 바꿈. 백엔드 없이 볼 때는 다른 터미널에서 `npm run mock`을 켬(고를 수 있는 값은 `mock/server.ts` 맨 위). 백엔드 실행 방법은 venfit-backend의 README에 있음.

## 이미지

nginx가 정적 파일만 내줌. 클러스터에서 지킬 조건은 venfit-deploy의 `apps/frontend/README.md`에 있음.

```sh
docker build -t venfit-frontend .
bash .github/tests/image.sh venfit-frontend   # 클러스터와 같은 조건으로 띄워 확인
```
