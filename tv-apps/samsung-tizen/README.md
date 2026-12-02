# Países Games TV no Samsung Tizen

O menu abre os quatro jogos no mesmo aplicativo. Rabisca Aí! usa um celular para
desenhar e escolher a dificuldade da rodada. Geo Quiz usa de 2 a 12 celulares,
um por jogador. O primeiro celular da sala do Geo Quiz escolhe a dificuldade,
inicia a partida e avança entre as perguntas. As respostas aparecem na TV com o
placar acumulado. Depois do resultado, **Jogar novamente nesta sala** preserva o
código, os jogadores e as perguntas já exibidas. O baralho tem 300 perguntas e
só reinicia quando a sala tiver passado por todas. O tempo e o número de
alternativas continuam seguindo o nível escolhido. Quando as perguntas daquele
nível acabam, entram as inéditas dos outros níveis.

Memória Relâmpago funciona sem internet ou celular. Um a seis jogadores
passam o controle e tentam completar a maior sequência de símbolos. No difícil,
a sequência é respondida de trás para frente.

Código da Tripulação usa a internet e de dois a seis celulares conectados pelo
QR Code. Cada pessoa recebe suas próprias pistas. O primeiro celular configura
a missão e envia a ordem dos símbolos que o grupo combinou. A TV mostra o tempo,
as tentativas e os painéis liberados.

O Geo Quiz usa a internet. Rabisca Aí! oferece o modo online e a conexão a um
servidor compatível na rede local.

## Montar o WGT

A partir da raiz do repositório:

```sh
./tv-apps/samsung-tizen/build.sh /tmp/paises-games-tv
(cd /tmp/paises-games-tv && zip -Xqr /tmp/Paises-Games-TV-Samsung.wgt .)
```

O site distribui este arquivo em `public/downloads/Paises-Games-TV-Samsung.wgt`.
Importe o WGT em um instalador Android que assine o pacote para a TV ou use o
Tizen Studio. O identificador do app anterior foi preservado para atualização
no mesmo dispositivo.

Silhuetas do Geo Quiz feitas com Natural Earth 110m v5.1.2, em domínio público.
A silhueta pode omitir ilhas menores e territórios afastados. As bandeiras usam
flag-icons 7.6.0, licença MIT em `src/FLAG-ICONS-LICENSE.txt`.
