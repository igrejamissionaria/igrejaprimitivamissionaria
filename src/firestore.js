// Acesso ao Cloud Firestore pela API REST v1.
// Nao usa o SDK do Firebase (que depende de Node), entao roda em Workers sem nodejs_compat.

import { getAccessToken } from "./auth.js";

const HOST = "https://firestore.googleapis.com/v1";

function documentsBase(env) {
  const projectId = env.FIREBASE_PROJECT_ID;
  if (!projectId) throw new Error("Falta o secret FIREBASE_PROJECT_ID no Worker.");
  return `${HOST}/projects/${projectId}/databases/(default)/documents`;
}

async function call(env, path, init = {}) {
  const token = await getAccessToken(env);
  const res = await fetch(`${documentsBase(env)}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });

  const text = await res.text();
  if (!res.ok) throw new Error(`Firestore ${res.status}: ${text}`);
  return text ? JSON.parse(text) : null;
}

// --- conversao entre JS e os tipos do Firestore ---

export function encodeValue(value) {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") {
    return Number.isInteger(value)
      ? { integerValue: String(value) }
      : { doubleValue: value };
  }
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encodeValue) } };
  if (typeof value === "object") return { mapValue: { fields: encodeFields(value) } };
  throw new Error(`Tipo nao suportado: ${typeof value}`);
}

export function encodeFields(obj) {
  const fields = {};
  for (const [key, value] of Object.entries(obj ?? {})) {
    if (value === undefined) continue;
    fields[key] = encodeValue(value);
  }
  return fields;
}

export function decodeValue(v) {
  if (!v || typeof v !== "object") return null;
  if ("nullValue" in v) return null;
  if ("stringValue" in v) return v.stringValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("timestampValue" in v) return v.timestampValue;
  if ("referenceValue" in v) return v.referenceValue;
  if ("geoPointValue" in v) return v.geoPointValue;
  if ("bytesValue" in v) return v.bytesValue;
  if ("arrayValue" in v) return (v.arrayValue.values ?? []).map(decodeValue);
  if ("mapValue" in v) return decodeFields(v.mapValue.fields ?? {});
  return null;
}

export function decodeFields(fields) {
  const out = {};
  for (const [key, value] of Object.entries(fields ?? {})) {
    out[key] = decodeValue(value);
  }
  return out;
}

function toDoc(doc) {
  if (!doc || !doc.name) return null;
  return { id: doc.name.split("/").pop(), ...decodeFields(doc.fields ?? {}) };
}

// --- operacoes ---

export async function getDoc(env, path) {
  try {
    return toDoc(await call(env, `/${path}`));
  } catch (err) {
    if (String(err.message).startsWith("Firestore 404")) return null;
    throw err;
  }
}

export async function listDocs(env, collection, { limit = 50 } = {}) {
  const body = await call(env, `/${collection}?pageSize=${limit}`);
  return (body?.documents ?? []).map(toDoc);
}

export async function addDoc(env, collection, data) {
  const doc = await call(env, `/${collection}`, {
    method: "POST",
    body: JSON.stringify({ fields: encodeFields(data) }),
  });
  return toDoc(doc);
}

export async function setDoc(env, path, data, { merge = false } = {}) {
  let qs = "";
  if (merge) {
    const mask = Object.keys(data)
      .map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`)
      .join("&");
    if (mask) qs = `?${mask}`;
  }
  const doc = await call(env, `/${path}${qs}`, {
    method: "PATCH",
    body: JSON.stringify({ fields: encodeFields(data) }),
  });
  return toDoc(doc);
}

export async function deleteDoc(env, path) {
  await call(env, `/${path}`, { method: "DELETE" });
  return true;
}

export async function queryEq(env, collection, field, value, { limit = 50 } = {}) {
  const rows = await call(env, ":runQuery", {
    method: "POST",
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: collection }],
        where: {
          fieldFilter: {
            field: { fieldPath: field },
            op: "EQUAL",
            value: encodeValue(value),
          },
        },
        limit,
      },
    }),
  });
  return (rows ?? []).filter((r) => r.document).map((r) => toDoc(r.document));
}
