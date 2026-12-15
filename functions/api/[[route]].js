// Cloudflare Pages : fait tourner SANS LES MODIFIER les fonctions de api/*.js (écrites pour Vercel) — 2026-12-15.
// Cette page traduit seulement la requête et la réponse (req.query, req.body, res.status, res.redirect…).
// Une nouvelle route dans api/ doit être ajoutée dans ROUTES ci-dessous.
import confirmer from "../../api/confirmer.js";
import d from "../../api/d.js";
import inscription from "../../api/inscription.js";
import p from "../../api/p.js";
import r from "../../api/r.js";
import sante from "../../api/sante.js";
import stats from "../../api/stats.js";

const ROUTES = { confirmer, d, inscription, p, r, sante, stats };
const MAX_CORPS = 100_000; // caractères : les formulaires font moins de 1 Ko

async function lireCorps(request) {
  if (request.method === "GET" || request.method === "HEAD" || request.method === "OPTIONS") return undefined;
  const type = (request.headers.get("content-type") || "").toLowerCase();
  const brut = await request.text();
  if (brut.length > MAX_CORPS) throw new RangeError("corps trop long");
  if (type.includes("application/json")) return brut ? JSON.parse(brut) : {};
  if (type.includes("application/x-www-form-urlencoded")) return Object.fromEntries(new URLSearchParams(brut));
  return brut || undefined;
}

export async function onRequest({ request, params }) {
  const nom = (params.route || []).join("/");
  const route = Object.hasOwn(ROUTES, nom) ? ROUTES[nom] : null;
  if (!route) return new Response("Page introuvable", { status: 404, headers: { "Cache-Control": "no-store" } });

  const url = new URL(request.url);
  const headers = Object.fromEntries(request.headers);
  // Vraie adresse du visiteur vue par Cloudflare (limite anti-abus du formulaire, _lib.js ipHash)
  headers["x-forwarded-for"] = request.headers.get("cf-connecting-ip") || "";

  let body;
  try { body = await lireCorps(request); }
  catch (e) { return new Response("Requête invalide", { status: e instanceof RangeError ? 413 : 400 }); }

  const req = { method: request.method, url: url.pathname + url.search, headers, query: Object.fromEntries(url.searchParams), body };

  const h = new Headers();
  let fini = null;
  const res = {
    statusCode: 200,
    setHeader(n, v) { h.set(n, String(v)); return res; },
    getHeader(n) { return h.get(n) ?? undefined; },
    status(c) { res.statusCode = c; return res; },
    json(o) { if (!h.has("content-type")) h.set("Content-Type", "application/json; charset=utf-8"); return res.end(JSON.stringify(o)); },
    send(x) { if (!h.has("content-type")) h.set("Content-Type", "text/html; charset=utf-8"); return res.end(x); },
    redirect(c, u) { res.statusCode = c; h.set("Location", u); return res.end(); },
    end(x) {
      const vide = request.method === "HEAD" || [204, 304].includes(res.statusCode) || x === undefined;
      fini = new Response(vide ? null : x, { status: res.statusCode, headers: h });
      return res;
    }
  };
  try { await route(req, res); }
  catch (e) { console.error("api/" + nom, e && e.message); fini = null; }
  return fini || new Response("Une erreur est survenue.", { status: 500, headers: { "Cache-Control": "no-store" } });
}
