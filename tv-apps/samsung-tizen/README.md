# Aplicativo Samsung Tizen

A tela inicial e a configuração do aplicativo ficam nesta pasta. Para preparar uma versão de teste, execute a partir da raiz do repositório:

```sh
./tv-apps/samsung-tizen/build.sh /tmp/rabisca-tizen
```

Importe a pasta gerada como projeto web no Tizen Studio e crie um pacote `.wgt` assinado com um certificado autorizado para a TV. A preparação por si só **não** assina nem instala o aplicativo. `public/downloads/RabiscaAi-SamsungTV.wgt` é o pacote distribuído no site e deve ser recriado quando o aplicativo mudar.

Na TV, teste o foco pelas setas, edição dos endereços, criação de sala, QR Code e conexão do celular. A rede local exige que outro aparelho esteja executando um servidor compatível; preencher um IP por si só não cria esse servidor.

## Sala online com QR Code e administração pelo celular

O WGT pode ser importado e assinado por um instalador Android que aceite um WGT
próprio. Para gerar o arquivo sem assinatura, depois de preparar a pasta acima:

```sh
(cd /tmp/rabisca-tizen && zip -qr /tmp/RabiscaAi-SamsungTV.wgt .)
```

Publique a mesma revisão do código no Worker `jogos-tv` antes de abrir uma sala
com a versão nova. A partir da raiz do repositório, em uma sessão autenticada:

```sh
npx wrangler deploy
```

O servidor deve confirmar `phoneHost: true` ao receber
`POST /api/room?mode=phone-host`. O app mostra uma mensagem de atualização se o
servidor ainda estiver na versão antiga. Depois de criar a sala, o primeiro
celular a entrar pelo QR vira administrador. O app abre direto no modo online; use o botão **Versão local** no topo se quiser conectar a um servidor na mesma rede Wi-Fi. Ele define os nomes, a quantidade
de jogadores, o tempo e as rodadas. O mesmo celular é passado para o desenhista
de cada turno. As palavras ficam no servidor do jogo, sem precisar cadastrá-las.

Para testar localmente, inicie `npx wrangler dev` em um terminal e execute
`node tests/phone-room.mjs` em outro, com Node.js 22 ou superior.
