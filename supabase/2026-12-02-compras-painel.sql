-- =========================================================
-- Foster Obras · 2026-12-02 · COMPRAS + PAINEL DO CLIENTE
-- 1. Novo tipo de registro 'compras' (pedido de compra → cotação → aprovação → recebimento).
--    Engenheiro: tudo. Encarregado: lê e lança pedidos (a aprovação fica com o titular/engenheiro no app).
-- 2. Painel do cliente: link só de leitura por obra (painel.html?t=TOKEN), sem login.
--    O conteúdo sai do servidor (obra_painel_ver) e a função obra-painel assina os links das fotos.
--    Sem financeiro: só obra, cronograma, RDOs e fotos. Funciona enquanto o plano do titular estiver ativo.
-- =========================================================

-- ---------- tipo 'compras' ----------
alter table public.obra_registros drop constraint if exists obra_registros_tabela_check;
alter table public.obra_registros add constraint obra_registros_tabela_check
  check (tabela in ('obras','rdos','despesas','etapas','funcionarios','presencas','materiais','movimentos','fotos','orcamentos','medicoes','perfil',
                    'checklists','modelos_check','dds','seguranca','compras'));

create or replace function public.obra_permite(p_dono uuid, p_tabela text, p_obra text, p_id text, p_acao text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.obra_membros m
    where m.dono_id = p_dono and m.membro_id = auth.uid()
      -- recorte por obra (dados da empresa e modelos de checklist aparecem para todos, só para leitura)
      and (m.obras is null
           or (case when p_tabela = 'obras' then p_id else p_obra end) = any (m.obras)
           or (p_tabela in ('perfil','modelos_check') and p_acao = 'ler'))
      and case m.papel
        when 'engenheiro' then
          case p_acao when 'ler' then true
                      when 'gravar' then p_tabela <> 'perfil'
                      else p_tabela not in ('obras','perfil') end
        when 'encarregado' then
          case p_acao when 'ler' then p_tabela in ('obras','rdos','etapas','funcionarios','presencas','materiais','movimentos','fotos','perfil',
                                                   'checklists','modelos_check','dds','seguranca','compras')
                      when 'gravar' then p_tabela in ('rdos','presencas','fotos','movimentos','checklists','dds','seguranca','compras')
                      else p_tabela in ('presencas','fotos','movimentos') end
        when 'cliente' then
          p_acao = 'ler' and p_tabela in ('obras','rdos','etapas','fotos','medicoes','perfil','checklists')
        else false end
  );
$$;
revoke all on function public.obra_permite(uuid, text, text, text, text) from public, anon;
grant execute on function public.obra_permite(uuid, text, text, text, text) to authenticated;

-- ---------- painel do cliente ----------
create table if not exists public.obra_painel_links (
  token text primary key default encode(extensions.gen_random_bytes(18), 'hex'),
  user_id uuid not null references auth.users(id) on delete cascade,
  obra_id text not null,
  criado_por uuid,
  criado_em timestamptz not null default now(),
  revogado_em timestamptz,
  acessos integer not null default 0,
  ultimo_acesso timestamptz
);
create index if not exists obra_painel_links_obra on public.obra_painel_links (user_id, obra_id);
alter table public.obra_painel_links enable row level security;
drop policy if exists "obra_painel_links_ler" on public.obra_painel_links;
create policy "obra_painel_links_ler" on public.obra_painel_links for select to authenticated
  using (user_id = (select auth.uid()) or public.obra_papel_em(user_id) = 'engenheiro');
revoke all on public.obra_painel_links from anon, authenticated;
grant select on public.obra_painel_links to authenticated;

