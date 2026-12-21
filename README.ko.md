# Safari 번역 툴바

[KO](README.ko.md) | [EN](README.md)

Safari 주소창 옆 도구 막대 버튼으로 Safari의 **기존 Apple 번역 기능**을 실행하는 macOS 앱과 Safari Web Extension입니다. 별도 번역 서버를 사용하지 않습니다. 페이지에 넣는 스크립트는 버튼을 누른 곳에서만 로컬로 실행됩니다. 그림에 마우스를 올릴 때까지 그림 속 번역 글자를 가려 두고, 코드가 섞여 Safari가 번역하지 않고 남긴 문단을 다시 번역되게 합니다.

## 현재 상태

- 앱: `com.team95788x96a7.safari-translate-toolbar`
- 확장: `com.team95788x96a7.safari-translate-toolbar.Extension`
- 소스 버전: `1.4.0 (9)`; 공개 배포 파일은 GitHub Releases 참고
- 지원 언어: 영어, 한국어
- 최소 macOS: 13.0
- 아키텍처: Apple Silicon `arm64` + Intel `x86_64`
- 배포: Developer ID 서명, Hardened Runtime, Apple 공증 및 스테이플된 DMG

앱·확장 Bundle ID와 Team ID는 공개 후 바꾸지 마세요. 이 값과 Developer ID 서명 계열이 안정적이어야 macOS가 업데이트를 같은 앱으로 인식하고 손쉬운 사용 권한도 가능한 한 유지합니다.

## 다운로드

