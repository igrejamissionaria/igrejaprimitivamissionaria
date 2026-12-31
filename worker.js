// Worker: assets + API publica + painel administrativo.
var TOKEN_URL = "https://oauth2.googleapis.com/token";
var SCOPE = "https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email";
var DB_URL = "https://cadastro2-8c567-default-rtdb.firebaseio.com";
var cached = { value: null, expiresAt: 0 };

var CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS",
  "access-control-allow-headers": "content-type,x-admin-password",
  "access-control-max-age": "86400"
};

// ---- WordPress.com: posts de missionarioadrianobezerracw.wordpress.com ----
var WP_SITE = "missionarioadrianobezerracw.wordpress.com";
var wpCache = { value: null, expiresAt: 0 };

async function wpPosts(limit) {
  var now = Date.now();
  if (wpCache.value && wpCache.expiresAt > now) return wpCache.value;

  var n = Math.max(1, Math.min(Number(limit) || 10, 30));
  var api = "https://public-api.wordpress.com/rest/v1.1/sites/" + WP_SITE +
    "/posts/?number=" + n + "&fields=ID,title,excerpt,date,URL,featured_image,author";

  var res = await fetch(api, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error("WordPress.com respondeu " + res.status);

  var data = await res.json();
  var posts = (data.posts || []).map(function (p) {
    return {
      id: p.ID,
      titulo: p.title || "",
      resumo: String(p.excerpt || "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim(),
      data: p.date || null,
      link: p.URL || null,
      imagem: p.featured_image || null,
      autor: p.author && p.author.name ? p.author.name : null
    };
  });

  wpCache = { value: posts, expiresAt: now + 5 * 60 * 1000 };
  return posts;
}

function wpEsc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function renderNoticias(posts) {
  var itens = posts.map(function (p) {
    var d = p.data ? new Date(p.data).toLocaleDateString("pt-BR") : "";
    return '<article class="card" style="margin-bottom:1rem">' +
      (p.imagem ? '<img src="' + wpEsc(p.imagem) + '" alt="" loading="lazy" style="max-width:100%;height:auto;border-radius:8px">' : "") +
      '<h2><a href="' + wpEsc(p.link) + '" target="_blank" rel="noopener">' + wpEsc(p.titulo) + '</a></h2>' +
      '<p class="meta">' + wpEsc(d) + (p.autor ? " - " + wpEsc(p.autor) : "") + '</p>' +
      '<p>' + wpEsc(p.resumo) + '</p>' +
      '</article>';
  }).join("");

  return '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>Noticias - Igreja Primitiva Missionaria</title>' +
    '<link rel="stylesheet" href="/styles.css">' +
    '</head><body><main style="width:min(820px,94vw);margin:0 auto;padding:2rem 0 4rem">' +
    '<h1>Noticias</h1>' +
    (itens || '<p>Nenhuma postagem publicada ainda.</p>') +
    '<p><a class="btn btn-outline" href="/">Voltar ao inicio</a></p>' +
    '</main></body></html>';
}


function b64url(input) {
  var bytes = typeof input === "string" ? new TextEncoder().encode(input) : new Uint8Array(input);
  var str = "";
  for (var i = 0; i < bytes.length; i++) str += String.fromCharCode(bytes[i]);
  return btoa(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function pemToBuffer(pem) {
  var normalized = String(pem).replace(/\\n/g, "\n");
  var body = normalized
    .replace(/-----BEGIN PRIVATE KEY-----/, "")
    .replace(/-----END PRIVATE KEY-----/, "")
    .replace(/\s+/g, "");
  var raw = atob(body);
  var buf = new Uint8Array(raw.length);
  for (var i = 0; i < raw.length; i++) buf[i] = raw.charCodeAt(i);
  return buf.buffer;
}

function credentials(env) {
  if (env.FIREBASE_SERVICE_ACCOUNT) {
    var sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT);
    return { email: sa.client_email, key: sa.private_key, project: sa.project_id, source: "FIREBASE_SERVICE_ACCOUNT" };
  }
  return { email: env.FIREBASE_CLIENT_EMAIL, key: env.FIREBASE_PRIVATE_KEY, project: null, source: "FIREBASE_CLIENT_EMAIL" };
}

async function getAccessToken(env) {
  var now = Math.floor(Date.now() / 1000);
  if (cached.value && cached.expiresAt - 60 > now) return cached.value;

  var creds = credentials(env);
  if (!creds.email || !creds.key) {
    throw new Error("Faltam credenciais do Firebase (FIREBASE_SERVICE_ACCOUNT ou FIREBASE_CLIENT_EMAIL/FIREBASE_PRIVATE_KEY).");
  }

  var header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  var claims = b64url(JSON.stringify({ iss: creds.email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 }));
  var unsigned = header + "." + claims;

  var key = await crypto.subtle.importKey("pkcs8", pemToBuffer(creds.key), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  var sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));

  var res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: unsigned + "." + b64url(sig) })
  });
  if (!res.ok) {
    var detail = await res.text();
    throw new Error("token do Google falhou (" + res.status + "): " + detail.slice(0, 300));
  }
  var data = await res.json();
  if (!data.access_token) throw new Error("Google nao devolveu access_token");
  cached = { value: data.access_token, expiresAt: now + (data.expires_in || 3600) };
  return cached.value;
}

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: Object.assign({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }, CORS)
  });
}

