#!/bin/zsh

set -euo pipefail

SCRIPT_DIR="${0:A:h}"
ROOT_DIR="${SCRIPT_DIR:h}"
PROJECT_DIR="${ROOT_DIR}/SafariTranslateToolbar"
PROJECT_FILE="${PROJECT_DIR}/SafariTranslateToolbar.xcodeproj/project.pbxproj"
APP_INFO="${PROJECT_DIR}/SafariTranslateToolbar/Info.plist"
EXTENSION_INFO="${PROJECT_DIR}/SafariTranslateToolbar Extension/Info.plist"
EXTENSION_ENTITLEMENTS="${PROJECT_DIR}/SafariTranslateToolbar Extension/SafariTranslateToolbarExtension.entitlements"
MANIFEST="${PROJECT_DIR}/SafariTranslateToolbar Extension/Resources/manifest.json"
BACKGROUND="${PROJECT_DIR}/SafariTranslateToolbar Extension/Resources/background.js"
APP_LOCALIZATION_DIR="${PROJECT_DIR}/SafariTranslateToolbar"
EXTENSION_LOCALIZATION_DIR="${PROJECT_DIR}/SafariTranslateToolbar Extension"
WEB_LOCALES_DIR="${EXTENSION_LOCALIZATION_DIR}/Resources/_locales"

source "${ROOT_DIR}/Config/release.env"

fail() {
    print -u2 -- "오류: $1"
    exit 1
}

if git -C "${ROOT_DIR}" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    configured_git_email="$(git -C "${ROOT_DIR}" config user.email || true)"
    [[ "${configured_git_email}" == *@users.noreply.github.com ]] || \
        fail "Git 작성자 이메일은 GitHub users.noreply.github.com 주소여야 합니다."

    exposed_git_emails="$(
        git -C "${ROOT_DIR}" log --all --format='%ae%n%ce' |
            rg -v '(^$|@users\.noreply\.github\.com$|^noreply@github\.com$)' |
            sort -u || true
    )"
    [[ -z "${exposed_git_emails}" ]] || \
        fail "Git 이력에 일반 이메일 주소가 있습니다: ${exposed_git_emails}"
fi

for plist in \
    "${APP_INFO}" \
    "${EXTENSION_INFO}" \
    "${EXTENSION_ENTITLEMENTS}" \
    "${ROOT_DIR}/Config/ExportOptions.plist" \
    "${PROJECT_FILE}"
do
    plutil -lint "${plist}" >/dev/null || fail "형식이 잘못된 파일: ${plist}"
done

manifest_version="$(plutil -extract version raw -o - "${MANIFEST}")"
[[ "${manifest_version}" == "${MARKETING_VERSION}" ]] || \
    fail "manifest 버전(${manifest_version})과 릴리스 버전(${MARKETING_VERSION})이 다릅니다."

default_locale="$(plutil -extract default_locale raw -o - "${MANIFEST}")"
[[ "${default_locale}" == "en" ]] || fail "WebExtension 기본 언어는 en이어야 합니다."

for manifest_key in name description action.default_title; do
    localized_value="$(plutil -extract "${manifest_key}" raw -o - "${MANIFEST}")"
    [[ "${localized_value}" == __MSG_*__ ]] || \
        fail "manifest의 ${manifest_key}가 현지화 메시지 키를 사용하지 않습니다."
done

