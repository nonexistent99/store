# Vento Marketplace

SaaS de marketplace em **Next.js 14 (App Router)**, TypeScript e Tailwind CSS. O frontend, as APIs e a persistência local ficam no mesmo projeto; não há ORM nem banco externo.

## Rodar localmente

1. Copie `.env.example` para `.env.local`.
2. Defina `ADMIN_PASSWORD` e uma `ADMIN_SESSION_SECRET` longa e aleatória.
3. Instale e inicie:

   ```bash
   npm instal
   npm run dev
   ```

4. Acesse `http://localhost:3000` e entre em `/admin` com a senha configurada.

Validações disponíveis:

```bash
npm run typecheck
npm run build
```

## Publicar na Netlify

1. Crie um repositório remoto no GitHub, GitLab ou Bitbucket e envie este projeto.
2. No painel da Netlify, escolha **Add new site → Import an existing project** e selecione o repositório.
3. A Netlify reconhecerá `netlify.toml`; use `npm run build` como comando de build.
4. Em **Site configuration → Environment variables**, cadastre `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET` e, se preferir, as variáveis opcionais de Discord/Pushcut do `.env.example`.

> **Importante:** este projeto usa arquivos JSON locais em `data/`. A Netlify executa as APIs como funções serverless, cujo sistema de arquivos não é persistente. A vitrine pode ser publicada, mas pedidos, produtos e configurações gravados durante a execução não sobrevivem de forma confiável. Para uma operação real na Netlify, substitua `lib/storage.ts` por um armazenamento persistente (por exemplo, Netlify Blobs, Supabase ou outro banco) antes de processar pedidos reais.

## Configuração

| Configuração | Onde definir | Observação |
| --- | --- | --- |
| Senha inicial | `ADMIN_PASSWORD` em `.env.local` | Depois de salvar uma nova senha no painel, ela passa a ter prioridade e fica em `data/settings.json`. |
| Cookie do admin | `ADMIN_SESSION_SECRET` em `.env.local` | Obrigatória em produção; use uma sequência longa e aleatória. |
| Discord | Painel `/admin` → Configurações ou `DISCORD_WEBHOOK_URL` | Informe uma URL de webhook HTTPS de um canal. |
| Pushcut | Painel `/admin` → Configurações ou `PUSHCUT_URL` + `PUSHCUT_API_KEY` | Use uma URL como `https://api.pushcut.io/v1/notifications/NomeDaNotificacao`. |
| Sunize v2 | `SUNIZE_API_KEY` + `SUNIZE_API_SECRET` | Credenciais privadas usadas somente no servidor. A Sunize exige os dados reais do comprador. |
| Meta Pixel | `NEXT_PUBLIC_META_PIXEL_ID` | ID público usado para PageView, ViewContent, SelectPlan, InitiateCheckout e Purchase. |
| Meta CAPI | `META_PIXEL_ID`, `META_CAPI_ACCESS_TOKEN`, `META_GRAPH_API_VERSION` | Variáveis privadas do servidor. Purchase só é enviado depois da confirmação real do pagamento. |
| Google Analytics | `NEXT_PUBLIC_GA_MEASUREMENT_ID` | Opcional; usa `G-J1XDGEMPXF` por padrão e registra PageView e Purchase. |

Campos salvos pelo painel têm prioridade sobre as variáveis de ambiente. As integrações são opcionais: se uma URL estiver vazia, ela será ignorada no pedido.

## Rotas

- `/` — vitrine pública com catálogo, carrinho e checkout.
- `/admin` — área protegida por senha para produtos, pedidos, identidade da loja e integrações.
- `/marketplace/meus-pedidos` — histórico do cliente neste dispositivo e estrutura visual reservada para chat.

## APIs