function dbBase(env) { return (env.FIREBASE_DATABASE_URL || DB_URL).replace(/\/+$/, ""); }

var FIELDS = {
  igrejas: ["nome", "pastor", "cep", "cidade", "endereco", "telefone", "email", "site", "descricao", "observacoes"],
  ministerios: ["nome", "lider", "igreja", "email", "telefone", "encontros", "descricao", "observacoes", "login"],
  galerias: ["titulo", "link", "capa", "descricao"],
  postagens: ["titulo", "autor", "resumo", "conteudo", "criadoEm"]
};

var hits = new Map();
function rateLimited(ip) {
  var now = Date.now();
  var win = 10 * 60 * 1000;
  var arr = (hits.get(ip) || []).filter(function (t) { return now - t < win; });
  if (arr.length >= 8) { hits.set(ip, arr); return true; }
  arr.push(now);
  hits.set(ip, arr);
  if (hits.size > 5000) hits.clear();
  return false;
}

function clean(collection, body) {
  var allowed = FIELDS[collection] || [];
  var doc = {};
  for (var i = 0; i < allowed.length; i++) {
    var k = allowed[i];
    var v = body[k];
    if (typeof v === "string" && v.trim()) doc[k] = v.trim().slice(0, 4000);
  }
  return doc;
}

function validate(collection, doc) {
  if (collection === "igrejas" && !doc.nome) return "informe o nome da igreja";
  if (collection === "ministerios" && (!doc.nome || !doc.lider)) return "informe o nome do ministerio e o lider";
  if (collection === "galerias" && (!doc.titulo || !doc.link)) return "informe o titulo e o link do album";
  if (collection === "postagens" && !doc.titulo) return "informe o titulo da postagem";
  if (doc.link && !/^https?:\/\//i.test(doc.link)) return "link invalido";
  if (doc.capa && !/^https?:\/\//i.test(doc.capa)) return "capa invalida";
  if (doc.site && !/^https?:\/\//i.test(doc.site)) return "site invalido";
  if (doc.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(doc.email)) return "email invalido";
  return null;
}

async function rtdb(env, path, init) {
  var token = await getAccessToken(env);
  var base = dbBase(env);
  var sep = path.indexOf("?") === -1 ? "?" : "&";

  var opts = Object.assign({}, init || {});
  opts.headers = Object.assign({ authorization: "Bearer " + token }, opts.headers || {});
  var res = await fetch(base + path, opts);
  if (res.status !== 401) return res;

  var opts2 = Object.assign({}, init || {});
  opts2.headers = Object.assign({}, opts2.headers || {});
  delete opts2.headers.authorization;
  return fetch(base + path + sep + "access_token=" + encodeURIComponent(token), opts2);
}

async function rtdbError(res) {
  var t = "";
  try { t = await res.text(); } catch (e) { t = ""; }
  return json({ error: "firebase " + res.status + ": " + t.slice(0, 300) }, 502);
}

async function listCollection(env, collection) {
  var res = await rtdb(env, "/" + collection + ".json");
  if (!res.ok) return rtdbError(res);
  var data = await res.json();
  var items = [];
  if (data && typeof data === "object") {
    Object.keys(data).forEach(function (id) {
      var v = data[id];
      if (v && typeof v === "object") { var copy = Object.assign({ id: id }, v); delete copy.senhaHash; items.push(copy); }
    });
  }
  items.sort(function (a, b) { return String(b.criadoEm || "").localeCompare(String(a.criadoEm || "")); });
  return json({ items: items });
}

async function prepararAcesso(request) {
  var raw = await request.text();
  if (raw.length > 20000) return { error: "payload muito grande" };
  var body;
  try { body = JSON.parse(raw); } catch (e) { return { error: "json invalido" }; }
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "json invalido" };
  var login = typeof body.login === "string" ? body.login.trim().toLowerCase() : "";
  var senha = typeof body.senha === "string" ? body.senha.trim() : "";
  delete body.senha;
  if (login && senha) {
    if (senha.length < 6) return { error: "a senha precisa ter ao menos 6 caracteres" };
    body.login = login;
    body.senhaHash = await hashSenha(login, senha);
  } else if (login) {
    body.login = login;
  }
  return { body: body };
}

async function createDoc(env, collection, request) {
  var body = request;
  if (typeof request.text === "function") {
    var raw = await request.text();
    if (raw.length > 20000) return json({ error: "payload muito grande" }, 413);
    try { body = JSON.parse(raw); } catch (e) { return json({ error: "json invalido" }, 400); }
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "json invalido" }, 400);
  var doc = clean(collection, body);
  if (body.senhaHash) doc.senhaHash = body.senhaHash;
  var problem = validate(collection, doc);
  if (problem) return json({ error: problem }, 400);
  if (!doc.criadoEm) doc.criadoEm = new Date().toISOString();
  var res = await rtdb(env, "/" + collection + ".json", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(doc)
  });
  if (!res.ok) return rtdbError(res);
  var out = await res.json();
  return json(Object.assign({ id: out && out.name }, doc), 201);
}

