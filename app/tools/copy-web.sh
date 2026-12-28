#!/usr/bin/env bash
# ウェブ版のファイルを、アプリに入れる場所（app/www）へ写す
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf www && mkdir www
cp -r ../index.html ../photo.html ../privacy.html ../photo.css ../photo.js ../style.css ../js ../icons ../vendor www/