| Método e rota | Função |
| --- | --- |
| `POST /api/admin/login` | Cria a sessão administrativa HTTP-only. |
| `POST /api/admin/logout` | Encerra a sessão. |
| `GET /api/admin/session` | Informa se existe sessão válida. |
| `GET /api/products` | Catálogo público e identidade da loja. |
| `POST /api/products` | Cria produto (admin). |
| `PUT` / `DELETE /api/products/:id` | Atualiza ou remove produto (admin). |
| `POST /api/orders` | Valida carrinho, cria transação PIX na Sunize e devolve o QR Code. |
| `GET /api/orders/:id?customerToken=...` | Consulta o pedido e sincroniza o status do PIX. |
| `POST /api/webhooks/sunize` | Webhook Sunize v2 autenticado pelo cabeçalho `x-api-secret`. |
| `GET /api/orders?customerToken=...` | Retorna somente pedidos daquele dispositivo. |
| `GET /api/orders?scope=admin` | Lista pedidos para o painel autenticado. |
| `GET` / `PUT /api/settings` | Lê e atualiza configurações (admin). |

O carrinho envia apenas IDs e quantidades; preço, nome e total são recalculados no servidor a partir de `data/products.json`.

## Meta Ads

O Pixel é carregado apenas quando `NEXT_PUBLIC_META_PIXEL_ID` está definido. A rota `POST /api/meta/events` prepara a Conversions API para `Purchase`: ela relê o pedido no backend, valida o token do cliente e recusa o envio enquanto o status não for pago. Pixel e CAPI usam `purchase_<ID_DO_PEDIDO>` para deduplicação. Defina uma versão ativa da Graph API em `META_GRAPH_API_VERSION`; nenhum ID ou token fica gravado no código.

## Persistência local e produção

Os arquivos são criados com exemplos mínimos e podem ser revisados diretamente:

- `data/products.json`
- `data/orders.json`
- `data/settings.json`

Localmente as gravações usam arquivo temporário seguido de rename. Na Netlify, `lib/storage.ts` usa Netlify Blobs para que leads, pedidos e catálogo sobrevivam às invocações serverless.

## Notificações e próximos passos

Após cada pedido gravado, `lib/notifications.ts` envia:

- um embed formatado ao webhook do Discord, com ID, comprador, itens e total;
- um `POST` ao endpoint Pushcut com `API-Key`, quando configurada.

O ponto de expansão de chat está marcado como `TODO(chat)` em `components/order-history.tsx`. Um provedor futuro deve usar o ID do pedido como chave de conversa, sem expor o token que separa os pedidos do cliente.

## Sunize PIX em produção

O checkout cria uma transação avulsa em `POST https://api.sunize.com.br/v2/transactions`. As credenciais nunca são enviadas ao navegador. O servidor recalcula o total, envia os itens em reais e transforma o `pix.payload` recebido em QR Code PNG.

| Variável | Uso |
| --- | --- |
| `SUNIZE_API_KEY` | Chave da credencial v2 criada em Integrações → API. |
| `SUNIZE_API_SECRET` | Segredo da mesma credencial v2; também valida o webhook. |
| `SUNIZE_API_URL` | Opcional; padrão `https://api.sunize.com.br/v2`. |

Cadastre na Sunize o webhook `https://SEU-DOMINIO/api/webhooks/sunize`. O endpoint compara o cabeçalho `x-api-secret` com `SUNIZE_API_SECRET`, deduplica o payload e só marca o pedido como pago quando recebe ou consulta o status `AUTHORIZED`.

Para cobrança avulsa a Sunize exige `external_id`, `amount`, `payment_method`, `items`, `ip` e os dados reais do comprador. CPF/CNPJ, telefone, nome e e-mail não podem ser substituídos por dados da loja. Os status tratados são `PENDING`, `AUTHORIZED`, `FAILED`, `CHARGEBACK`, `REFUNDED` e `IN_DISPUTE`.

Em produção Netlify, pedidos/leads, catálogo e configurações usam Netlify Blobs (`@netlify/blobs`). O lead é salvo em `CHECKOUT_STARTED` antes da chamada à Sunize; o `checkoutId` do navegador é reservado para impedir PIX duplicado após clique duplo/recarga. Pedidos antigos da Marcha continuam consultáveis, mas nenhuma nova cobrança é criada nela.

1. Configure as variáveis acima e publique.
2. Use uma credencial v2 de teste, faça checkout com dados válidos e confirme que QR/copia-e-cola vieram da Sunize.
3. Reenvie um webhook no painel da Sunize para validar autenticação, deduplicação e a transição para `PAID`.
4. Publique o vídeo tutorial existente como `public/tutorial.mp4`; o checkout pós-pagamento o reproduz quando esse arquivo estiver disponível.
