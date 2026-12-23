# 계약 API v2

기본 경로는 `/api/v2`입니다. 사용자별 접근 키는 `Authorization: Bearer <키>`로 전달합니다. 작성 자동화에는 전용 작성자 키를 발급하고 외부 브라우저 번들에 포함하지 마세요. 사용자 토큰에서 공간을 결정하므로 요청 본문에 조직 번호를 넣지 않습니다. 업로드는 application/pdf 바이너리, 일반 POST는 application/json, 일반 GET은 본문이 없습니다. 응답은 JSON 또는 PDF입니다.

## 서버 측 예시

Node.js에서 `SIGNKIT_KEY`에 작성자 키를, `SIGNKIT_URL`에 서버 원점을 지정하세요. 아래 코드는 로컬 파일을 올려 두 명이 순서대로 서명하는 요청을 만듭니다. 예시 좌표는 첫 페이지 기준입니다. 실제 원본에서 빈 공간을 먼저 확인하세요. 연동 서비스를 연결했다면 요청 생성으로 알림이 나갈 수 있습니다.

```js
import {readFile} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'

async function call(path, data) {
  const binary = Buffer.isBuffer(data)
  const response = await fetch(process.env.SIGNKIT_URL + '/api/v2/' + path, {
    method: data === undefined ? 'GET' : 'POST',
    headers: {
      Authorization: 'Bearer ' + process.env.SIGNKIT_KEY,
      'Content-Type': binary ? 'application/pdf' : 'application/json'
    },
    body: binary ? data : JSON.stringify(data),
    redirect: 'error'
  })
  const result = await response.json()
  if (!response.ok) throw Error(result.error)
  return result
}

const asset = await call('assets', await readFile('./sample.pdf'))
const template = await call('templates', {
  title: '인수 확인', asset: asset.id, count: 2,
  fields: [0, 1].map(person => ({
    id: randomUUID(), page: 0, person, type: 'signature', label: '확인 서명',
    x: 0.12 + 0.45 * person, y: 0.75, w: 0.22, h: 0.08
  }))
})
const payload = {
  key: randomUUID(), title: '인수 확인', form: template.id,
  days: 7, mode: 'sequential',
  groups: [[{name:'한예시'}, {name:'윤가상'}]]
}
// 전송하기 전에 payload를 저장하고 통신 장애 시 그대로 다시 사용하세요.
const [item] = await call('requests', payload)
const detail = await call('requests/' + item.id)
// detail.people[i].url이 있는 참여자에게만 해당 링크를 개별 전달하세요.
console.log(detail.id, detail.status)
```

페이지와 참여자 번호는 0부터 시작합니다. x, y는 왼쪽 위를 원점으로 하는 페이지 너비·높이의 비율이며 w, h는 각 방향의 크기 비율입니다. 입력란은 겹치면 안 됩니다. type 값은 signature, stamp, text, date, check 중 하나입니다. 각 참여자에게 서명 또는 도장이 필요합니다. 저장한 템플릿은 수정하지 않고 새 ID로 복제해 사용합니다.

각 groups 원소는 독립된 문서입니다. 1인용 예시는 `[[{"name":"가상 A"}],[{"name":"가상 B"}]]`입니다. 선택 사항인 phone에는 숫자만 있는 국내 휴대전화 번호를 지정합니다. 코드 확인을 요구할 때만 입력하세요. mode는 sequential 또는 parallel입니다. 같은 공간에서 같은 생성 키와 같은 본문을 다시 보내면 기존 요청의 현재 상태를 반환합니다. 같은 키의 다른 본문과 동일한 참여자 그룹의 중복을 거부합니다.

## 사용자 경로

| 메서드와 경로 | 요청 및 결과 |
|---|---|
| GET dashboard 또는 dashboard/0 | 현재 공간과 역할, 최신 템플릿·공개 접수·멤버 목록, 30건씩 문서 요약. 목록은 역할에 따라 달라집니다. |
| POST spaces | 기본 운영자 전용. space와 name을 보내 새 공간 및 최초 소유자 키 발급 |
| POST members | 소유자 전용. name, role(owner/editor/viewer), days(1~365). key는 한 번만 표시 |
| POST members/{id}/revoke | 소유자가 다른 멤버의 키를 해지. 빈 JSON 객체 사용 |
| POST assets 또는 sample | 원본 바이너리 업로드 또는 빈 객체로 자체 예시 생성. id, sha256, previewHash, pages 반환 |
| GET assets/{id} 또는 assets/{id}/original | 정규화된 JPEG 페이지와 해시 또는 원본 PDF |
| POST templates | title, asset, count, fields로 템플릿 등록 |
| POST requests | 위 예시 참조. 1~100개 문서 생성 |
| GET requests/{id} | 상태, 참여자, 기한, 입력란, 해시와 감사기록. 현재 차례의 개인 링크는 작성 권한이 있을 때만 제공 |
| POST requests/{id} | action이 cancel이면 reason, resend이면 person과 새 UUID key, retry이면 추가 항목 없이 완료본 재보관 |
| GET requests/{id}/pdf 또는 requests/{id}/verify | 완료본 또는 서버에서 원본·미리보기·감사기록·완료본을 검증한 결과 |
| POST campaigns | 1인용 form, key(UUID), days, limit(1~500)으로 공개 접수 URL 생성 |
| POST campaigns/{id}/close | 빈 객체로 신규 접수 종료. 기존 개인 문서는 별도로 취소 가능 |

