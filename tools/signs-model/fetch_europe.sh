#!/usr/bin/env bash
# Setul europe, în ./europe, gata pentru antrenare. Arhiva se ia din branch-ul DATA_BRANCH (bucăți
# europe.zip.*, sub limita GitHub de 100 MB pe fișier) sau, dacă branch-ul nu există, din release-ul
# ciornă DATA_TAG. Fiecare job o ia singur, fără artifact public.
# Cere GH_TOKEN cu contents: write (ciornele nu se văd altfel), DATA_BRANCH, DATA_TAG și DATA_SHA256.
set -euo pipefail
if git fetch -q --depth 1 origin "refs/heads/$DATA_BRANCH" 2>/dev/null; then
  git ls-tree --name-only FETCH_HEAD | grep '^europe\.zip\.' | sort | while read -r part; do
    git cat-file blob "FETCH_HEAD:$part"
  done > europe.zip
else
  id=$(gh api "repos/$GITHUB_REPOSITORY/releases?per_page=100" \
    --jq "[.[] | select(.tag_name == \"$DATA_TAG\") | .assets[] | select(.name | endswith(\".zip\"))][0].id // empty")
  if [ -z "$id" ]; then echo "::error::Nu găsesc arhiva nici pe branch-ul $DATA_BRANCH, nici în release-ul ciornă $DATA_TAG"; exit 1; fi
  gh api "repos/$GITHUB_REPOSITORY/releases/assets/$id" -H 'Accept: application/octet-stream' > europe.zip
fi
echo "$DATA_SHA256  europe.zip" | sha256sum -c -
mkdir -p rf
unzip -q europe.zip -d rf
rm europe.zip
python "$(dirname "$0")/prepare_roboflow.py" rf europe