일반 사용자는 [GitHub Releases](https://github.com/ekdma7913/SafariTranslateToolbar/releases/latest)에서 최신 `SafariTranslateToolbar-버전.dmg`를 다운로드합니다. 같은 릴리스의 `.sha256` 파일로 무결성을 확인할 수 있습니다.

```sh
shasum -a 256 -c SafariTranslateToolbar-1.4.0.dmg.sha256
```

## 언어 지원

macOS의 앱별 선호 언어가 있으면 그 설정을 따르고, 없으면 시스템 언어를 따릅니다.

- 한국어 환경: 앱·확장 이름, 도구 막대 설명, 오류 안내가 한국어로 표시됩니다.
- 그 밖의 환경: 영어가 기본 언어로 표시됩니다.

Safari가 번역할 목표 언어는 이 앱의 표시 언어와 별개입니다. 실제 번역 언어는 Safari와 macOS의 언어 설정 및 Apple 번역 지원 여부에 따라 Safari가 결정합니다.

## 동작 구조

한 번 누르면 번역하고 다시 누르면 원문으로 돌아갑니다. 확인된 번역 상태는 원 안의
체크 표시, 원문 상태는 기본 지구본 아이콘, 처리 중이거나 페이지가 아직 정리되는 중에는
모래시계로 표시합니다.
상태를 확인하지 못하면 기본 아이콘과 안내 툴팁을 사용합니다. 아이콘 위에 글자 배지를
겹치지 않습니다. Safari가 색을 결정하므로 모양으로 상태를 구분하며, 처리 중 연속 클릭은 무시합니다.

표시는 이 버튼으로 마지막 확인한 상태이며 Safari 메뉴의 상시 감시 결과는 아닙니다.
페이지 이동이나 브라우저 재시작 시 초기화되고, 번역 중인 사이트의 다음 페이지에서는
그 페이지의 글자를 보고 다시 표시합니다. Safari 메뉴에서 직접 바꾼 상태는
다음 클릭에 다시 확인합니다. 실제 동작은 아이콘과 무관하게 Safari의 현재 메뉴 상태를
읽어 번역 또는 원문 복귀를 결정합니다.
확인한 동작과 남은 테스트는 [토글 검증 범위와 제한](docs/TOGGLE.ko.md)을 참고하세요.

Safari는 그림 속 글자도 번역해 그림 위에 겹쳐 그립니다. 1.3.0부터는
번역이 확인되면 그 탭의 그림마다 깨끗한 사본을 덮어, 그림에 마우스를 올린 동안에만
번역 글자가 보입니다. 같은 사이트의 다음 페이지로 이동해도 덮개가 따라가며, 원문으로
돌아가면 제거합니다. 동작 방식과 적용되지 않는
경우는 [그림 덮개](docs/TOGGLE.ko.md#그림-덮개)를 참고하세요.

Safari는 문단에 짧은 코드(`<code>`, `<kbd>`, `<samp>`, `<var>`)가 섞여 있고 번역 엔진이 그
코드를 조금이라도 바꿔 돌려주면 문단 전체를 번역하지 않고 남깁니다. 1.4.0부터는 번역이
확인된 뒤 이런 문단을 코드 자리에 대역을 넣은 형태로 Safari에 다시 맡기고, 코드가 빠짐없이
돌아왔을 때만 원래 코드를 되돌려 넣습니다. 그렇지 않으면 문단을 원래대로 돌려놓습니다.
이 작업이 끝날 때까지 모래시계가 유지되며, 같은 사이트의 다음 페이지는 로드가 끝난 뒤
처리합니다. 동작 방식과 적용되지 않는 경우는
[코드가 섞인 문단](docs/TOGGLE.ko.md#코드가-섞인-문단)을 참고하세요.

```text
Safari 도구 막대 버튼
  → nativeMessaging으로 로컬 확장 핸들러 호출
  → 고유 URL scheme으로 컨테이너 앱 실행
  → 손쉬운 사용 API로 Safari의 번역 또는 원본 보기 선택
  → 앱이 메뉴 상태를 확인한 뒤 네이티브 메시지로 응답
  → 요청한 탭의 버튼 표시 갱신
  → 그 탭에 그림 덮개 추가, 원문 복귀 시 제거
  → 코드가 섞여 번역되지 않은 문단을 Safari에 다시 맡김, 원문 복귀 시 원래대로
```

Safari에는 확장 프로그램이 내장 Apple 번역을 직접 호출하는 공개 API가 없습니다. 따라서 컨테이너 앱이 Safari의 현재 UI에 있는 번역 명령을 누릅니다. Safari/macOS에서 메뉴 구조나 번역 문구가 크게 바뀌면 접근성 탐색 로직을 업데이트해야 할 수 있습니다.

## 사용자 설치

외부 배포본은 반드시 **공증 완료된 DMG**를 사용합니다.

1. DMG를 열고 `SafariTranslateToolbar.app`을 `Applications`로 복사합니다.
2. 응용 프로그램 폴더에서 앱을 한 번 실행합니다.
3. Safari 설정 > 확장 프로그램에서 `Safari 번역 버튼`을 켭니다.
4. 버튼이 보이지 않으면 Safari 도구 막대 사용자화에서 추가합니다.
5. 번역 가능한 페이지에서 버튼을 누릅니다.
6. macOS가 최초 한 번 요청하는 손쉬운 사용 권한을 허용합니다.

서명·공증된 배포본에서는 Safari의 `서명되지 않은 확장 프로그램 허용`을 켤 필요가 없습니다. 권한을 거부했거나 초기화했다면 시스템 설정 > 개인정보 보호 및 보안에서 macOS 27은 `기기 제어 및 데이터 접근`, 이전 버전은 `손쉬운 사용`을 열어 앱을 켜 주세요. 시스템 권한 팝업은 반복 요청하지 않으며, 권한이 없는 상태로 번역 버튼을 누르면 복구 방법을 안내합니다.

## 개발 및 릴리스

현재 작업 소스에는 macOS 27 / Safari 27 대응 개선이 포함되어 있습니다.
[호환성 점검 결과와 남은 설치 테스트](docs/MACOS27.ko.md)를 참고하세요.
기존 설치 앱은 자동으로 업데이트되지 않습니다. 새 DMG를 다운로드하여 설치해 주세요.

필요 조건:

- Xcode와 macOS SDK
- 버튼 상태 회귀 테스트용 Node.js 18 이상
- Team `95788X96A7`의 개인 키가 연결된 유효한 Developer ID Application 인증서
- 공증할 때만 Apple ID용 앱 전용 암호 또는 App Store Connect API 키

```sh
./scripts/source-audit.sh
./scripts/test.sh
./scripts/release.sh
./scripts/configure-notary.sh
./scripts/notarize.sh dist/SafariTranslateToolbar-1.4.0.dmg
```

빌드부터 공증까지 한 번에 실행하려면 `./scripts/release.sh --notarize`를 사용합니다. Apple ID와 앱 전용 암호는 `notarytool`의 대화형 프롬프트에만 입력하고 프로젝트에 저장하지 않습니다.

자세한 내용은 [배포 문서](docs/DISTRIBUTION.ko.md), [개인정보 문서](docs/PRIVACY.ko.md), [GitHub 유지보수 안내](docs/GITHUB_WORKFLOW.ko.md)를 참고하세요.

## 라이선스

소스 코드는 [MIT License](LICENSE)로 공개됩니다.

## 주요 파일

- `SafariTranslateToolbar/.../AppDelegate.swift`: Safari 번역 메뉴 실행과 현지화된 오류 안내
- `SafariTranslateToolbar/.../*.lproj`: macOS 앱·확장의 영어/한국어 문자열
- `SafariTranslateToolbar/... Extension/Resources/_locales`: WebExtension 영어/한국어 문자열
- `SafariTranslateToolbar/... Extension/Resources/image-covers*.js`: 버튼을 누른 곳에서만, 마우스를 올릴 때까지 번역된 그림을 가리는 스크립트
- `SafariTranslateToolbar/... Extension/Resources/inline-code*.js`: 버튼을 누른 곳에서만, 코드가 섞여 번역되지 않은 문단을 Safari에 다시 맡기는 스크립트
- `scripts/source-audit.sh`: 권한·개인정보·현지화 리소스 점검
- `scripts/release.sh`: 서명된 universal 앱과 DMG 생성
- `scripts/make-icons.sh`: `Config/app-icon.svg`에서 앱·확장 아이콘 PNG 재생성(`rsvg-convert` 필요)
- `scripts/verify-release.sh`: 서명, entitlement, 아키텍처, 현지화 리소스 검증

## Apple 공식 문서

- [Localizing your app](https://developer.apple.com/library/archive/documentation/MacOSX/Conceptual/BPInternational/LocalizingYourApp/LocalizingYourApp.html)
- [Creating a Safari web extension](https://developer.apple.com/documentation/safariservices/creating-a-safari-web-extension)
- [Distributing your Safari web extension](https://developer.apple.com/documentation/safariservices/distributing-your-safari-web-extension)
- [Notarizing macOS software before distribution](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution)
