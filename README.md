<img width="180" height="180" alt="apple-touch-icon" src="https://github.com/user-attachments/assets/02fe087d-b40e-4227-b9d1-367ea33af7e3" />

# Foster Obras — Gestão de Obras Digital

PWA (arquivo único) para engenheiros, arquitetos e construtoras. Publicado em **obras.engfoster.com.br** (o endereço antigo fosterfcs.github.io/DIARIO-DE-OBRA redireciona).

## Módulos
- **Obras** — painel com alertas (etapas atrasadas, contas a vencer, estoque baixo, RDO do dia, orçamento estourado).
- **RDO** — clima manhã/tarde, condição de trabalho, efetivo (preenchido pelo ponto), fotos com carimbo de data/hora/GPS, assinatura digital do RT e do cliente, PDF e WhatsApp.
  - **Link de aprovação** (`aprovar.html`): o cliente/fiscal abre no celular, sem login, e aprova com assinatura ou registra ressalva.
  - **Selo de integridade**: ao assinar, o servidor grava a hora oficial e um hash SHA-256 do conteúdo; o PDF traz código + QR para `verificar.html`. RDO assinado não muda (é preciso reabrir) e não é excluído (só cancelado, com motivo). Histórico de versões no servidor.
  - **Previsto × realizado no dia**: cada etapa mostra o % previsto para a data do RDO (em vermelho se estiver abaixo) e o avanço da obra diz se está adiantada, no prazo ou atrasada (em p.p.). O previsto fica gravado no RDO e sai no PDF, no WhatsApp e no link de aprovação.
  - **Estruturado**: avanço por etapa (vai para o cronograma e a curva S), materiais aplicados (baixa no estoque) e equipamentos com horas.
  - **Segurança do trabalho no dia**: checklist (DDS, EPIs, áreas sinalizadas, permissão de trabalho, canteiro organizado, sem acidentes); o DDS e as ocorrências da data e os dias sem acidente são gravados no RDO (entram no selo), saem no PDF, no WhatsApp e no link de aprovação. Avisa se alguém do ponto do dia está com NR/ASO vencido.
  - **Clima automático** (Open-Meteo, pelo local da obra), **copiar o último RDO**, **ditado por voz** e **texto livre** com IA, **resumo semanal com IA**.
- **Obra pública** — no cadastro da obra: órgão, contrato, processo, ordem de serviço, prazo contratual + prorrogações, termos aditivos e fiscal (com portaria). Os dados saem no cabeçalho de todos os documentos; o RDO mostra o dia do prazo contratual e o fiscal assina no lugar do cliente; alerta quando faltam 15 dias para o prazo vigente. **Relatório de dias impraticáveis** (aba RDO, vale para qualquer obra) para pedir prorrogação de prazo.
- **Qualidade e SST** — FVS/FVM com 15 modelos de referência (e modelos próprios da empresa), não conformidades com correção, DDS com lista de presença, acidentes/quase-acidentes com ação corretiva e prazo, dias sem acidente.
- **Lembretes** — RDO do dia pendente e alertas urgentes no celular (com o app instalado ou aberto).
- **Equipe** (aba Conta) — o titular convida engenheiro, encarregado ou cliente por e-mail, para todas ou algumas obras. O plano que vale é o do titular.
- **Compras** — pedido de compra (inclusive pelo encarregado, ou direto do que está abaixo do estoque mínimo), até 3 cotações com mapa de cotação em PDF, pedido de preço e ordem de compra pelo WhatsApp, aprovação pelo titular/engenheiro (justificativa se não for o menor preço) e recebimento com entrada no estoque e despesa no financeiro.
- **Composição de custo** — insumos por item do orçamento (`it.comp`), calcula o preço unitário sem BDI; copia de composições já feitas na conta.
- **Centro de custo** — por etapa, no Financeiro: orçado (custo direto, sem BDI) × gasto + contratos a pagar; detalhe por tipo, classificação de despesas sem etapa e alerta de estouro.
- **Contratos** — empreiteiros e fornecedores: valor, prazo, aditivos, medições (por valor ou %), retenção e saldo. A medição lança a despesa a pagar (`contrato_id`); o pago é lido do Financeiro. Boletim e extrato em PDF. Só titular e engenheiro acessam.
- **Painel do cliente** (`painel.html`) — link só de leitura por obra (sem login): avanço realizado × previsto, cronograma, diários e fotos. Sem financeiro. Gerado no card da obra; pode ser trocado ou desligado.
- **PDF no WhatsApp** — botão em todo documento (RDO, relatórios, mapa de cotação, propostas): gera o PDF no aparelho (html2pdf) e abre o compartilhamento do celular; no computador, baixa o arquivo.
- **Legenda das fotos com IA** — no RDO (uma legenda por foto, sai no PDF, no link de aprovação e no painel) e na aba Fotos.
- **Orçamento → cronograma** — cada grupo do orçamento vira uma etapa com o custo previsto (com BDI); o Financeiro compara orçado × gasto por etapa.
- **Financeiro** — despesas e receitas, a pagar/a receber com vencimento, comprovante em foto, custo por etapa, fluxo de 6 meses, planilha CSV.
- **Cronograma** — etapas, Gantt, curva S (previsto × realizado), avanço ponderado, cronograma padrão.
- **Medição** — boletim por item do orçamento (anterior, período, acumulado, saldo, retenção), aprovação com assinatura e lançamento a receber.
- **Orçamento** — grupos, código SINAPI/próprio, BDI, colar do Excel, proposta em PDF com a marca do usuário.
- **Equipe** — chamada do dia, ponto, horas extras, folha de diaristas, EPIs, CPF validado, validade de ASO e NRs (06, 10, 11, 12, 18, 33, 35) com alerta 30 dias antes no painel.
- **Empreiteiros** (aba Equipe) — empresas contratadas e a equipe de cada uma (`obra.empreiteiros`, `funcionario.empresa`): cadastro um a um ou colando a lista, pedido da lista pelo WhatsApp. Entram na chamada, no RDO, no DDS e no ponto por GPS; ficam fora da folha.
- **Estoque** — saldo calculado pelas movimentações, alerta de mínimo, entrada lançada no financeiro.
- **Fotos / Relatórios / Conta** — relatório fotográfico, relatório de obra por período, dados da empresa (logo nos PDFs), plano com PIX, backup JSON/CSV.