계약 상태는 pending, completed, declined, canceled, expired입니다. 보관 상태는 waiting, processing, ready, failed로 구분됩니다. 서명이 끝나도 보관이 실패하면 재시도하세요. 만료는 조회 때 판정합니다. 상태 업데이트에 웹훅만 의존하지 마세요.

## 비회원 경로

공유 링크 `/join#...`와 개인 링크 `/s#...`의 URL 조각은 서로 다른 Bearer 키입니다. 사용자의 API 키와 함께 전송하지 않습니다. 개인 링크 호출은 탭마다 생성한 UUID를 `X-Sign-Session`으로 함께 보냅니다. URL 조각, 키, 개인 정보는 기록하지 마세요.

- GET join으로 공개 접수의 제목과 기한을 확인합니다. POST join은 key(UUID)와 name을 받아 해당 개인 문서의 url을 반환합니다.
- GET sign은 현재 요청의 digest, 본인에게 배정된 fields, pages와 인증 여부를 반환합니다. 문자 인증 전에는 페이지와 입력란이 비어 있습니다.
- POST sign은 조회한 digest와 action을 요구합니다. code로 인증번호 요청, verify와 code(문자열)로 확인, decline과 reason으로 거절합니다. 코드 확인은 같은 세션에서 30분간 유효합니다.
- 서명은 action이 sign이고 agree가 true이며 values에 본인에게 할당된 모든 필드 ID를 키로 지정해야 합니다. 이미지는 PNG 데이터 URL, 날짜는 YYYY-MM-DD, 체크는 yes, 텍스트는 60자 이내입니다. 동의 전에 문서와 입력 내용을 반드시 표시하세요.
- GET sign/pdf로 기한 안에 최종 PDF를 받습니다. 인증을 사용한 참여자는 만료 시 다시 코드를 확인합니다.

오류 응답은 error 문자열을 포함합니다. 400은 형식 오류, 401·403은 접근 제한, 404는 없는 항목, 409는 상태 충돌이나 검증 실패, 410은 만료·접수 종료, 413·415는 용량·형식 제한, 429는 요청량 제한입니다.

## 외부 연동

- EVENT_URL은 참여자 정보와 개인 링크를 제외한 id, space, document, at(밀리초), event를 받습니다. 예를 들어 요청 생성, 열람, 서명, 서명 완료, PDF 보관, 거절, 취소가 전달됩니다.
- NOTIFY_URL은 현재 차례의 초대나 재발급을 처리합니다. 위 공통 항목에 person(0부터 시작), url과 설정한 경우 phone을 추가합니다. 수신기는 계약과 참여자 번호를 자체 연락처에 연결합니다. SMS_URL은 요청 알림과 별도로 인증번호만 처리합니다. [문자·보관 설정](operations.md)을 확인하세요.
- 각 URL은 설정된 HTTPS 주소로 JSON POST를 받습니다. 수신기는 원본 바이트와 헤더 X-SignKit-Time을 이용해 `HMAC-SHA256(secret, time + "." + rawBody)`의 16진수 결과를 X-SignKit-Signature와 고정 시간 비교하고, 오래된 시각을 거부하고, Idempotency-Key인 이벤트 ID로 중복을 차단하세요. 처리 성공 시 2xx를 반환합니다.
- 서버는 로컬 DB에 보류 건을 암호화하고 5초마다 확인합니다. 실패 시 간격을 늘리며 최대 6번 시도합니다. 최종 실패 시 식별자를 경고에 남기고 대기열에서 제거합니다. 전송은 중복되거나 순서가 바뀔 수 있습니다. 중단된 요청의 초대는 발송 전에 재확인합니다. 서명 링크는 수신자에게만 전달하고 알림 수신 서버를 신뢰할 수 있는 환경에서 운영하세요.
- 어댑터 구현은 [알림 및 이벤트](../server/contracts/delivery.ts), [문자와 저장소](../server/providers.ts)를 참고하세요. 데모는 외부 연결을 사용하지 않습니다.