for language in en ko; do
    for strings_file in \
        "${APP_LOCALIZATION_DIR}/${language}.lproj/Localizable.strings" \
        "${APP_LOCALIZATION_DIR}/${language}.lproj/InfoPlist.strings" \
        "${EXTENSION_LOCALIZATION_DIR}/${language}.lproj/Localizable.strings" \
        "${EXTENSION_LOCALIZATION_DIR}/${language}.lproj/InfoPlist.strings" \
        "${WEB_LOCALES_DIR}/${language}/messages.json"
    do
        [[ -f "${strings_file}" ]] || fail "현지화 파일이 없습니다: ${strings_file}"
        if [[ "${strings_file}" == *.json ]]; then
            jq -e . "${strings_file}" >/dev/null || fail "현지화 JSON 형식 오류: ${strings_file}"
        else
            plutil -lint "${strings_file}" >/dev/null || fail "현지화 파일 형식 오류: ${strings_file}"
        fi
    done

    for message_key in \
        extension_name extension_description action_title action_original action_pending action_unknown \
        native_error_prefix unknown_error connection_error_prefix
    do
        plutil -extract "${message_key}.message" raw -o - \
            "${WEB_LOCALES_DIR}/${language}/messages.json" >/dev/null || \
            fail "${language} WebExtension 메시지가 없습니다: ${message_key}"
    done

    for string_key in \
        error.safari_not_running.title error.safari_not_running.message \
        error.no_safari_window.title error.no_safari_window.message \
        error.translation_unavailable.title error.translation_unavailable.message \
        error.automation_failed.title error.automation_failed.message button.ok \
        error.permission_required.title error.permission_required.message \
        error.permission_required.macos27.message
    do
        rg -Fq "\"${string_key}\" =" \
            "${APP_LOCALIZATION_DIR}/${language}.lproj/Localizable.strings" || \
            fail "${language} 앱 메시지가 없습니다: ${string_key}"
    done

    rg -Fq '"extension.unsupported_command" =' \
        "${EXTENSION_LOCALIZATION_DIR}/${language}.lproj/Localizable.strings" || \
        fail "${language} 네이티브 확장 오류 메시지가 없습니다."
done

for document in \
    README.md README.ko.md \
    docs/PRIVACY.md docs/PRIVACY.ko.md \
    docs/DISTRIBUTION.md docs/DISTRIBUTION.ko.md \
    docs/GITHUB_WORKFLOW.md docs/GITHUB_WORKFLOW.ko.md \
    docs/MACOS27.md docs/MACOS27.ko.md \
    docs/TOGGLE.md docs/TOGGLE.ko.md \
    docs/RELEASE_NOTES_1.0.0.md docs/RELEASE_NOTES_1.0.0.ko.md \
    docs/RELEASE_NOTES_1.1.0.md docs/RELEASE_NOTES_1.1.0.ko.md \
    docs/RELEASE_NOTES_1.1.1.md docs/RELEASE_NOTES_1.1.1.ko.md \
    docs/RELEASE_NOTES_1.2.0.md docs/RELEASE_NOTES_1.2.0.ko.md \
    docs/RELEASE_NOTES_1.2.1.md docs/RELEASE_NOTES_1.2.1.ko.md \
    docs/RELEASE_NOTES_1.2.2.md docs/RELEASE_NOTES_1.2.2.ko.md \
    docs/RELEASE_NOTES_1.3.0.md docs/RELEASE_NOTES_1.3.0.ko.md \
    docs/RELEASE_NOTES_1.4.0.md docs/RELEASE_NOTES_1.4.0.ko.md \
    DMG_INSTALL.txt DMG_INSTALL.ko.txt
do
    [[ -s "${ROOT_DIR}/${document}" ]] || fail "영어/한국어 문서가 없습니다: ${document}"
done

[[ -s "${PROJECT_DIR}/SafariTranslateToolbar Extension/Resources/images/toolbar-icon-on.svg" ]] || \
    fail "번역 켜짐 표시 아이콘이 없습니다."
[[ -s "${PROJECT_DIR}/SafariTranslateToolbar Extension/Resources/images/toolbar-icon-pending.svg" ]] || \
    fail "번역 처리 중 아이콘이 없습니다."

rg -Fq "MARKETING_VERSION = ${MARKETING_VERSION};" "${PROJECT_FILE}" || \
    fail "Xcode 마케팅 버전이 릴리스 버전과 다릅니다."
rg -Fq "CURRENT_PROJECT_VERSION = ${BUILD_NUMBER};" "${PROJECT_FILE}" || \
    fail "Xcode 빌드 번호가 릴리스 설정과 다릅니다."

# Picture covers and inline-code paragraphs use activeTab and scripting: page
# access only in the tab whose toolbar button was clicked. Standing website access stays
# forbidden through the host_permissions/content_scripts check below.
permissions="$(jq -c '.permissions' "${MANIFEST}")"
[[ "${permissions}" == '["nativeMessaging","activeTab","scripting"]' ]] || \
    fail "확장 권한은 nativeMessaging, activeTab, scripting만 허용됩니다."

