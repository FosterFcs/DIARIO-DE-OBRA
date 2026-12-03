// Supabase Edge Function: obra-ia
// IA do Foster Obras (Groq). A chave fica só aqui (secret GROQ_API_KEY, a mesma do Foster Orça).
//   ?acao=transcrever  → áudio do ditado → texto (Whisper)
//   ?acao=rdo          → relato do dia → campos do RDO (JSON)
//   ?acao=resumo       → RDOs da semana → resumo executivo (JSON)
//   ?acao=legenda      → foto da obra → legenda técnica curta + etapa provável (JSON, modelo de visão)
// Só funciona para quem está logado e com teste/plano ativo na conta aberta (a própria ou a da equipe).
// Publicar:  supabase functions deploy obra-ia

const GROQ = "https://api.groq.com/openai/v1";
const MODELO = "llama-3.3-70b-versatile";
const MAX_TEXTO = 6000;
const MAX_DADOS = 32000;
const MAX_AUDIO = 8 * 1024 * 1024;
const MAX_IMAGEM = 1_500_000; // data URL da foto já reduzida no app (~800 px)
// modelos de visão do Groq, em ordem de preferência (o secret VISION_MODEL troca o primeiro sem novo deploy)
const MODELOS_VISAO = [Deno.env.get("VISION_MODEL") || "", "qwen/qwen3.8-27b", "meta-llama/llama-4-scout-17b-16e-instruct", "meta-llama/llama-4-maverick-17b-128e-instruct"].filter(Boolean);

