#!/bin/sh
# Prepare os arquivos para empacotar e assinar com o Tizen Studio.
set -eu
SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
ROOT=$(CDPATH= cd -- "$SCRIPT_DIR/../.." && pwd)
DEST=${1:-"$SCRIPT_DIR/build"}
mkdir -p "$DEST/shared"
cp "$SCRIPT_DIR/config.xml" "$SCRIPT_DIR/index.html" "$SCRIPT_DIR/gate.css" "$SCRIPT_DIR/tv-theme.css" "$SCRIPT_DIR/app.js" "$SCRIPT_DIR/icon.png" "$SCRIPT_DIR/rabisca.html" "$SCRIPT_DIR/rabisca-icon.png" \
  "$SCRIPT_DIR/menu.css" "$SCRIPT_DIR/menu.js" "$DEST/"
cp "$ROOT/public/geo.css" "$ROOT/public/geo.js" "$DEST/"
cp "$ROOT/public/memoria.css" "$ROOT/public/memoria.js" "$DEST/"
cp "$ROOT/public/codigo.css" "$ROOT/public/codigo.js" "$DEST/"
cp "$ROOT/public/tv.js" "$ROOT/public/drawer.js" "$DEST/"
cp "$ROOT/public/shared/"*.js "$ROOT/public/shared/styles.css" "$DEST/shared/"
# Use o mesmo gerador de QR do servidor, sem as dependências de PNG do Node.
{
  printf "(function () {\n  'use strict';\n  var module = { exports: {} };\n"
  cat "$ROOT/src/qrcode-matrix.js" "$SCRIPT_DIR/rabisca-qr.js"
  printf '}());\n'
} > "$DEST/rabisca-qr.js"
for game in geo codigo; do
  sed 's|<script src="shared/tv-invite.js">|<script src="rabisca-qr.js"></script><script src="shared/tv-invite.js">|' \
    "$ROOT/public/$game.html" > "$DEST/$game.html"
done
sed -e 's|</head>|<link rel="stylesheet" href="room-tv.css"></head>|' \
  -e 's|<script src="memoria.js">|<script src="arcade-nav.js"></script><script src="rabisca-qr.js"></script><script src="room-tv.js"></script><script src="memoria.js">|' \
  "$ROOT/public/memoria.html" > "$DEST/memoria.html"
# O aplicativo Tizen carrega estes arquivos de forma local, sem raiz HTTP.
sed -e 's|<html lang="pt-BR">|<html lang="pt-BR" class="samsung-rabisca">|' \
    -e 's|href="/shared/styles.css"|href="shared/styles.css"|' \
    -e 's|</head>|<link rel="stylesheet" href="tv-theme.css"></head>|' \
    -e 's|src="/shared/|src="shared/|g' -e 's|src="/tv.js"|src="tv.js"|' \
    -e '/id="phoneTvModeSwitch"/s|href="/"\(.*\)>← Voltar<|href="rabisca.html?modo=local"\1>Versão local<|' \
    -e '/Voltar aos 12 jogos/s|href="/"\(.*\)>← Voltar aos 12 jogos<|href="index.html"\1>← Jogos<|' \
    -e '/id="phoneTvModeSwitch"/a\
      <a id="tvGamesMenu" href="index.html" class="btn btn-family-back">← Jogos</a>
' \
    -e '/<script src="tv.js">/i\
  <script src="rabisca-qr.js"></script>
' \
    "$ROOT/public/tv.html" > "$DEST/tv.html"
sed 's|href="/shared/styles.css"|href="shared/styles.css"|; s|src="/shared/|src="shared/|g; s|src="/drawer.js"|src="drawer.js"|' "$ROOT/public/desenhar.html" > "$DEST/desenhar.html"
node "$SCRIPT_DIR/arcade/build.mjs" "$DEST"
printf 'Arquivos preparados em %s. Empacote e assine pelo Tizen Studio.\n' "$DEST"
