// Démo PRIVÉE d'un prospect (2026-12-03) : /api/p?k=<clé>  (page)  et  /api/p?k=<clé>&f=img/<fichier>  (ses images).
// La page et ses photos sont dans le stockage privé (base Redis Upstash du projet, jamais dans ce dépôt public),
// déposées par outils-newsletter/demo/publier_demo_prospect.py, et effacées d'office par Redis 30 jours après le dépôt (EXPIRE).
// Sans la clé (32 caractères aléatoires), rien n'est trouvable : Redis ne range la démo que sous l'empreinte SHA-256 de la clé.
// Ouverture de la page par un vrai navigateur : même suivi que /api/d (Redis « demo:<id> » + Notion « Démo ouverte le »
// sur la ligne dont « Id démo » = id), robots et scanners des messageries filtrés.
// Réglages (variables d'environnement Vercel, jamais dans le dépôt) : base Redis déjà branchée (voir _lib.js),
// NOTION_TOKEN_DEMO, NOTION_PROSPECTS_DS (facultatif).
const crypto = require("crypto");
const L = require("./_lib.js");

const ROBOTS = /bot|crawl|spider|preview|scanner|curl|wget|python|httpclient|proofpoint|mimecast|barracuda|safelinks|urldefense/i; // = d.js
const CLE_OK = /^[A-Za-z0-9_-]{24,64}$/;
const FICHIER_OK = /^img\/(?:design\/)?[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.(?:jpg|png)$/;
const ID_OK = /^[A-Za-z0-9]{6,16}$/; // = d.js
const NOTION_DS = process.env.NOTION_PROSPECTS_DS || "a958e521-93f2-4163-a7e2-906a14ba8d5f";
const NOTION_API = process.env.NOTION_API_BASE || "https://api.notion.com"; // modifiable pour les tests locaux
const DELAI_MS = 2500;
const DOUZE_MOIS = 365 * 24 * 3600;
const TYPES = { jpg: "image/jpeg", png: "image/png" };

const empreinte = (k) => crypto.createHash("sha256").update("bigp-prive:" + k).digest("hex").slice(0, 40);

function vraiNavigateur(req) { // = d.js
  const ua = req.headers["user-agent"] || "";
  return req.method === "GET" && ua.length > 0 && !ROBOTS.test(ua) && !!req.headers["accept-language"];
}

async function noterRedis(id, maintenant) { // = d.js (même clé « demo:<id> » : un seul compteur par prospect)
  const k = "demo:" + id;
  const premiere = await L.redis(["HSETNX", k, "premier_clic", maintenant]); // 1 = toute première ouverture (2026-12-15 : sert à l'alerte)
  await L.redis(["HSET", k, "dernier_clic", maintenant]);
  await L.redis(["HINCRBY", k, "clics", 1]);
  await L.redis(["HSET", k, "variante", "B-privee"]);
  await L.redis(["EXPIRE", k, DOUZE_MOIS]);
  return premiere === 1;
}

// 2026-12-15 (décision de Pharrell du 15/12) : alerte immédiate à la PREMIÈRE ouverture d'une démo privée,
// pour appeler ou écrire à l'agence sous 24 h. Inactive tant que ALERTE_OUVERTURE_A et ALERTE_OUVERTURE_DE
// (variables Vercel ; expéditeur = une adresse d'un domaine vérifié chez Resend) ne sont pas réglées.
async function alerterOuverture(id, maintenant, m) {
  const a = process.env.ALERTE_OUVERTURE_A, de = process.env.ALERTE_OUVERTURE_DE;
  if (!a || !de || !process.env.RESEND_API_KEY) return;
  const qui = (m && m.nom) ? String(m.nom).slice(0, 80) : "id " + id;
  const heure = new Date(maintenant).toLocaleString("fr-BE", { timeZone: "Europe/Brussels" });
  const r = await L.resend("POST", "/emails", {
    from: de, to: [a], subject: "Démo ouverte : " + qui,
    text: "La démo privée de " + qui + " vient d'être ouverte pour la première fois (" + heure + ").\n\n"
      + "À faire : appel ou court message sous 24 h.\nId démo : " + id + " (ligne Notion « Agences Contactées », colonne « Id démo »)."
  });
  if (!r.ok) throw new Error("alerte resend " + r.status);
}

async function notion(method, path, body) { // = d.js
  const r = await fetch(NOTION_API + path, {
    method,
    headers: { Authorization: "Bearer " + process.env.NOTION_TOKEN_DEMO, "Notion-Version": "2025-09-03", "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(DELAI_MS)
  });
  if (!r.ok) throw new Error("notion " + r.status);
  return r.json();
}

async function noterNotion(id, maintenant) { // = d.js
  if (!process.env.NOTION_TOKEN_DEMO) return;
  const q = await notion("POST", `/v1/data_sources/${NOTION_DS}/query`, {
    filter: { property: "Id démo", rich_text: { equals: id } }, page_size: 2
  });
  const pages = q.results || [];
  if (pages.length !== 1) { console.error("p.js : " + pages.length + " ligne(s) Notion pour cet id"); return; }
  await notion("PATCH", `/v1/pages/${pages[0].id}`, { properties: { "Démo ouverte le": { date: { start: maintenant } } } });
}

function enTetes(res) {
  res.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive");
  res.setHeader("Referrer-Policy", "no-referrer"); // la clé ne part jamais vers le site de l'agence quand on clique une fiche
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
}

function introuvable(res) {
  res.statusCode = 404;
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.end('<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="robots" content="noindex, nofollow"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Page introuvable</title></head>'
    + '<body style="font-family:Arial,sans-serif;max-width:480px;margin:60px auto;padding:0 20px;color:#2B2A27"><p>Cette page n\'existe pas ou n\'est plus disponible.</p></body></html>');
}

module.exports = async (req, res) => {
  enTetes(res);
  const q = req.query || Object.fromEntries(new URL(req.url, "http://x").searchParams);
  const k = String(q.k || ""), f = q.f === undefined ? null : String(q.f);
  if ((req.method !== "GET" && req.method !== "HEAD") || !CLE_OK.test(k) || (f !== null && !FICHIER_OK.test(f)) || !L.redisConf()) return introuvable(res);
  const base = "p:" + empreinte(k);
  try {
    if (f !== null) { // image de la démo
      const b64 = await L.redis(["GET", base + ":f:" + f]);
      if (!b64) return introuvable(res);
      const corps = Buffer.from(b64, "base64");
      res.statusCode = 200;
      res.setHeader("Content-Type", TYPES[f.split(".").pop()]);
      res.setHeader("Cache-Control", "private, max-age=3600"); // jamais en cache partagé (CDN)
      res.setHeader("Content-Length", corps.length);
      return res.end(req.method === "HEAD" ? undefined : corps);
    }
    const meta = await L.redis(["HGETALL", base]); // [champ, valeur, champ, valeur…]
    const m = {}; for (let i = 0; meta && i < meta.length; i += 2) m[meta[i]] = meta[i + 1];
    if (!m.html || !m.expire_le || Date.parse(m.expire_le) <= Date.now()) return introuvable(res); // expirée = absente, même si Redis ne l'a pas encore effacée
    if (m.id && ID_OK.test(m.id) && vraiNavigateur(req)) {
      const maintenant = new Date().toISOString();
      const r2 = await Promise.allSettled([
        noterRedis(m.id, maintenant).then((premiere) => (premiere ? alerterOuverture(m.id, maintenant, m) : null)),
        noterNotion(m.id, maintenant)
      ]);
      r2.forEach((r) => { if (r.status === "rejected") console.error(r.reason); });
    }
    res.statusCode = 200;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "private, no-store");
    return res.end(req.method === "HEAD" ? undefined : m.html);
  } catch (e) {
    console.error("p.js :", e && e.message);
    return introuvable(res);
  }
};
