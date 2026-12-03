-- Foster Obras · novos preços (dez/2026): Essencial 69 · Profissional 149 · Empresa 299.
-- Limites mantidos: obras 3 / 10 / ilimitado · convidados 1 / 5 / ilimitado.
create or replace function public.obra_preco(p_plano text)
returns numeric language sql immutable set search_path to '' as $$
  select case p_plano when 'basico' then 69 when 'profissional' then 149 when 'empresa' then 299 end::numeric
$$;
