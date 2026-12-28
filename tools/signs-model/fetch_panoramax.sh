#!/usr/bin/env bash
# Semnele reale Panoramax (FR, DE, NL, BE), la versiunea verificată, în ./pan; apoi decupajele în ./px.
set -euo pipefail
get() { # țara, versiunea, sha256 train, sha256 val
  mkdir -p "pan/$1"
  local s
  for s in train val; do
    curl -fsSL --retry 5 -o "$1-$s.zip" "https://huggingface.co/datasets/Panoramax/classified_$1_road_signs/resolve/$2/$s.zip"
  done
  printf '%s  %s\n' "$3" "$1-train.zip" "$4" "$1-val.zip" | sha256sum -c -
  for s in train val; do unzip -q "$1-$s.zip" -d "pan/$1" && rm "$1-$s.zip"; done
}
get fr ea75988e381f16e4677c5f42aa5fedea005f23d6 2cd16ce20ff6675de9a14b2a7362a0f27acf5d84df8543e0dfad445e65ecd538 0b8e4b73f872cf090777128ef81a44f039956cbc48033129087b66038b5963ec
get de b4856947ed7cb6312587258acc90e8cf88a4aa13 0a7cc5895afd76a4dc98e70efc9421ae82a6f580e6d60da3904911155e424853 13ca882129a4e024fc865fc4a3187514a4554f8e323f612e338144fd1ff189ea
get nl 68c7c1bac103f7ed42440af71536827dcada519c ba1a129af87a9ce68197a110c681032b9c39718ed153e9aa4f315353e6aa79d7 b0f9ef49088fe24b0550f2a19c902b5d703a3261986c2d69c333709e0d71c118
get be 6479ab5a2a47629dc6e3a242a177c2537d9cf378 15d508f0cc5bc49c5c589e9ee855d1cb3ac600a9e56f2e6c319dc986bd8c16ee f6bc52508a01e1fdb8adf0501b88d914af590bd8b8b23eb422bd392471ee4db6
python "$(dirname "$0")/prepare_panoramax.py" pan px
rm -rf pan