## Técnico
- `index.html` — app completo. Dados: Supabase (projeto **foster-calc**, tabela `obra_registros`), cópia local + fila offline; fotos em IndexedDB até enviar.
- `sw.js` — service worker: o app abre sem internet.
- `qrcode.min.js` — gerador de QR Code (MIT) para o PIX.
- `aprovar.html` / `verificar.html` — páginas públicas (aprovação do RDO pelo link e verificação do código).
- `supabase/` — migrações. O plano é validado no servidor (RLS): sem teste/plano ativo a conta só lê.
  - `2026-11-18a-equipe.sql` — equipe e papéis (`obra_membros`, `obra_convites`, `obra_permite`), políticas por papel nos registros e nas fotos.
  - `2026-11-19-qualidade-seguranca.sql` — tipos `checklists`, `modelos_check`, `dds`, `seguranca` e permissões por papel.
  - `functions/obra-ia` — Edge Function da IA (Groq: Whisper + Llama + modelo de visão para a legenda das fotos; o secret opcional `VISION_MODEL` troca o modelo de visão), exige login e plano ativo da conta aberta.
  - `functions/obra-painel` — Edge Function pública do painel do cliente (`--no-verify-jwt`): lê `obra_painel_ver` e assina os links das fotos.
  - `2026-12-02-compras-painel.sql` — tipo `compras` (encarregado lê e lança), `obra_painel_links`, `obra_painel_link`, `obra_painel_ver`.
  - `2026-12-17-contratos.sql` — tipo `contratos`.
- `comparativo.html` — página de venda: Foster Obras × ERPs de construção.
  - `2026-11-18b-rdo-integridade.sql` — gatilho `obra_registros_guarda` (autoria, hora do servidor, selo, trava, cancelamento, histórico), `obra_links`, `obra_rdo_verificar`.

### Papéis da equipe
| Papel | Vê | Lança |
|---|---|---|
| Engenheiro | tudo | tudo, menos dados da empresa; assina como RT; não exclui obras |
| Encarregado | obras, RDO, cronograma, equipe, estoque, fotos | RDO, chamada/ponto, fotos, movimentação de estoque (não assina como RT) |
| Cliente/fiscal | obras, RDO, cronograma, fotos, medições | nada (aprova pelo link) — não conta no limite do plano |

Limite de pessoas na equipe (sem contar clientes): teste 2 · Básico 1 · Profissional 5 · Empresa ilimitado.

### Liberar um cliente manualmente (o PIX via Asaas já libera sozinho — use só em exceções)
```sql
update public.obra_contas c set plano = 'profissional', plano_ate = now() + interval '1 month'
from auth.users u where u.id = c.user_id and lower(u.email) = 'email@do.cliente';
-- planos: basico (3 obras) · profissional (10) · empresa (ilimitado)
```
