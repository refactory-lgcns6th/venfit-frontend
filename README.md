# venfit-frontend

벤핏(Ven:Fit)의 웹 화면(React, Vite, TypeScript). 개발 규칙은 [`AGENTS.md`](AGENTS.md)에 있음.

벤핏은 구매요청부터 업체 추천, 견적 비교, ERP 전송까지를 채팅으로 이어 주는 구매 업무 AI 서비스임. ERP 등록, 메일 발송, 업체 선정은 사람이 화면에서 확인하고 눌러야 실행됨.

## 업무 흐름

| 순서 | 누가 | 화면에서 하는 일 |
|---|---|---|
| 1 | 요청자 | 필요한 품목을 채팅으로 말하고, 초안을 확인해 ERP에 등록함 |
| 2 | 구매 담당자 | 추천 업체와 이유를 보고 견적을 요청할 업체를 고름 |
| 3 | 구매 담당자 | 견적요청 메일을 확인하고 승인하면 발송됨 |
| 4 | 구매 담당자 | 업체 회신에서 읽은 견적 값을 원문 위치와 함께 확인함 |
| 5 | 구매 담당자 | 견적을 비교해 업체를 선정하고 ERP로 보낸 뒤 접수 결과를 확인함 |

## 주요 화면

| | |
|---|---|
| 구매요청 초안과 ERP 등록<br><img src="docs/images/02-purchase-request.webp" width="420" alt="채팅으로 만든 구매요청이 ERP에 등록된 화면"> | 업체 추천<br><img src="docs/images/04-recommendation.webp" width="420" alt="추천 업체 2곳의 순위와 추천 이유"> |
| 견적요청 메일 승인<br><img src="docs/images/05-rfq-mail.webp" width="420" alt="승인하기 전의 견적요청 메일"> | 회신에서 읽은 견적<br><img src="docs/images/06-quote.webp" width="420" alt="견적 값과 견적서 안의 위치"> |
| 견적 비교<br><img src="docs/images/07-comparison.webp" width="420" alt="업체 2곳의 금액과 입고일 비교표"> | 업체 선정과 ERP 접수 결과<br><img src="docs/images/08-erp-transfer.webp" width="420" alt="선정한 업체와 ERP 접수번호"> |

캡처의 회사, 업체, 금액은 모두 가상 자료이고, AI 답변은 시험용으로 정해 둔 값임.

## 확인한 범위

2027-01-01에 노트북 통합 환경에서 로그인부터 ERP 접수 결과까지 화면으로 한 번 완주함. 단계별 결과와 쓴 커밋은 [확인 기록](https://github.com/refactory-lgcns6th/venfit-frontend/issues/283)에 있음.

- 실제로 확인함: 로그인과 세션, 구매요청 ERP 등록, 메일 승인과 발송(시험용 메일 서버), 견적 비교, 업체 선정, ERP 전송(시연 ERP)
- 가짜로 대신함: AI 모델 답변, 업체 자료, 업체 회신과 견적서, PDF 변환

## 남은 한계

- 구매 담당자의 채팅 질문은 에이전트가 아직 지원하지 않음. 업무는 화면의 버튼으로 진행함
- 품목 후보 보내기, 메일 초안용 도구 API, 회신 종류 판단 호출, ERP로 보낼 목록 준비는 에이전트나 백엔드에 아직 없어 확인할 때 손으로 대신함
- 실제 AI 모델의 답변 품질, 속도, 비용과 클러스터 배포는 확인하지 않음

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
