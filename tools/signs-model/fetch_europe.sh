#!/usr/bin/env bash
# Setul europe: din release-ul ciornă (DATA_TAG) în ./europe, gata pentru antrenare. Fiecare job îl ia
# singur: un artifact al workflow-ului ar face pozele publice, repo-ul fiind public.
# Cere GH_TOKEN cu contents: write (ciornele nu se văd altfel), DATA_TAG și DATA_SHA256.
set -euo pipefail
id=$(gh api "repos/$GITHUB_REPOSITORY/releases?per_page=100" \
  --jq "[.[] | select(.tag_name == \"$DATA_TAG\") | .assets[] | select(.name | endswith(\".zip\"))][0].id // empty")
if [ -z "$id" ]; then echo "::error::Nu găsesc arhiva în release-ul ciornă $DATA_TAG"; exit 1; fi
gh api "repos/$GITHUB_REPOSITORY/releases/assets/$id" -H 'Accept: application/octet-stream' > europe.zip
echo "$DATA_SHA256  europe.zip" | sha256sum -c -
mkdir -p rf
unzip -q europe.zip -d rf
rm europe.zip
python "$(dirname "$0")/prepare_roboflow.py" rf europe
