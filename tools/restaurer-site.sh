#!/usr/bin/env bash
# Récupère dans dist/ le site déjà publié sur gh-pages. Au tout premier lancement, dist/ reste vide.
set -euo pipefail
mkdir -p dist
code=0
git ls-remote --exit-code --heads origin gh-pages || code=$?
# 2 : la branche n'existe pas. Tout autre échec est une panne, pas un premier lancement.
if [ "$code" -eq 2 ]; then exit 0; fi
if [ "$code" -ne 0 ]; then exit "$code"; fi
git fetch --depth=1 origin gh-pages
git archive FETCH_HEAD | tar -x -C dist