async function replaceDoc(env, collection, id, request) {
  var body = request;
  if (typeof request.text === "function") {
    var raw = await request.text();
    try { body = JSON.parse(raw); } catch (e) { return json({ error: "json invalido" }, 400); }
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "json invalido" }, 400);
  var doc = clean(collection, body);
  if (body.senhaHash) doc.senhaHash = body.senhaHash;
  if (collection === "ministerios" && !doc.senhaHash) {
    var cur = await rtdb(env, "/ministerios/" + id + ".json");
    if (cur.ok) { var cv = await cur.json(); if (cv && cv.senhaHash) doc.senhaHash = cv.senhaHash; }
  }
  var problem = validate(collection, doc);
  if (problem) return json({ error: problem }, 400);
  var res = await rtdb(env, "/" + collection + "/" + id + ".json", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(doc)
  });
  if (!res.ok) return rtdbError(res);
  return json(Object.assign({ id: id }, doc));
}

async function deleteDoc(env, collection, id) {
  var res = await rtdb(env, "/" + collection + "/" + id + ".json", { method: "DELETE" });
  if (!res.ok) return rtdbError(res);
  return json({ deleted: true, id: id });
}

function maskEmail(e) {
  if (!e) return null;
  var at = String(e).indexOf("@");
  if (at < 1) return "***";
  return String(e).slice(0, 3) + "***" + String(e).slice(at);
}




function b64urlDecode(s) {
  var t = String(s).replace(/-/g, "+").replace(/_/g, "/");
  while (t.length % 4) t += "=";
  return atob(t);
}

async function hashSenha(login, senha) {
  var d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("mp|" + login + "|" + senha));
  return Array.from(new Uint8Array(d)).map(function (b) { return b.toString(16).padStart(2, "0"); }).join("");
}

async function hmac(data, key) {
  var k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  var sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(data));
  return b64url(sig);
}

function signKey(env) { return "mp-acesso|" + (env.ADMIN_PASSWORD || "sem-chave"); }

async function issueToken(env, id) {
  var exp = Math.floor(Date.now() / 1000) + 43200;
  var body = b64url(JSON.stringify({ id: id, exp: exp }));
  return body + "." + (await hmac(body, signKey(env)));
}

async function verifyToken(env, token) {
  if (!token) return null;
  var parts = String(token).split(".");
  if (parts.length !== 2) return null;
  var expected = await hmac(parts[0], signKey(env));
  if (expected !== parts[1]) return null;
  var data;
  try { data = JSON.parse(b64urlDecode(parts[0])); } catch (e) { return null; }
  if (!data || !data.id || !data.exp) return null;
  if (data.exp < Math.floor(Date.now() / 1000)) return null;
  return data.id;
}

