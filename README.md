# Igreja Primitiva Missionária — site + API Firebase

Backup do projeto do Worker `igrejaprimitivamissionaria` (Cloudflare Workers).
Site estático na raiz + API `/api/*` ligada ao Firebase (Firestore e Realtime Database).

## Estrutura

```
index.html          <- pagina inicial (servida na raiz)
styles.css          <- estilos
404.html            <- pagina de erro
wrangler.jsonc      <- configuracao do Worker (assets + rota /api/*)
package.json        <- fixa a versao do wrangler
.assetsignore       <- impede que src/, package.json etc. virem arquivos publicos
src/index.js        <- roteador: assets + /api/*
src/auth.js         <- JWT da conta de servico -> access token do Google
src/firestore.js    <- CRUD no Cloud Firestore (REST v1)
src/rtdb.js         <- Realtime Database (REST) — opcional
```

O `wrangler.jsonc` publica a raiz (`./`) como assets e desvia apenas `/api/*`
para o codigo do Worker.

## Rodar localmente

```bash
npm install
npx wrangler dev
```

## Publicar

```bash
npx wrangler deploy
```

## Secrets do Worker (runtime, nao build)

Em **Workers & Pages → igrejaprimitivamissionaria → Settings → Variables and Secrets**,
crie como **Secret**:

| Nome | De onde vem |
|---|---|
| `FIREBASE_PROJECT_ID` | Firebase Console → Project settings → General → Project ID |
| `FIREBASE_CLIENT_EMAIL` | JSON da conta de servico → `client_email` |
| `FIREBASE_PRIVATE_KEY` | JSON da conta de servico → `private_key` (com as quebras de linha; `\n` escapado tambem funciona) |
| `FIREBASE_DATABASE_URL` | *so se usar Realtime Database*: `https://<projeto>-default-rtdb.firebaseio.com` |
| `API_KEY` | *opcional*: se existir, a API exige o header `x-api-key` |
| `ADMIN_PASSWORD` | senha do painel administrativo |

Gere o JSON em: Firebase Console → Project settings → **Service accounts** → *Generate new private key*.
**Nunca** commite esse JSON no repositorio.

## Rotas da API

```
GET    /api/health
GET    /api/:colecao?limit=50
GET    /api/:colecao/:id
POST   /api/:colecao
PUT    /api/:colecao/:id          (substitui o documento)
PATCH  /api/:colecao/:id          (mescla campos)
DELETE /api/:colecao/:id
```

Teste depois do deploy:

```bash
curl https://igrejaprimitivamissionaria.com.br/api/health
curl https://igrejaprimitivamissionaria.com.br/api/membros
```

## Observacoes

- `not_found_handling: "single-page-application"` faz qualquer rota desconhecida devolver o
  `index.html` — bom para SPA, mas URLs erradas retornam 200.
- Os arquivos estaticos usam caminhos absolutos (`/styles.css`). Abrir o `index.html`
  direto pelo disco (`file://`) mostra a pagina **sem estilo**; para ver o site como ele
  e de verdade, rode `npx wrangler dev` ou acesse o dominio publicado.
- A conta de servico tem acesso total ao projeto Firebase. Se o site for publico, proteja
  a API com o secret `API_KEY` ou com Cloudflare Access antes de expor escrita.
