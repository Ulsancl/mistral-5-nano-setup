---
description: 모듈 변경이 미치는 직접·간접 영향과 관련 테스트를 확인하는 읽기 전용 의존성 분석에 사용합니다.
disable-model-invocation: true
---

먼저 대상과 관련 파일·테스트를 glob 또는 grep_search로 찾습니다. 후보를 read_file로 묶어 읽은 뒤 m5_impact의 target에 대상의 프로젝트 상대 경로를 지정하세요. 분석할 파일을 따로 제한할 때만 files도 지정하세요.

직접 import한 파일과 거쳐서 연결된 파일을 구분하고, 관련 테스트와 빠진 범위를 짚으세요. 확인한 파일 밖의 코드, 동적 import와 별칭 해석 결과는 추측하지 않습니다. 파일을 수정하거나 앱을 실행하지 마세요.

요청
$ARGUMENTS