function bearer(request) {
  var h = request.headers.get("authorization") || "";
  return h.indexOf("Bearer ") === 0 ? h.slice(7) : "";
}

async function findMinisterioByLogin(env, login) {
  var res = await rtdb(env, "/ministerios.json");
  if (!res.ok) return null;
  var data = await res.json();
  if (!data || typeof data !== "object") return null;
  var found = null;
  Object.keys(data).forEach(function (id) {
    var v = data[id];
    if (v && typeof v === "object" && String(v.login || "").toLowerCase() === login) {
      found = Object.assign({ id: id }, v);
    }
  });
  return found;
}

async function getMinisterio(env, id) {
  var res = await rtdb(env, "/ministerios/" + id + ".json");
  if (!res.ok) return null;
  var v = await res.json();
  if (!v || typeof v !== "object") return null;
  return Object.assign({ id: id }, v);
}

function publicMinisterio(m) {
  var out = Object.assign({}, m);
  delete out.senhaHash;
  return out;
}

async function loginMinisterio(env, request) {
  var raw = await request.text();
  var body;
  try { body = JSON.parse(raw); } catch (e) { return json({ error: "json invalido" }, 400); }
  var login = String(body.login || "").trim().toLowerCase();
  var senha = String(body.senha || "");
  if (!login || !senha) return json({ error: "informe login e senha" }, 400);

  var m = await findMinisterioByLogin(env, login);
  if (!m || !m.senhaHash) return json({ error: "login ou senha incorretos" }, 401);

  var hash = await hashSenha(login, senha);
  if (hash !== m.senhaHash) return json({ error: "login ou senha incorretos" }, 401);

  var token = await issueToken(env, m.id);
  return json({ token: token, id: m.id, nome: m.nome || "", expiraEmHoras: 12 });
}

async function minhaConta(env, request, method) {
  var id = await verifyToken(env, bearer(request));
  if (!id) return json({ error: "sessao invalida ou expirada" }, 401);

  var atual = await getMinisterio(env, id);
  if (!atual) return json({ error: "cadastro nao encontrado" }, 404);

  if (method === "GET") return json({ item: publicMinisterio(atual) });

  var raw = await request.text();
  if (raw.length > 20000) return json({ error: "payload muito grande" }, 413);
  var body;
  try { body = JSON.parse(raw); } catch (e) { return json({ error: "json invalido" }, 400); }

  var doc = clean("ministerios", body);
  delete doc.login;

  if (!doc.nome || !doc.lider) return json({ error: "nome do ministerio e lider sao obrigatorios" }, 400);

  var allowed = FIELDS.ministerios;
  for (var i = 0; i < allowed.length; i++) {
    var k = allowed[i];
    if (k === "login") continue;
    var tinha = atual[k] && String(atual[k]).trim();
    var veio = doc[k] && String(doc[k]).trim();
    if (tinha && !veio) doc[k] = atual[k];
  }

  doc.login = atual.login;
  if (atual.senhaHash) doc.senhaHash = atual.senhaHash;
  if (atual.criadoEm) doc.criadoEm = atual.criadoEm;

  var res = await rtdb(env, "/ministerios/" + id + ".json", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(doc)
  });
  if (!res.ok) return rtdbError(res);
  return json({ item: publicMinisterio(Object.assign({ id: id }, doc)) });
}