-- cria (ou devolve) o link do painel da obra. p_novo = true revoga o anterior; p_revogar = true só desliga.
create or replace function public.obra_painel_link(p_dono uuid, p_obra text, p_novo boolean default false, p_revogar boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.obra_painel_links;
begin
  if auth.uid() is null then raise exception 'não autenticado'; end if;
  if coalesce(public.obra_papel_em(p_dono), '') not in ('dono','engenheiro') then
    raise exception 'Só o titular ou um engenheiro da equipe gera o painel do cliente.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.obra_registros where user_id = p_dono and id = p_obra and tabela = 'obras') then
    raise exception 'Obra não encontrada na nuvem. Aguarde sincronizar e tente de novo.' using errcode = '22023';
  end if;
  if p_novo or p_revogar then
    update public.obra_painel_links set revogado_em = now() where user_id = p_dono and obra_id = p_obra and revogado_em is null;
    if p_revogar then return jsonb_build_object('revogado', true); end if;
  end if;
  if not public.obra_conta_ativa_de(p_dono) then raise exception 'plano_inativo' using errcode = '42501'; end if;
  select * into l from public.obra_painel_links
   where user_id = p_dono and obra_id = p_obra and revogado_em is null order by criado_em desc limit 1;
  if l.token is null then
    insert into public.obra_painel_links (user_id, obra_id, criado_por) values (p_dono, p_obra, auth.uid()) returning * into l;
  end if;
  return jsonb_build_object('token', l.token, 'acessos', l.acessos, 'ultimo_acesso', l.ultimo_acesso, 'criado_em', l.criado_em);
end;
$$;
revoke all on function public.obra_painel_link(uuid, text, boolean, boolean) from public, anon;
grant execute on function public.obra_painel_link(uuid, text, boolean, boolean) to authenticated;

-- conteúdo do painel (só leitura). Chamada pela função obra-painel, que assina as fotos.
create or replace function public.obra_painel_ver(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.obra_painel_links; o jsonb; p jsonb; etapas jsonb; rdos jsonb; fotos jsonb;
begin
  select * into l from public.obra_painel_links where token = p_token;
  if l.token is null or l.revogado_em is not null then return jsonb_build_object('erro', 'link_invalido'); end if;
  if not public.obra_ponto_conta_ativa(l.user_id) then return jsonb_build_object('erro', 'indisponivel'); end if;
  select dados into o from public.obra_registros where user_id = l.user_id and id = l.obra_id and tabela = 'obras';
  if o is null then return jsonb_build_object('erro', 'link_invalido'); end if;
  select dados into p from public.obra_registros where user_id = l.user_id and id = 'perfil' and tabela = 'perfil';

  select coalesce(jsonb_agg(jsonb_build_object(
           'nome', d->'nome', 'inicioPrev', d->'inicioPrev', 'fimPrev', d->'fimPrev', 'inicioReal', d->'inicioReal',
           'fimReal', d->'fimReal', 'avanco', d->'avanco', 'custo', d->'custo') order by d->>'inicioPrev'), '[]'::jsonb)
    into etapas
    from (select dados d from public.obra_registros where user_id = l.user_id and tabela = 'etapas' and obra_id = l.obra_id) x;

  select coalesce(jsonb_agg(r order by r->>'data' desc), '[]'::jsonb) into rdos from (
    select jsonb_build_object(
             'numero', d->'numero', 'data', d->'data', 'clima', d->'clima', 'clima_tarde', d->'clima_tarde', 'condicao', d->'condicao',
             'efetivo', d->'efetivo', 'atividades', d->'atividades', 'ocorrencias', d->'ocorrencias', 'avanco', d->'avanco',
             'prev_fisico', d->'prev_fisico', 'servicos', d->'servicos',
             'ass_rt', jsonb_typeof(d->'ass_rt') = 'object', 'ass_cli', jsonb_typeof(d->'ass_cli') = 'object',
             'codigo', d->'integridade'->'codigo', 'aprovacao', d->'aprovacao'->'decisao',
             'fotos', coalesce((select jsonb_agg(jsonb_build_object('path', f->'path', 'leg', f->'leg')) from jsonb_array_elements(case when jsonb_typeof(d->'fotos') = 'array' then d->'fotos' else '[]'::jsonb end) f), '[]'::jsonb)) r
      from (select dados d from public.obra_registros
             where user_id = l.user_id and tabela = 'rdos' and obra_id = l.obra_id and jsonb_typeof(dados->'cancelado') is distinct from 'object'
             order by dados->>'data' desc limit 60) x) y;

  select coalesce(jsonb_agg(f order by f->>'data' desc), '[]'::jsonb) into fotos from (
    select jsonb_build_object('path', d->'path', 'desc', d->'desc', 'etapa', d->'etapa', 'data', d->'data') f
      from (select dados d from public.obra_registros where user_id = l.user_id and tabela = 'fotos' and obra_id = l.obra_id
             order by dados->>'data' desc limit 60) x) y;

  update public.obra_painel_links set acessos = acessos + 1, ultimo_acesso = now() where token = p_token;

  return jsonb_build_object(
    'dono', l.user_id,
    'obra', jsonb_build_object('nome', o->'nome', 'cliente', o->'cliente', 'endereco', o->'endereco', 'tipo', o->'tipo', 'art', o->'art',
                               'rt', o->'rt', 'inicio', o->'inicio', 'fim', o->'fim', 'avanco', o->'avanco', 'status', o->'status'),
    'empresa', jsonb_build_object('empresa', p->'empresa', 'nome', p->'nome', 'tel', p->'tel', 'email', p->'email', 'logo', p->'logo', 'rodape', p->'rodape'),
    'etapas', etapas, 'rdos', rdos, 'fotos', fotos, 'gerado_em', now());
end;
$$;
revoke all on function public.obra_painel_ver(text) from public, anon, authenticated;
-- só a função obra-painel (service role) chama: ela assina as fotos e não expõe o caminho delas
grant execute on function public.obra_painel_ver(text) to service_role;
