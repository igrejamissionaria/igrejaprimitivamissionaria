// Worker: serve o site estatico (index.html na raiz) e expoe uma API /api/* ligada ao Firebase.
// Rotas:
//   GET    /api/health
//   GET    /api/:colecao?limit=50
//   GET    /api/:colecao/:id
//   POST   /api/:colecao
//   PUT    /api/:colecao/:id          (substitui o documento)
//   PATCH  /api/:colecao/:id          (mescla campos)
//   DELETE /api/:colecao/:id

import { getDoc, listDocs, addDoc, setDoc, deleteDoc } from "./firestore.js";

const FALLBACK_HTML = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Igreja Primitiva Missionaria</title>
  <style>
    body { font-family: system-ui, sans-serif; display: grid; place-items: center;
           min-height: 100vh; margin: 0; background: #0f172a; color: #e2e8f0; text-align: center; }
    h1 { font-size: 1.5rem; margin: 0 0 .5rem; }
    p { color: #94a3b8; margin: 0; }
  </style>
</head>
<body>
  <main>
    <h1>Igreja Primitiva Missionaria</h1>
    <p>Dominio ativo. Conecte o repositorio do GitHub para publicar o site.</p>
  </main>
</body>
</html>`;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Api-Key",
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS });
    }

    // Tudo que nao e /api/* vai para os assets estaticos (index.html etc.)
    if (!url.pathname.startsWith("/api/")) {
      if (env.ASSETS) return env.ASSETS.fetch(request);
      return new Response(FALLBACK_HTML, {
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });
    }

    // Protecao opcional: se o secret API_KEY existir, o header x-api-key passa a ser exigido.
    if (env.API_KEY && request.headers.get("x-api-key") !== env.API_KEY) {
      return json({ error: "unauthorized" }, 401);
    }

    const parts = url.pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean);

    try {
      if (parts.length === 0 || (parts.length === 1 && parts[0] === "health")) {
        return json({ ok: true, project: env.FIREBASE_PROJECT_ID ?? null });
      }

      const [collection, id] = parts;

      if (request.method === "GET" && !id) {
        const limit = Math.min(Number(url.searchParams.get("limit") ?? 50), 300);
        return json({ items: await listDocs(env, collection, { limit }) });
      }

      if (request.method === "GET" && id) {
        const doc = await getDoc(env, `${collection}/${id}`);
        return doc ? json(doc) : json({ error: "not found" }, 404);
      }

      if (request.method === "POST" && !id) {
        const body = await request.json();
        return json(await addDoc(env, collection, body), 201);
      }

      if ((request.method === "PUT" || request.method === "PATCH") && id) {
        const body = await request.json();
        return json(
          await setDoc(env, `${collection}/${id}`, body, {
            merge: request.method === "PATCH",
          })
        );
      }

      if (request.method === "DELETE" && id) {
        await deleteDoc(env, `${collection}/${id}`);
        return json({ deleted: true });
      }

      return json({ error: "method not allowed" }, 405);
    } catch (err) {
      return json({ error: String(err?.message ?? err) }, 500);
    }
  },
};
