// Supabase Edge Function: obra-painel
// Painel do cliente (painel.html?t=TOKEN): devolve o andamento da obra só para leitura, sem login.
// O conteúdo vem de obra_painel_ver (banco) e os links das fotos são assinados aqui, válidos por 6 h.
// Publicar:  supabase functions deploy obra-painel --no-verify-jwt

const BUCKET = "obra-fotos";
const MAX_FOTOS = 120;

function cors(origin: string | null) {
  const env = (Deno.env.get("ALLOWED_ORIGINS") || "").split(",").map((s) => s.trim()).filter(Boolean);
  const allowed = env.length ? env : ["https://obras.engfoster.com.br", "https://fosterfcs.github.io"];
  const ok = !!origin && (allowed.includes(origin) || /^https:\/\/([a-z0-9-]+\.)?(fostercalc|engfoster)\.com\.br$/.test(origin) || /^http:\/\/localhost(:\d+)?$/.test(origin));
  return {
    ok,
    headers: {
      "Access-Control-Allow-Origin": ok && origin ? origin : allowed[0],
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info",
      "Vary": "Origin",
    },
  };
}
const json = (body: unknown, status: number, headers: Record<string, string>) =>
  new Response(JSON.stringify(body), { status, headers: { ...headers, "Content-Type": "application/json", "Cache-Control": "no-store" } });

Deno.serve(async (req) => {
  const { ok, headers } = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (!ok) return json({ erro: "origem não permitida" }, 403, headers);
  if (req.method !== "POST") return json({ erro: "use POST" }, 405, headers);

  try {
    const corpo = await req.json().catch(() => ({}));
    const token = String((corpo as Record<string, unknown>).t || "");
    if (!/^[0-9a-f]{36}$/.test(token)) return json({ erro: "link_invalido" }, 400, headers);

    const sbUrl = Deno.env.get("SUPABASE_URL")!, srv = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const adm = { apikey: srv, Authorization: `Bearer ${srv}`, "Content-Type": "application/json" };

    const r = await fetch(`${sbUrl}/rest/v1/rpc/obra_painel_ver`, { method: "POST", headers: adm, body: JSON.stringify({ p_token: token }) });
    if (!r.ok) return json({ erro: "indisponivel" }, 503, headers);
    const d = await r.json();
    if (!d || d.erro) return json({ erro: (d && d.erro) || "link_invalido" }, 404, headers);

    // só caminhos da própria conta (o caminho é <dono>/<id>.jpg)
    const dono = String(d.dono || "");
    const valido = (p: unknown) => typeof p === "string" && p.startsWith(dono + "/") && !p.includes("..");
    const paths: string[] = [];
    (d.rdos || []).forEach((x: { fotos?: { path?: string }[] }) => (x.fotos || []).forEach((f) => { if (valido(f.path)) paths.push(f.path!); }));
    (d.fotos || []).forEach((f: { path?: string }) => { if (valido(f.path)) paths.push(f.path!); });
    const unicos = [...new Set(paths)].slice(0, MAX_FOTOS);

    const urls: Record<string, string> = {};
    if (unicos.length) {
      const s = await fetch(`${sbUrl}/storage/v1/object/sign/${BUCKET}`, { method: "POST", headers: adm, body: JSON.stringify({ expiresIn: 6 * 3600, paths: unicos }) });
      if (s.ok) {
        const lista = await s.json();
        (lista || []).forEach((x: { path?: string; signedURL?: string; error?: string }) => {
          if (x.path && x.signedURL && !x.error) urls[x.path] = `${sbUrl}/storage/v1${x.signedURL}`;
        });
      }
    }
    const trocar = (f: { path?: string }) => { const u = f.path ? urls[f.path] : undefined; const c: Record<string, unknown> = { ...f, url: u || null }; delete c.path; return c; };
    d.rdos = (d.rdos || []).map((x: { fotos?: { path?: string }[] }) => ({ ...x, fotos: (x.fotos || []).map(trocar).filter((f) => f.url) }));
    d.fotos = (d.fotos || []).map(trocar).filter((f: Record<string, unknown>) => f.url);
    delete d.dono;
    return json(d, 200, headers);
  } catch (e) {
    return json({ erro: "erro interno", detalhe: String(e).slice(0, 200) }, 500, headers);
  }
});
