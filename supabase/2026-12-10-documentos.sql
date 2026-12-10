-- =========================================================
-- Foster Obras · documentos da obra (contrato, ART, projetos, NF) · 2026-12-10
-- Registro em obra_registros (tabela 'documentos') e arquivo no bucket privado obra-docs,
-- pasta = id do titular da conta / id da obra. Só o titular e os engenheiros da equipe acessam.
-- =========================================================

-- ---------- tipo 'documentos' ----------
alter table public.obra_registros drop constraint if exists obra_registros_tabela_check;
alter table public.obra_registros add constraint obra_registros_tabela_check
  check (tabela in ('obras','rdos','despesas','etapas','funcionarios','presencas','materiais','movimentos','fotos','orcamentos','medicoes','perfil',
                    'checklists','modelos_check','dds','seguranca','compras','documentos'));

-- ---------- bucket privado para os arquivos (PDF e imagens, até 10 MB) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('obra-docs', 'obra-docs', false, 10485760, array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "obra_docs_ler" on storage.objects;
drop policy if exists "obra_docs_enviar" on storage.objects;
drop policy if exists "obra_docs_apagar" on storage.objects;
create policy "obra_docs_ler" on storage.objects for select to authenticated
  using (bucket_id = 'obra-docs' and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or public.obra_papel_pasta((storage.foldername(name))[1]) = 'engenheiro'));
create policy "obra_docs_enviar" on storage.objects for insert to authenticated
  with check (bucket_id = 'obra-docs' and (
    ((storage.foldername(name))[1] = (select auth.uid())::text and (select public.obra_conta_ativa()))
    or (public.obra_papel_pasta((storage.foldername(name))[1]) = 'engenheiro'
        and public.obra_conta_ativa_pasta((storage.foldername(name))[1]))));
create policy "obra_docs_apagar" on storage.objects for delete to authenticated
  using (bucket_id = 'obra-docs' and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or public.obra_papel_pasta((storage.foldername(name))[1]) = 'engenheiro'));
