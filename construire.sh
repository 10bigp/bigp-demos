#!/bin/sh
# Commande de construction de Cloudflare Pages : ne sert que les fichiers publics (jamais api/, functions/ ni wrangler.toml).
set -eu
rm -rf _site
mkdir _site
cp -R demo inscription polices _headers _routes.json 404.html _site/
find _site -name '*.bak*' -exec rm -rf {} +
