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
| Marcha | Variáveis de ambiente (`MARCHA_API_KEY`) | Chave `mk_live_…` ou `mk_test_…`; nunca é salva no painel. A Marcha exige os dados reais do comprador. |
| Meta Pixel | `NEXT_PUBLIC_META_PIXEL_ID` | ID público usado para PageView, ViewContent, SelectPlan, InitiateCheckout e Purchase. |
| Meta CAPI | `META_PIXEL_ID`, `META_CAPI_ACCESS_TOKEN`, `META_GRAPH_API_VERSION` | Variáveis privadas do servidor. Purchase só é enviado depois da confirmação real do pagamento. |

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
| `POST /api/orders` | Valida carrinho, cria cobrança PIX na MarchaPay e devolve o QR Code. |
| `GET /api/orders/:id?customerToken=...` | Consulta o pedido e sincroniza o status do PIX. |
| `POST /api/webhooks/marcha?token=...` | Postback da MarchaPay (`order.paid`, etc.). |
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

## Marcha PIX em produção

O checkout cria uma cobrança avulsa em `POST /sellers/orders/`. A API Key nunca é enviada ao navegador: ela deve existir somente nas variáveis de ambiente da Netlify. Os produtos do catálogo local não possuem UUIDs de produto da Marcha; o servidor calcula o total a partir dos IDs/quantidades validados e envia `payment.gross_amount` em centavos.

| Variável | Uso |
| --- | --- |
| `MARCHA_API_KEY` | Chave `mk_test_...` ou `mk_live_...` criada em Configurações → API Keys. |
| `MARCHA_WEBHOOK_SECRET` | Segredo devolvido uma única vez ao cadastrar o webhook global. |
| `MARCHA_API_URL` | `https://api.somosmarcha.com/api/v1`. |

Cadastre na Marcha o webhook global `https://SEU-DOMINIO/api/webhooks/marcha`. Selecione `order.paid`, `order.expired`, `order.cancelled`, `order.refunded`, `order.chargeback` e `payment.approved`; copie o segredo retornado para `MARCHA_WEBHOOK_SECRET`.

O endpoint usa o corpo bruto e compara `X-Webhook-Signature` com `sha256=<HMAC-SHA256(raw_body, MARCHA_WEBHOOK_SECRET)>`. Também persiste e deduplica `X-Webhook-Event-Id`. Um pagamento só passa a `PAID` com status confiável da Marcha (webhook ou consulta no backend), nunca por uma ação do browser.

Para cobrança avulsa a Marcha exige `customer.name`, `customer.tax_id`, `customer.email`, `payment.gross_amount` (inteiro em centavos) e `payment`. CPF/CNPJ, nome e e-mail precisam ser do comprador real; não podem ser substituídos por dados da loja. `customer.phone` é opcional para a API, mas é solicitado para suporte. `tax_id_type` é calculado pelo servidor a partir de 11/14 dígitos. `items` não é enviado porque os produtos não foram cadastrados como produtos da Marcha.

A resposta usa `data.uuid` como ID Marcha e `data.pix.copy_and_paste` e `data.pix.qr_code_image_base64` para o PIX. O QR é o PNG Base64 retornado pela Marcha, sem geração local. Os status documentados incluem `PENDING`, `PROCESSING`, `PAID`, `REFUSED`, `REFUNDED`, `CANCELED`, `EXPIRED`, `MED` e `CHARGEBACK`.

Em produção Netlify, pedidos/leads, catálogo e configurações usam Netlify Blobs (`@netlify/blobs`), não o sistema de arquivos efêmero. O lead é salvo em `CHECKOUT_STARTED` antes da chamada à Marcha; o `checkoutId` do navegador é reservado de modo idempotente para impedir PIX duplicado após clique duplo/recarga.

1. Configure as variáveis acima e publique.
2. Use uma API Key `mk_test_...`, faça checkout com dados de teste válidos e confirme que QR/copia-e-cola vieram da Marcha.
3. Use o reenvio de entrega no painel da Marcha para validar assinatura, deduplicação e a transição para `PAID`.
4. Publique o vídeo tutorial existente como `public/tutorial.mp4`; o checkout pós-pagamento o reproduz quando esse arquivo estiver disponível.