var ADMIN_HTML = [
'<!DOCTYPE html>',
'<html lang="pt-BR"><head><meta charset="UTF-8">',
'<meta name="viewport" content="width=device-width, initial-scale=1">',
'<title>Painel administrativo</title>',
'<meta name="robots" content="noindex,nofollow">',
'<link rel="stylesheet" href="/styles.css">',
'<style>',
'.admin{width:min(920px,94vw);margin:0 auto;padding:2rem 0 4rem}',
'.admin-head{display:flex;justify-content:space-between;align-items:center;gap:1rem;flex-wrap:wrap;margin-bottom:1.5rem}',
'.admin-head h1{font-size:1.4rem;margin:0}',
'.tabs{display:flex;gap:.4rem;flex-wrap:wrap;margin-bottom:1.5rem;border-bottom:1px solid var(--line);padding-bottom:.75rem}',
'.tabs button{font:inherit;font-size:.92rem;padding:.5rem .9rem;border:1px solid var(--line);background:#fff;border-radius:6px;cursor:pointer;color:var(--muted)}',
'.tabs button.on{background:var(--accent);border-color:var(--accent);color:#fff;font-weight:600}',
'.row{display:flex;justify-content:space-between;align-items:flex-start;gap:.75rem}',
'.row .grow{flex:1;min-width:0}',
'.acts{display:flex;gap:.4rem;flex:0 0 auto}',
'.mini{font:inherit;font-size:.82rem;padding:.35rem .7rem;border:1px solid var(--line);color:var(--ink);background:#fff;border-radius:6px;cursor:pointer}',
'.mini:hover{border-color:var(--accent);color:var(--accent)}',
'.del{font:inherit;font-size:.82rem;padding:.35rem .7rem;border:1px solid #a3271f;color:#a3271f;background:#fff;border-radius:6px;cursor:pointer}',
'.del:hover{background:#a3271f;color:#fff}',
'.card{margin-bottom:.75rem}',
'.card h3{margin:0 0 .25rem}',
'.card .meta{margin:0;font-size:.86rem;color:var(--muted)}',
'.login{max-width:420px;margin:4rem auto}',
'#editor{border:2px solid var(--accent);border-radius:10px;padding:1rem;margin-bottom:1.5rem;background:#fff}',
'#editor h3{margin:0 0 .75rem;font-size:1rem}',
'</style></head><body><div class="admin">',
'<div class="admin-head"><h1>Painel administrativo</h1><a class="btn btn-outline" href="/">Ver o site</a></div>',
'<div id="login" class="login"><form id="login-form" class="form">',
'<div class="field"><label for="pw">Senha de administrador</label><input id="pw" type="password" autocomplete="current-password" required></div>',
'<div class="btn-row"><button class="btn" type="submit">Entrar</button></div>',
'<p class="form-msg" id="login-msg" role="status" aria-live="polite"></p></form></div>',
'<div id="panel" hidden>',
'<div class="tabs">',
'<button type="button" data-tab="postagens" class="on">Postagens</button>',
'<button type="button" data-tab="igrejas">Igrejas</button>',
'<button type="button" data-tab="ministerios">Ministerios</button>',
'<button type="button" data-tab="galerias">Galerias</button>',
'<button type="button" id="logout" style="margin-left:auto">Sair</button>',
'</div>',
'<div id="editor" hidden></div>',
'<section data-panel="postagens"><div class="btn-row" style="margin:0 0 1rem"><button class="btn" type="button" data-new="postagens">Nova postagem</button></div><div id="list-postagens"></div></section>',
'<section data-panel="igrejas" hidden><div class="btn-row" style="margin:0 0 1rem"><button class="btn" type="button" data-new="igrejas">Nova igreja</button></div><div id="list-igrejas"></div></section>',
'<section data-panel="ministerios" hidden><div class="btn-row" style="margin:0 0 1rem"><button class="btn" type="button" data-new="ministerios">Novo ministerio</button></div><div id="list-ministerios"></div></section>',
'<section data-panel="galerias" hidden><div class="btn-row" style="margin:0 0 1rem"><button class="btn" type="button" data-new="galerias">Nova galeria</button></div><div id="list-galerias"></div></section>',
'</div></div>',
'<script>',
'(function(){',
'"use strict";',
'var pw = sessionStorage.getItem("adminPw") || "";',
'var $ = function(s){ return document.querySelector(s); };',
'var SPEC = {',
'postagens: [["titulo","Titulo",1],["autor","Autor / ministerio"],["resumo","Resumo"],["conteudo","Conteudo","area"]],',
'igrejas: [["nome","Nome da igreja",1],["pastor","Pastor / responsavel"],["cep","CEP"],["cidade","Cidade / UF"],["endereco","Endereco"],["bairro","Bairro"],["numero","Numero / complemento"],["telefone","Telefone"],["email","E-mail"],["site","Site"],["descricao","Descricao","area"],["observacoes","Observacoes da lideranca","area"]],',
'ministerios: [["nome","Nome do ministerio",1],["lider","Lider responsavel",1],["igreja","Igreja"],["email","E-mail"],["telefone","Telefone"],["encontros","Encontros"],["descricao","Descricao","area"],["observacoes","Observacoes da lideranca","area"],["login","Login de acesso"],["senha","Senha de acesso (vazio = manter)"]],,',
'galerias: [["titulo","Titulo",1],["link","Link do album",1],["capa","URL da capa"],["descricao","Descricao","area"]]',
'};',
'var cache = {};',
'var editing = null;',
'function esc(v){ return String(v==null?"":v).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/\x27/g,"&#39;"); }',
'function api(path, opts){',
'opts = opts || {};',
'opts.headers = Object.assign({"x-admin-password": pw}, opts.headers || {});',
'return fetch("/api/admin" + path, opts).then(function(r){',
'return r.json().catch(function(){ return {}; }).then(function(d){',
'if(!r.ok) throw new Error(d.error || ("HTTP " + r.status));',
'return d; }); }); }',
'function show(){ $("#login").hidden = true; $("#panel").hidden = false;',
'["postagens","igrejas","ministerios","galerias"].forEach(load); }',
'function load(col){',
'var box = $("#list-" + col); if(!box) return;',
'box.innerHTML = "<p class=\\"empty\\">Carregando...</p>";',
'api("/" + col).then(function(d){',
'cache[col] = d.items || [];',
'if(!cache[col].length){ box.innerHTML = "<p class=\\"empty\\">Nada aqui ainda.</p>"; return; }',
'box.innerHTML = cache[col].map(function(it){',
'var title = it.titulo || it.nome || "(sem titulo)";',
'var sub = it.autor || it.pastor || it.lider || it.link || "";',
'var extra = it.resumo || it.cidade || it.descricao || ""; if (it.observacoes) extra = (extra ? extra + " — " : "") + "Obs: " + it.observacoes;',
'return "<div class=\\"card\\"><div class=\\"row\\"><div class=\\"grow\\"><h3>" + esc(title) + "</h3>" +',
'(sub ? "<p class=\\"meta\\">" + esc(sub) + "</p>" : "") +',
'(extra ? "<p class=\\"meta\\">" + esc(extra) + "</p>" : "") +',
'"</div><div class=\\"acts\\"><button class=\\"mini\\" data-edit=\\"" + col + "\\" data-id=\\"" + esc(it.id) + "\\">Editar</button>" +',
'"<button class=\\"del\\" data-col=\\"" + col + "\\" data-id=\\"" + esc(it.id) + "\\">Excluir</button></div></div></div>";',
'}).join("");',
'}).catch(function(e){ box.innerHTML = "<p class=\\"empty\\">Erro: " + esc(e.message) + "</p>"; }); }',
'function openEditor(col, item){',
'editing = { col: col, id: item ? item.id : null };',
'var fields = SPEC[col] || [];',
'var html = "<h3>" + (item ? "Editar" : "Novo") + " - " + col + "</h3><form id=\\"editor-form\\" class=\\"form\\" style=\\"max-width:none;border:0;padding:0\\">";',
'fields.forEach(function(f){',
'var val = item && item[f[0]] ? String(item[f[0]]) : "";',
'html += "<div class=\\"field\\"><label for=\\"e-" + f[0] + "\\">" + f[1] + (f[2]===1 ? " *" : "") + "</label>";',
'html += f[2]==="area"',
'? "<textarea id=\\"e-" + f[0] + "\\" name=\\"" + f[0] + "\\" rows=\\"4\\">" + esc(val) + "</textarea>"',
': "<input id=\\"e-" + f[0] + "\\" name=\\"" + f[0] + "\\" type=\\"text\\" value=\\"" + esc(val) + "\\">";',
'html += "</div>";',
'});',
'html += "<div class=\\"btn-row\\"><button class=\\"btn\\" type=\\"submit\\">" + (item ? "Salvar alteracoes" : "Criar") + "</button>";',
'html += "<button class=\\"btn btn-outline\\" type=\\"button\\" id=\\"cancelar\\">Cancelar</button></div>";',
'html += "<p class=\\"form-msg\\" id=\\"editor-msg\\"></p></form>";',
'$("#editor").innerHTML = html;',
'$("#editor").hidden = false;',
'$("#cancelar").addEventListener("click", function(){ $("#editor").hidden = true; editing = null; });',
'$("#editor-form").addEventListener("submit", save);',
'$("#editor").scrollIntoView({ behavior: "smooth", block: "start" });',
'}',
'function save(e){',
'e.preventDefault();',
'var f = e.currentTarget;',
'var msg = $("#editor-msg");',
'var data = {};',
'new FormData(f).forEach(function(v,k){ if(String(v).trim()) data[k] = String(v).trim(); });',
'var btn = f.querySelector("button[type=submit]");',
'btn.disabled = true;',
'msg.textContent = "Salvando..."; msg.className = "form-msg";',
'var col = editing.col;',
'var url = "/" + col + (editing.id ? "/" + editing.id : "");',
'api(url, { method: editing.id ? "PUT" : "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify(data) })',
'.then(function(){ msg.textContent = "Salvo."; msg.className = "form-msg ok"; $("#editor").hidden = true; editing = null; load(col); })',
'.catch(function(err){ msg.textContent = "Erro: " + err.message; msg.className = "form-msg error"; })',
'.then(function(){ btn.disabled = false; });',
'}',
'document.addEventListener("click", function(e){',
'var ed = e.target.closest("[data-edit]");',
'if(ed){',
'var col = ed.getAttribute("data-edit"), id = ed.getAttribute("data-id");',
'var item = (cache[col] || []).filter(function(x){ return x.id === id; })[0];',
'openEditor(col, item);',
'return;',
'}',
'var nw = e.target.closest("[data-new]");',
'if(nw){ openEditor(nw.getAttribute("data-new"), null); return; }',
'var b = e.target.closest(".del"); if(!b) return;',
'if(!confirm("Excluir este item? Nao da para desfazer.")) return;',
'api("/" + b.getAttribute("data-col") + "/" + b.getAttribute("data-id"), { method: "DELETE" })',
'.then(function(){ load(b.getAttribute("data-col")); })',
'.catch(function(err){ alert("Erro ao excluir: " + err.message); }); });',
'$("#login-form").addEventListener("submit", function(e){',
'e.preventDefault(); var msg = $("#login-msg"); pw = $("#pw").value;',
'msg.textContent = "Verificando..."; msg.className = "form-msg";',
'api("/session").then(function(){ sessionStorage.setItem("adminPw", pw); msg.textContent = ""; show(); })',
'.catch(function(err){ msg.textContent = "Senha incorreta ou admin nao configurado. (" + err.message + ")";',
'msg.className = "form-msg error"; pw = ""; }); });',
'$("#logout").addEventListener("click", function(){',
'sessionStorage.removeItem("adminPw"); pw = ""; $("#panel").hidden = true; $("#login").hidden = false; $("#pw").value = ""; });',
'document.querySelectorAll(".tabs button[data-tab]").forEach(function(b){',
'b.addEventListener("click", function(){',
'document.querySelectorAll(".tabs button[data-tab]").forEach(function(x){ x.classList.remove("on"); });',
'b.classList.add("on");',
'document.querySelectorAll("[data-panel]").forEach(function(s){ s.hidden = s.getAttribute("data-panel") !== b.getAttribute("data-tab"); }); }); });',
'if(pw){ api("/session").then(show).catch(function(){ sessionStorage.removeItem("adminPw"); pw = ""; }); }',
'})();',
'<\/script></body></html>'
].join("\n");

