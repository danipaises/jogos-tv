# Publicar Servidor Grátis R$ 0 na Cloudflare (Sem Cartão de Crédito)

O `cloud-relay` usa **Cloudflare Workers + Durable Objects (Plano Free)** com:
- **R$ 0/mês**, **sem cartão de crédito**
- Até **100.000 requisições por dia** no plano gratuito
- **Zero hibernação lenta (0 ms)** para as TVs Samsung TV e Roku TV

## Passo a passo para publicar

1. Entre na pasta `cloud-relay` e sincronize os arquivos do jogo:
   ```sh
   cd cloud-relay
   node sync-assets.js
   ```
2. Faça login gratuito na Cloudflare (abre o navegador, sem cartão):
   ```sh
   npx wrangler login
   ```
3. Publique o servidor:
   ```sh
   npx wrangler deploy
   ```
4. O terminal vai mostrar a URL gratuita do seu servidor, por exemplo:
   `https://rabisca-ai-relay.<seu-subdominio>.workers.dev`

## Usar essa URL nas TVs
- **Samsung TV (`tv-apps/samsung-tizen/`)** e **Roku TV (`tv-apps/roku/`)**: abra o app na TV, escolha **Modo Online (Cloudflare)** e informe essa URL uma única vez (fica salva na TV!), ou grave como padrão antes de empacotar em `.wgt` / `.zip`.
- **Celular desenhista**: basta escanear o QR Code exibido na tela da TV (ele já abre `https://<sua-url>/desenhar?sala=XXXX`).
