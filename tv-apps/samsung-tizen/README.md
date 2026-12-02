# Aplicativo Samsung Tizen

A tela inicial e a configuração do aplicativo ficam nesta pasta. Para preparar uma versão de teste, execute a partir da raiz do repositório:

```sh
./tv-apps/samsung-tizen/build.sh /tmp/rabisca-tizen
```

Importe a pasta gerada como projeto web no Tizen Studio e crie um pacote `.wgt` assinado com um certificado autorizado para a TV. A preparação por si só **não** assina nem instala o aplicativo. `public/downloads/RabiscaAi-SamsungTV.wgt` é a versão anterior e não recebe as mudanças automaticamente.

Na TV, teste o foco pelas setas, edição dos endereços, criação de sala, QR Code e conexão do celular. A rede local exige que outro aparelho esteja executando um servidor compatível; preencher um IP por si só não cria esse servidor.