function cors(origin: string | null) {
  const env = (Deno.env.get("ALLOWED_ORIGINS") || "").split(",").map((s) => s.trim()).filter(Boolean);
  const allowed = env.length ? env : ["https://fosterfcs.github.io", "https://fostercalc.com.br", "https://www.fostercalc.com.br"];
  const ok = !!origin && (allowed.includes(origin) || /^https:\/\/([a-z0-9-]+\.)?(fostercalc|engfoster)\.com\.br$/.test(origin));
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
  new Response(JSON.stringify(body), { status, headers: { ...headers, "Content-Type": "application/json" } });

const SISTEMA_RDO = `Você organiza o relato de um engenheiro ou encarregado de obra no Brasil em um Relatório Diário de Obra (RDO).
Responda SOMENTE um objeto JSON com estas chaves:
- "efetivo": texto curto com a mão de obra do dia (ex: "3 pedreiros, 2 serventes, 1 eletricista"). "" se não falado.
- "atividades": serviços executados, uma linha por serviço, com local e quantidade quando ditos. "" se não falado.
- "materiais": materiais RECEBIDOS na obra (entregas, notas). "" se não falado.
- "ocorrencias": problemas, paralisações, chuva, acidentes, faltas. "" se não falado.
- "visitas": visitas e comunicações (cliente, fiscal, projetista). "" se não falado.
- "condicao": "praticavel", "parcial" ou "impraticavel" — só se o relato indicar; senão null.
- "servicos": lista de {"etapa_id", "percentual"} — use SOMENTE ids da lista "etapas" recebida, quando o relato disser quanto a etapa avançou ou que foi concluída. "percentual" é o avanço ACUMULADO da etapa (0 a 100) no fim do dia; se disserem "avançou 10%", some ao avanço atual informado. Se não houver informação clara, deixe [].
- "consumos": lista de {"material_id", "quantidade"} — materiais APLICADOS/consumidos no dia, SOMENTE ids da lista "materiais", quantidade na unidade do material. Se não houver, [].
- "equipamentos": lista de {"nome", "horas"} — equipamentos usados (horas = null se não ditas).
Regras: não invente nada que não foi dito; corrija a ortografia; use termos técnicos corretos de construção civil; escreva em português do Brasil.`;

const SISTEMA_RESUMO = `Você é assistente de um engenheiro civil responsável técnico no Brasil. Recebe os RDOs dos últimos 7 dias de uma obra (JSON) e as etapas do cronograma.
Escreva para o responsável técnico e o cliente. Responda SOMENTE um objeto JSON:
{"resumo": "3 a 5 frases sobre o andamento da semana",
 "destaques": ["serviços e avanços mais importantes"],
 "riscos": ["atrasos, ocorrências, paralisações, falta de registro, ressalvas do cliente — só o que os dados mostram"],
 "recomendacoes": ["ações práticas para a próxima semana"]}
Use apenas os dados recebidos; não invente números nem fatos. Listas com no máximo 6 itens. Português do Brasil, tom profissional e direto.`;

const SISTEMA_LEGENDA = `Você escreve legendas de fotos para o relatório diário de obra (RDO) de um engenheiro civil no Brasil.
Olhe a foto e descreva o serviço, o elemento construtivo ou a situação que aparece, de forma técnica e objetiva.
Responda SOMENTE um objeto JSON: {"legenda": "frase de 4 a 16 palavras, sem ponto final", "etapa": "nome EXATO de uma das etapas recebidas que combina com a foto, ou null"}.
Exemplos de legenda: "Execução de alvenaria de vedação com bloco cerâmico no 1º pavimento", "Armação de vigas e fôrmas da laje prontas para concretagem", "Infiltração com mancha de umidade na parede da fachada".
Regras: só descreva o que está visível; não invente local, quantidade ou pavimento que não dê para ver; não cite pessoas pelo nome; ignore a faixa de texto com data/GPS gravada na foto; português do Brasil.`;

function extrairJSON(t: string) {
  t = String(t || "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
  try { return JSON.parse(t); } catch (_) { /* segue */ }
  const m = t.match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch (_) { /* segue */ } }
  return { legenda: t.split("\n")[0].replace(/^["']|["']$/g, "").slice(0, 160), etapa: null };
}

// tenta os modelos de visão em ordem; se um não existir mais ou recusar o formato, passa para o próximo
async function groqVisao(key: string, imagem: string, contexto: string) {
  let ultimo = "";
  for (const modelo of MODELOS_VISAO) {
    for (const extra of [{ response_format: { type: "json_object" }, reasoning_effort: "none" }, { reasoning_effort: "none" }, {}]) {
      const r = await fetch(`${GROQ}/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify({
          model: modelo, temperature: 0.2, max_completion_tokens: 300, ...extra,
          messages: [
            { role: "system", content: SISTEMA_LEGENDA },
            { role: "user", content: [{ type: "text", text: contexto }, { type: "image_url", image_url: { url: imagem } }] },
          ],
        }),
      });
      if (r.ok) {
        const j = await r.json();
        return extrairJSON(j.choices?.[0]?.message?.content || "");
      }
      ultimo = modelo + " " + r.status;
      // 400: parâmetro não aceito por este modelo → tenta sem ele; 404 (modelo retirado) ou outro erro → próximo modelo
      if (r.status !== 400) break;
    }
  }
  throw new Error("falha na IA de imagem (" + ultimo + ")");
}

async function groqJSON(key: string, sistema: string, usuario: string) {
  const r = await fetch(`${GROQ}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: MODELO, temperature: 0.1, response_format: { type: "json_object" },
      messages: [{ role: "system", content: sistema }, { role: "user", content: usuario }],
    }),
  });
  if (!r.ok) throw new Error("falha na IA (" + r.status + ")");
  const j = await r.json();
  return JSON.parse(j.choices[0].message.content);
}

Deno.serve(async (req) => {
  const { ok, headers } = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (!ok) return json({ erro: "origem não permitida" }, 403, headers);
  if (req.method !== "POST") return json({ erro: "use POST" }, 405, headers);

  const key = Deno.env.get("GROQ_API_KEY");
  const acao = new URL(req.url).searchParams.get("acao");
  if (acao === "ping") return json({ ok: true, chave: !!key }, 200, headers);
  if (!key) return json({ erro: "IA não configurada" }, 500, headers);

  const auth = req.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) return json({ erro: "login_necessario" }, 401, headers);

  try {
    let dono = "", form: FormData | null = null, corpo: Record<string, unknown> = {};
    if (acao === "transcrever") { form = await req.formData(); dono = String(form.get("dono_id") || ""); }
    else { corpo = await req.json(); dono = String(corpo.dono_id || ""); }
    if (!/^[0-9a-f-]{36}$/i.test(dono)) return json({ erro: "conta inválida" }, 400, headers);

    // plano ativo na conta aberta (o banco confere se o usuário é o titular ou da equipe)
    const sbUrl = Deno.env.get("SUPABASE_URL")!, sbAnon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const c = await fetch(`${sbUrl}/rest/v1/rpc/obra_conta_ativa_de`, {
      method: "POST", headers: { apikey: sbAnon, Authorization: auth, "Content-Type": "application/json" },
      body: JSON.stringify({ p_uid: dono }),
    });
    if (!c.ok) return json({ erro: "login_necessario" }, 401, headers);
    if ((await c.json()) !== true) return json({ erro: "plano_inativo" }, 402, headers);

    if (acao === "transcrever") {
      const file = form!.get("file");
      if (!(file instanceof File)) return json({ erro: "áudio ausente" }, 400, headers);
      if (file.size > MAX_AUDIO) return json({ erro: "áudio muito longo (máx. 3 min)" }, 413, headers);
      const fd = new FormData();
      fd.append("file", file, file.name || "audio.webm");
      fd.append("model", "whisper-large-v3-turbo");
      fd.append("language", "pt");
      fd.append("prompt", "Relatório diário de obra: pedreiro, servente, alvenaria, reboco, contrapiso, concretagem, laje, viga, pilar, armação, fôrma, betoneira, bloco, cimento, areia, brita.");
      const r = await fetch(`${GROQ}/audio/transcriptions`, { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: fd });
      if (!r.ok) return json({ erro: "falha na transcrição", status: r.status }, 502, headers);
      const j = await r.json();
      return json({ text: j.text || "" }, 200, headers);
    }

    if (acao === "rdo") {
      const texto = String(corpo.texto || "").trim();
      if (!texto) return json({ erro: "texto vazio" }, 400, headers);
      if (texto.length > MAX_TEXTO) return json({ erro: "texto muito longo" }, 413, headers);
      const etapas = Array.isArray(corpo.etapas) ? corpo.etapas.slice(0, 80) : [];
      const materiais = Array.isArray(corpo.materiais) ? corpo.materiais.slice(0, 150) : [];
      const usuario = JSON.stringify({ relato: texto, etapas, materiais });
      if (usuario.length > MAX_DADOS) return json({ erro: "dados grandes demais" }, 413, headers);
      return json(await groqJSON(key, SISTEMA_RDO, usuario), 200, headers);
    }

    if (acao === "resumo") {
      const dados = String(corpo.dados || "");
      if (!dados) return json({ erro: "sem dados" }, 400, headers);
      if (dados.length > MAX_DADOS) return json({ erro: "dados grandes demais" }, 413, headers);
      return json(await groqJSON(key, SISTEMA_RESUMO, dados), 200, headers);
    }

    if (acao === "legenda") {
      const imagem = String(corpo.imagem || "");
      if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(imagem)) return json({ erro: "imagem inválida" }, 400, headers);
      if (imagem.length > MAX_IMAGEM) return json({ erro: "imagem grande demais" }, 413, headers);
      const etapas = (Array.isArray(corpo.etapas) ? corpo.etapas : []).map((e) => String(e).slice(0, 80)).slice(0, 40);
      const contexto = `Obra: ${String(corpo.obra || "").slice(0, 120)}\nEtapas do cronograma: ${etapas.length ? etapas.join("; ") : "(nenhuma)"}\nEscreva a legenda desta foto.`;
      const j = await groqVisao(key, imagem, contexto);
      const legenda = String(j.legenda || "").replace(/\s+/g, " ").replace(/[.\s]+$/, "").trim().slice(0, 160);
      const etapa = etapas.find((e) => e.toLowerCase() === String(j.etapa || "").toLowerCase()) || null;
      return json({ legenda, etapa }, 200, headers);
    }

    return json({ erro: "ação inválida" }, 400, headers);
  } catch (e) {
    return json({ erro: "erro interno", detalhe: String(e).slice(0, 200) }, 500, headers);
  }
});
