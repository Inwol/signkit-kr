# 선택형 교육용 연동 API

이 경로는 ENABLE_LEGACY=true일 때 활성화됩니다. 범용 계약의 [v2 API](contracts.md)는 별도 키와 문서 구조를 사용합니다.

클라이언트는 기관의 서버에서 관리자 API를 호출합니다. 서명자에게는 발급받은 개별 링크만 전달하세요. 한 요청은 한 사람과 하나의 서류 묶음에 대응합니다.

모든 요청은 `Authorization: Bearer <키>`를 사용합니다. POST 본문은 `application/json`입니다. PDF 외의 응답은 JSON이며 오류 형식은 `{"error":"메시지"}`입니다. 잘못된 입력은 400, 인증 실패는 401 또는 403, 없는 요청은 404, 처리 순서·버전 충돌은 409, 종료된 링크는 410, 호출 제한은 429를 사용합니다.

## 수강 등록과 연결하기

다음은 Node.js로 구현한 서버 측 예시입니다. 로그인한 사용자의 등록번호, 이름과 전화번호는 호스트에서 확인한 값을 사용하세요.

```js
const result = await fetch(process.env.PUBLIC_ORIGIN + '/api/admin/enrollments', {
  method: 'POST',
  headers: {
    Authorization: 'Bearer ' + process.env.ADMIN_TOKEN,
    'Content-Type': 'application/json'
  },
  body: JSON.stringify({
    externalId: 'demo-enrollment-1',
    active: true,
    days: 7,
    profile: {
      name: '한예시',
      phone: '01000000000',
      courseId: 'DEMO',
      courseName: '기초 디자인',
      courseRound: '2',
      courseStart: '2030-01-02',
      courseEnd: '2030-02-01'
    }
  })
})
if (!result.ok) throw new Error('서명 요청 확인 실패')
const { required, request } = await result.json()
const signingUrl = required && request?.status === 'pending' ? request.url : null
```

- `externalId`에는 개인별·회차별로 고유하고 변하지 않는 수강 등록 ID를 사용하세요. 160자 이내입니다.
- 기존 대기 요청이 있으면 같은 요청을 반환합니다. 등록 정보나 서식 버전이 달라졌다면 대기 중인 이전 링크를 취소하고 새 차수를 발급합니다.
- 서명 완료 시 `required`는 false입니다. 이미 서명한 문서를 변경해야 한다면 담당자가 명시적으로 재발급합니다.
- 등록이 종료되면 `{"externalId":"demo-enrollment-1","active":false}`를 전송하세요. 미완료 대기 링크를 닫습니다. 개강일 제한이 켜져 있고 시작일이 지난 경우에도 `required: false`와 `request: null`을 반환합니다.
- 거절·취소·만료 후 활성 등록을 다시 조회해도 새 링크가 자동 발급되지 않습니다. 상태를 사용자에게 안내하고 담당자가 재발급 여부를 결정하세요.
- LMS의 변경 이벤트에 연결하거나 정기적으로 호출해야 최신 등록 내용이 반영됩니다. 변경된 휴대전화 번호를 기존 링크가 계속 참조하지 않도록 등록 변경 시 즉시 연동하세요.

## 관리자 경로

| 메서드와 경로 | 요청 또는 결과 |
|---|---|
| GET /api/admin/template | 현재 서식 묶음. [자료형](../shared/model.ts) 참고 |
| POST /api/admin/template | GET 응답의 version을 유지하고 title과 sections 수정. 새 버전 반환 |
| POST /api/admin/requests | `[{profile, days, externalId}]` 형식으로 1~100명 등록. 개인별 Summary 배열 반환 |
| GET /api/admin/requests?page=0 | 최신순 20개, `items`와 다음 페이지 여부 `more` |
| GET /api/admin/requests/{id} | 요청 상세, 단계별 이력과 개인별 URL |
| POST /api/admin/requests/{id}/cancel | 대기 중인 요청 취소. `{"reason":"등록 취소"}` |
| POST /api/admin/requests/{id}/reissue | 현재 서식으로 새 차수 생성. reason 필수, profile과 days 선택 |
| POST /api/admin/requests/{id}/retry | 완료된 서명본 PDF 보관 재시도. 반환된 pdf 상태 확인 |
| GET /api/admin/requests/{id}/pdf | 완성 파일 다운로드 |
| POST /api/admin/enrollments | 등록별 생성·갱신·종료. `{required, request}` 반환 |

개별 요청 생성 시 `profile.name`과 `profile.phone`은 필수입니다. 과정 정보는 생략할 수 있습니다. 날짜는 YYYY-MM-DD, 회차는 문자열이며 `days` 기본값은 7입니다. 요청마다 반환되는 `url`은 접근 권한을 포함합니다. 로그와 이슈에 올리지 마세요. `externalId`가 주어진 생성 요청은 동일한 등록 정보로 반복하면 기존 요청을 돌려줍니다.

| 필드 | 값 |
|---|---|
| status | pending, completed, cancelled, declined, expired |
| pdf | none, building, ready, failed |
| revision / previous / supersededBy | 요청 차수, 이전 요청 ID, 재발급한 다음 요청 ID |
| documentHash / pdfHash | 서명 전 문서와 완성 PDF의 각 SHA-256 |

## 직접 서명 화면을 구현할 때

기본 화면 `/sign#<개별 키>`를 그대로 열 수 있습니다. 별도 클라이언트에서는 개별 키로 Bearer 인증하고, 해당 탭에서 임의로 생성한 세션 ID를 `X-Sign-Session`에 넣으세요. 세션 ID는 영숫자·밑줄·하이픈 32~128자이며 인증부터 서명과 다운로드까지 같은 값을 사용합니다.

1. GET `/api/sign`으로 서식과 문서 해시를 받습니다.
2. POST `/api/sign`의 모든 요청에 현재 `documentHash`와 `action`을 포함합니다. 각 서류를 실제로 열 때 `view`, 사용자가 확인 또는 동의할 때 `confirm`을 보냅니다. 두 요청 모두 `section`에 해당 서류 ID를 넣습니다.
3. `notice`가 있으면 내용을 표시하고 별도 동의를 받은 뒤 `storage`와 `agreed: true`를 전송합니다.
4. 사용자 요청 시 `send`, 이후 `verify`와 6자리 문자열 `code`를 전송합니다.
5. 선택한 서명을 모든 문서에 적용하겠다는 명시적인 동의를 받고 `sign`, `agreed: true`, `style`(0~7은 내장 서명, 8은 자필), `image`(PNG 데이터 URL)를 보냅니다. 처리 후 status와 pdf를 각각 확인하세요.
6. `pdf`가 `ready`일 때 GET `/api/sign/pdf`로 내려받습니다. 인증 세션과 링크 기한이 모두 유효해야 합니다.

서명자는 완료 전에 `decline`으로 요청을 거절할 수 있습니다. 한국 기준 서명 날짜가 바뀌면 열람·동의·인증을 초기화합니다. 문서 해시가 달라지면 처음부터 다시 표시하고 사용자 확인을 받으세요.
