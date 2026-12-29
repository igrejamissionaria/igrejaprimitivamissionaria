// Acesso ao Realtime Database pela API REST.
// Requer o secret FIREBASE_DATABASE_URL, ex.: https://meu-projeto-default-rtdb.firebaseio.com

import { getAccessToken } from "./auth.js";

function databaseBase(env) {
  const url = env.FIREBASE_DATABASE_URL;
  if (!url) throw new Error("Falta o secret FIREBASE_DATABASE_URL no Worker.");
  return url.replace(/\/+$/, "");
}

async function call(env, path, init = {}) {
  const token = await getAccessToken(env);
  const clean = path.replace(/^\/+/, "").replace(/\/+$/, "");
  const res = await fetch(`${databaseBase(env)}/${clean}.json`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });

  const text = await res.text();
  if (!res.ok) throw new Error(`Realtime Database ${res.status}: ${text}`);
  return text ? JSON.parse(text) : null;
}

export const rtdbGet = (env, path) => call(env, path);

export const rtdbSet = (env, path, value) =>
  call(env, path, { method: "PUT", body: JSON.stringify(value) });

export const rtdbUpdate = (env, path, value) =>
  call(env, path, { method: "PATCH", body: JSON.stringify(value) });

export const rtdbPush = (env, path, value) =>
  call(env, path, { method: "POST", body: JSON.stringify(value) });

export const rtdbDelete = (env, path) => call(env, path, { method: "DELETE" });