var worker_default = {
  async fetch(request, env) {
    var url = new URL(request.url);
    var path = url.pathname;
    var method = request.method.toUpperCase();

    if (path === "/admin" || path === "/admin/") {
      return new Response(ADMIN_HTML, {
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" }
      });
    }

        if (path === "/noticias" || path === "/noticias/") {
      try {
        return new Response(renderNoticias(await wpPosts(12)), {
          headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300" }
        });
      } catch (e) {
        return new Response("Nao foi possivel carregar as noticias agora.", {
          status: 502, headers: { "content-type": "text/plain; charset=utf-8" }
        });
      }
    }


    if (path.indexOf("/api/") !== 0) {
      return env.ASSETS ? env.ASSETS.fetch(request) : new Response("Not found", { status: 404 });
    }

    if (method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

    if (path === "/api/entrar" && method === "POST") {
      try { return await loginMinisterio(env, request); }
      catch (e) { return json({ error: String(e && e.message ? e.message : e) }, 500); }
    }

    if (path === "/api/minha-conta") {
      try { return await minhaConta(env, request, method); }
      catch (e) { return json({ error: String(e && e.message ? e.message : e) }, 500); }
    }

    if (path.indexOf("/api/admin/") === 0) {
      if (!env.ADMIN_PASSWORD) return json({ error: "ADMIN_PASSWORD nao configurado no Worker" }, 500);
      if ((request.headers.get("x-admin-password") || "") !== env.ADMIN_PASSWORD) return json({ error: "senha incorreta" }, 401);
      if (path === "/api/admin/session") return json({ ok: true });
      var am = path.match(/^\/api\/admin\/(igrejas|ministerios|galerias|postagens)(?:\/([A-Za-z0-9_-]{1,80}))?\/?$/);
      if (!am) return json({ error: "not found" }, 404);
      var acol = am[1], aid = am[2];
      try {
        if (!aid) {
          if (method === "GET") return await listCollection(env, acol);
          if (method === "POST") { if (acol === "ministerios") { var pb = await prepararAcesso(request); if (pb.error) return json({ error: pb.error }, 400); return await createDoc(env, acol, pb.body); } return await createDoc(env, acol, request); }
          return json({ error: "method not allowed" }, 405);
        }
        if (method === "PUT") { if (acol === "ministerios") { var ub = await prepararAcesso(request); if (ub.error) return json({ error: ub.error }, 400); return await replaceDoc(env, acol, aid, ub.body); } return await replaceDoc(env, acol, aid, request); }
        if (method === "DELETE") return await deleteDoc(env, acol, aid);
        return json({ error: "method not allowed" }, 405);
      } catch (e) { return json({ error: String(e && e.message ? e.message : e) }, 500); }
    }

    if (path.indexOf("/api/db/") === 0) {
      var pw = request.headers.get("x-admin-password") || "";
      if (!env.ADMIN_PASSWORD || pw !== env.ADMIN_PASSWORD) return json({ error: "unauthorized" }, 401);
      var body;
      if (method === "POST" || method === "PUT" || method === "PATCH") body = await request.text();
      var token;
      try { token = await getAccessToken(env); } catch (e) { return json({ error: String(e.message || e) }, 500); }
      var res = await fetch(dbBase(env) + path.slice("/api/db".length) + url.search, {
        method: method,
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: body
      });
      return new Response(await res.text(), {
        status: res.status,
        headers: Object.assign({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }, CORS)
      });
    }

    if (path === "/api/health") return json({ ok: true, service: "igrejaprimitivamissionaria" });
    if (path === "/api/wp/posts") {
      try { return json({ items: await wpPosts(Number(url.searchParams.get("limit") || 10)) }); }
      catch (e) { return json({ error: String(e && e.message ? e.message : e) }, 502); }
    }


    var match = path.match(/^\/api\/(igrejas|ministerios|galerias|postagens)\/?$/);
    if (match) {
      var collection = match[1];
      try {
        if (method === "GET") { if (collection === "igrejas" || collection === "ministerios") { if (!env.ADMIN_PASSWORD || (request.headers.get("x-admin-password") || "") !== env.ADMIN_PASSWORD) return json({ error: "unauthorized" }, 401); } return await listCollection(env, collection); }
        if (method === "POST") {
          if (collection === "postagens") return json({ error: "somente leitura" }, 405);
          var ip = request.headers.get("cf-connecting-ip") || "unknown";
          if (rateLimited(ip)) return json({ error: "muitos envios, tente mais tarde" }, 429);
          if (collection === "ministerios") {
            var pb = await prepararAcesso(request);
            if (pb.error) return json({ error: pb.error }, 400);
            if (pb.body.login && !pb.body.senhaHash) return json({ error: "informe login e senha juntos" }, 400);
            if (pb.body.login) {
              var dup = await findMinisterioByLogin(env, pb.body.login);
              if (dup) return json({ error: "esse login ja esta em uso, escolha outro" }, 409);
            }
            return await createDoc(env, collection, pb.body);
          }
          return await createDoc(env, collection, request);
        }
        return json({ error: "method not allowed" }, 405);
      } catch (e) { return json({ error: String(e && e.message ? e.message : e) }, 500); }
    }

    return json({ error: "not found" }, 404);
  }
};

export { worker_default as default };