for injected_script in image-covers.js image-covers-on.js image-covers-off.js image-covers-resume.js \
    inline-code.js inline-code-prepare.js inline-code-on.js inline-code-off.js inline-code-resume.js; do
    [[ -s "${PROJECT_DIR}/SafariTranslateToolbar Extension/Resources/${injected_script}" ]] || \
        fail "페이지 스크립트가 없습니다: ${injected_script}"
    rg -Fq "${injected_script} in Resources" "${PROJECT_FILE}" || \
        fail "Xcode 프로젝트가 ${injected_script}를 확장에 넣지 않습니다."
    rg -Fq "\"${injected_script}\"" "${BACKGROUND}" || \
        fail "background.js가 ${injected_script}를 주입하지 않습니다."
done

# Whatever a page script writes on <html> the page can read. Diagnostics used
# while developing must not ship.
if rg -n 'documentElement\.(setAttribute|dataset)|PROTOTYPE' \
    "${PROJECT_DIR}/SafariTranslateToolbar Extension/Resources" --glob '*.js'
then
    fail "페이지 스크립트에 진단 기록이 남아 있습니다."
fi

for forbidden_key in host_permissions content_scripts externally_connectable; do
    if plutil -extract "${forbidden_key}" raw -o - "${MANIFEST}" >/dev/null 2>&1; then
        fail "manifest에 개인정보 접근 범위를 넓히는 ${forbidden_key} 항목이 있습니다."
    fi
done

rg -Fq "\"${APP_BUNDLE_ID}\"" "${BACKGROUND}" || \
    fail "background.js의 native messaging 앱 ID가 일치하지 않습니다."

if rg -Fq 'kAXValueAttribute' "${PROJECT_DIR}" --glob '*.swift'; then
    fail "Safari 페이지의 값이 노출될 수 있는 AXValue 읽기가 있습니다."
fi

if rg -n \
    'URLSession|NSURLConnection|NWConnection|CFNetwork|XMLHttpRequest|WebSocket|fetch\(|FileManager|NSPasteboard|UIPasteboard' \
    "${PROJECT_DIR}" \
    --glob '*.swift' \
    --glob '*.js'
then
    fail "네트워크, 파일 또는 클립보드 접근 코드가 추가되었습니다."
fi

registered_scheme="$(plutil -extract CFBundleURLTypes.0.CFBundleURLSchemes.0 raw -o - "${APP_INFO}")"
[[ "${registered_scheme}" == "${URL_SCHEME}" ]] || \
    fail "앱 URL scheme이 릴리스 설정과 다릅니다."

rg -Fq "PRODUCT_BUNDLE_IDENTIFIER = \"${APP_BUNDLE_ID}\"" "${PROJECT_FILE}" || \
    fail "앱 bundle ID가 프로젝트에 고정되지 않았습니다."
rg -Fq "PRODUCT_BUNDLE_IDENTIFIER = \"${EXTENSION_BUNDLE_ID}\"" "${PROJECT_FILE}" || \
    fail "확장 bundle ID가 프로젝트에 고정되지 않았습니다."
rg -Fq "DEVELOPMENT_TEAM = ${TEAM_ID}" "${PROJECT_FILE}" || \
    fail "Developer Team이 프로젝트에 설정되지 않았습니다."

extension_sandbox="$(/usr/libexec/PlistBuddy -c 'Print :com.apple.security.app-sandbox' "${EXTENSION_ENTITLEMENTS}")"
[[ "${extension_sandbox}" == "true" ]] || fail "확장 App Sandbox가 꺼져 있습니다."

if rg -n \
    'local\.codex|local\.yu|codexsafaritranslate|Created by|/Users/|com\.apple\.security\.network|ENABLE_OUTGOING_NETWORK_CONNECTIONS = YES' \
    "${ROOT_DIR}" \
    --glob '!build/**' \
    --glob '!dist/**' \
    --glob '!scripts/source-audit.sh'
then
    fail "이전 식별자, 개인 경로 또는 네트워크 권한 흔적이 남아 있습니다."
fi

for script in "${SCRIPT_DIR}"/*.sh; do
    zsh -n "${script}" || fail "셸 문법 오류: ${script}"
done

print -- "소스/권한/식별자 점검 통과"
