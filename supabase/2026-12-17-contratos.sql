-- =========================================================
-- Foster Obras · 2026-12-17 · CONTRATOS com empreiteiros e fornecedores
-- Novo tipo de registro 'contratos' em obra_registros. Só acrescenta: nenhum dado muda.
-- Permissões: obra_permite já libera tudo ao engenheiro e nega a encarregado e cliente.
-- Rodar ANTES de publicar o index.html novo.
-- =========================================================
alter table public.obra_registros drop constraint if exists obra_registros_tabela_check;
alter table public.obra_registros add constraint obra_registros_tabela_check
  check (tabela in ('obras','rdos','despesas','etapas','funcionarios','presencas','materiais','movimentos','fotos','orcamentos','medicoes','perfil',
                    'checklists','modelos_check','dds','seguranca','compras','documentos','contratos'));
