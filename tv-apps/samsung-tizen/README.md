# Países Games TV para Samsung Tizen

O pacote reúne seis jogos no mesmo menu e exige Tizen 5.0 ou superior. A tela
da TV usa setas e OK para abrir um jogo. Nos modos com celular, escaneie o QR
da TV com a câmera. O navegador do celular abre os comandos da partida.

| Jogo | Como jogar |
| --- | --- |
| Rabisca Aí! | Um celular desenha e administra a partida. A TV mostra o desenho e o placar. |
| Geo Quiz | De 2 a 12 celulares respondem. O baralho tem 300 desafios e se renova após esgotar. |
| Memória Relâmpago | De 1 a 6 pessoas passam o controle da TV. Também é possível parear um celular. |
| Código da Tripulação | De 2 a 6 celulares recebem pistas privadas para resolver o painel em equipe. |
| Countryballs World Kart | Um celular controla o kart contra IA. São quatro pistas, corrida rápida, Copa e contra o tempo. |
| Americas Fighter | Um celular na campanha, treino ou duelo contra IA. Dois celulares no modo multiplayer. |

No Kart, o acelerador é automático. Use o joystick do celular para dirigir e
os botões Freio, Drift e Item. A corrida usa as pistas, os karts e a câmera 3D
da versão original. Ela abre em 3D quando a TV oferece WebGL compatível.
Em aparelhos sem o suporte gráfico necessário, ou ao escolher **2D compatível**,
a corrida usa a câmera aérea.

No Fighter, use o joystick para mover, pular e defender e o botão Golpe para atacar.
Os botões de ação do celular executam agarrão, especial, final e golpe forte.
Para um duelo entre duas pessoas, escaneie o mesmo QR nos dois celulares e
escolha **Multiplayer** na TV.

Os controles pela rede usam o Worker do projeto e a página `/controle.html`.
As telas LAN próprias de cada jogo continuam disponíveis no repositório
[origem dos jogos](https://github.com/danipaises/dani-paises-jogos/tree/4ff59cb).
O repositório original fornece o núcleo do Kart, as pistas e o motor e as
artes do Fighter.

## Montar o WGT

A partir da raiz do repositório:

```sh
npm ci
npm run build:samsung -- /tmp/paises-games-tv
(cd /tmp/paises-games-tv && zip -Xqr /tmp/Paises-Games-TV-Samsung.wgt .)
```

O site disponibiliza o pacote em `public/downloads/Paises-Games-TV-Samsung.wgt`.
Escolha o WGT no Apps2Samsung ou assine e instale pelo Tizen Studio.
O identificador do app foi preservado para atualizar instalações existentes.

As silhuetas do Geo Quiz vêm do Natural Earth 110m v5.1.2, em domínio público.
Elas podem omitir ilhas menores e territórios afastados. As bandeiras usam
flag-icons 7.6.0, sob a licença MIT em `src/FLAG-ICONS-LICENSE.txt`.
