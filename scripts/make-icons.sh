#!/bin/zsh

# Regenerates the app and extension icon PNGs from Config/app-icon.svg.
# Run it only after editing that file; release builds use the committed PNGs.
# Requires rsvg-convert (librsvg).

set -euo pipefail

SCRIPT_DIR="${0:A:h}"
ROOT_DIR="${SCRIPT_DIR:h}"
SOURCE="${ROOT_DIR}/Config/app-icon.svg"
APP_ICONS="${ROOT_DIR}/SafariTranslateToolbar/SafariTranslateToolbar/Assets.xcassets/AppIcon.appiconset"
EXTENSION_ICONS="${ROOT_DIR}/SafariTranslateToolbar/SafariTranslateToolbar Extension/Resources/images"

command -v rsvg-convert >/dev/null || {
    print -u2 -- "오류: rsvg-convert가 필요합니다."
    exit 1
}

render() {
    rsvg-convert -w "$1" -h "$1" "${SOURCE}" -o "$2"
}

# name:pixels for each slot in the macOS app icon set.
for slot in 16@1x:16 16@2x:32 32@1x:32 32@2x:64 128@1x:128 128@2x:256 \
    256@1x:256 256@2x:512 512@1x:512 512@2x:1024
do
    render "${slot#*:}" "${APP_ICONS}/mac-icon-${slot%%:*}.png"
done

for size in 48 96 128 256 512; do
    render "${size}" "${EXTENSION_ICONS}/icon-${size}.png"
done

print -- "아이콘 생성 완료"
