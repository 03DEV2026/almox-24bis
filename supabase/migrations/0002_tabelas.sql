-- ALMOX 24 BIS – 0002: tabelas dos módulos
-- Padrão de toda tabela de módulo (com etapa):
--   codigo, etapa, etapa_desde, responsavel, prazo, observacao,
--   cancelado, motivo_cancelamento, criado_em/por, atualizado_em/por
-- Padrão de todo cadastro: ativo, criado_em/por, atualizado_em/por

-- ===========================================================================
-- CADASTROS
-- ===========================================================================
create table public.secao (
  id bigint generated always as identity primary key,
  sigla text not null unique,               -- ALMOX, NPOR, PMGU, HT…
  nome  text,
  ativo boolean not null default true,
  criado_em timestamptz, criado_por uuid, atualizado_em timestamptz, atualizado_por uuid
);

create table public.fornecedor (
  id bigint generated always as identity primary key,
  cnpj  text unique,
  nome  text not null,
  contato text,
  telefone text,
  email text,
  observacao text,
  ativo boolean not null default true,
  criado_em timestamptz, criado_por uuid, atualizado_em timestamptz, atualizado_por uuid
);
create index fornecedor_nome on public.fornecedor (upper(nome));

create table public.militar (
  id bigint generated always as identity primary key,
  posto_grad  text,
  nome_guerra text not null,
  categoria   text not null check (categoria in ('oficial', 'sargento', 'outro')),
  disponivel  boolean not null default true,
  motivo_indisponivel text,                 -- férias, missão, PMGU, não pode…
  ativo boolean not null default true,
  criado_em timestamptz, criado_por uuid, atualizado_em timestamptz, atualizado_por uuid,
  unique (categoria, nome_guerra)
);

create table public.item_material (
  id bigint generated always as identity primary key,
  nome     text not null,
  unidade  text not null default 'UN',
  tipo     text not null check (tipo in ('permanente', 'consumo')),
  codigo_siscofis text,
  ativo boolean not null default true,
  criado_em timestamptz, criado_por uuid, atualizado_em timestamptz, atualizado_por uuid
);

-- ===========================================================================
-- ORÇAMENTO
-- ===========================================================================
create table public.credito (
  id bigint generated always as identity primary key,
  codigo text unique,                       -- número da NC: 2026NC022872
  orgao  text,
  nd     text,
  pi     text,
  finalidade text,
  valor_recebido numeric(14,2) not null default 0,
  valor_anulado  numeric(14,2) not null default 0,
  recebido_em date,
  etapa text not null default 'recebido',
  etapa_desde timestamptz, responsavel text, prazo date, observacao text,
  cancelado boolean not null default false, motivo_cancelamento text,
  criado_em timestamptz, criado_por uuid, atualizado_em timestamptz, atualizado_por uuid
);

create table public.contrato (
  id bigint generated always as identity primary key,
  codigo text unique,                       -- CTR67/2026
  objeto text not null,
  fornecedor_id bigint references public.fornecedor (id),
  vigencia_inicio date,
  vigencia_fim date,
  valor_total numeric(14,2),
  fiscal text,
  etapa text not null default 'vigente',
  etapa_desde timestamptz, responsavel text, prazo date, observacao text,
  cancelado boolean not null default false, motivo_cancelamento text,
  criado_em timestamptz, criado_por uuid, atualizado_em timestamptz, atualizado_por uuid
);

create table public.requisicao (
  id bigint generated always as identity primary key,
  codigo text unique,                       -- REQ-2026-0001
  descricao text not null,
  secao_id bigint references public.secao (id),
  metodo_compra text check (metodo_compra in ('licitacao_propria', 'participante', 'carona', 'dispensa', 'outro')),
  pregao text,                              -- pregão / ata usada
  nd text,
  pi text,
  credito_id bigint references public.credito (id),
  fornecedor_id bigint references public.fornecedor (id),
  valor_estimado numeric(14,2),
  ass_fisc_adm_em date,
  ass_od_em date,
  salc_em date,
  etapa text not null default 'rascunho',
  etapa_desde timestamptz, responsavel text, prazo date, observacao text,
  cancelado boolean not null default false, motivo_cancelamento text,
  criado_em timestamptz, criado_por uuid, atualizado_em timestamptz, atualizado_por uuid
);

create table public.empenho (
  id bigint generated always as identity primary key,
  codigo text not null unique,              -- número da NE: 2026NE001104
  ug text,
  fornecedor_id bigint references public.fornecedor (id),
  requisicao_id bigint references public.requisicao (id),
  contrato_id bigint references public.contrato (id),
  descricao text,
  secao_id bigint references public.secao (id),   -- para quem é (tipo na planilha antiga)
  nd text,
  pi text,
  nup text,
  valor numeric(14,2) not null default 0,
  emitido_em date,
  enviado_em date,                          -- NE enviada ao fornecedor
  prazo_entrega date,
  epc boolean not null default false,       -- empenho de proteção de crédito
  restos_a_pagar boolean not null default false,
  -- números vindos do SIAFI (só a importação grava)
  siafi_liquidado numeric(14,2),
  siafi_pago numeric(14,2),
  siafi_em date,
  etapa text not null default 'emitida',
  etapa_desde timestamptz, responsavel text, prazo date, observacao text,
  cancelado boolean not null default false, motivo_cancelamento text,
  criado_em timestamptz, criado_por uuid, atualizado_em timestamptz, atualizado_por uuid
);
create index empenho_fornecedor on public.empenho (fornecedor_id);

create table public.empenho_credito (
  empenho_id bigint not null references public.empenho (id),
  credito_id bigint not null references public.credito (id),
  valor numeric(14,2) not null,
  primary key (empenho_id, credito_id)
);

-- Plano EPC: de qual NE sai o recurso e em que item será reempenhado
create table public.epc_destino (
  id bigint generated always as identity primary key,
  codigo text unique,
  empenho_origem_id bigint references public.empenho (id),
  item text not null,
  quantidade numeric(12,2) not null default 1,
  valor_unitario numeric(14,2) not null default 0,
  finalidade text,
  empenho_novo_id bigint references public.empenho (id),
  etapa text not null default 'planejado',
  etapa_desde timestamptz, responsavel text, prazo date, observacao text,
  cancelado boolean not null default false, motivo_cancelamento text,
  criado_em timestamptz, criado_por uuid, atualizado_em timestamptz, atualizado_por uuid
);

-- ===========================================================================
-- RECEBIMENTO
-- ===========================================================================
create table public.entrega (
  id bigint generated always as identity primary key,
  codigo text unique,                       -- ENT-2026-0001
  empenho_id bigint references public.empenho (id),
  nf text,
  nf_em date,
  valor numeric(14,2) not null default 0,
  nup text,
  material text,
  conferido_em date,
  siscofis_em date,
  espelho_fisc_adm_em date,
  nf_assinada_od_em date,
  tesouraria_em date,
  etapa text not null default 'aguardando_entrega',
  etapa_desde timestamptz, responsavel text, prazo date, observacao text,
  cancelado boolean not null default false, motivo_cancelamento text,
  criado_em timestamptz, criado_por uuid, atualizado_em timestamptz, atualizado_por uuid
);
create index entrega_empenho on public.entrega (empenho_id);

create table public.guia_fornecimento (
  id bigint generated always as identity primary key,
  codigo text unique,                       -- GF-2026-0001
  numero text,                              -- número da guia
  orgao_provedor text,
  material text,
  recebida_em date,
  etapa text not null default 'recebida',
  etapa_desde timestamptz, responsavel text, prazo date, observacao text,
  cancelado boolean not null default false, motivo_cancelamento text,
  criado_em timestamptz, criado_por uuid, atualizado_em timestamptz, atualizado_por uuid
);

create table public.trem (
  id bigint generated always as identity primary key,
  codigo text unique,                       -- TREM-2026-097
  numero int,
  entrega_id bigint references public.entrega (id),
  guia_id bigint references public.guia_fornecimento (id),
  documento text,                           -- NF ou guia (texto livre, como na planilha)
  material text,
  nomeado_em date,
  concluido_em date,
  resultado text check (resultado in ('aprovado', 'aprovado_com_ressalva', 'reprovado')),
  etapa text not null default 'nomeado',
  etapa_desde timestamptz, responsavel text, prazo date, observacao text,
  cancelado boolean not null default false, motivo_cancelamento text,
  criado_em timestamptz, criado_por uuid, atualizado_em timestamptz, atualizado_por uuid
);

create table public.trem_membro (
  trem_id bigint not null references public.trem (id),
  militar_id bigint not null references public.militar (id),
  funcao text not null check (funcao in ('presidente', 'membro')),
  primary key (trem_id, militar_id)
);

-- ===========================================================================
-- MATERIAL
-- ===========================================================================
create table public.bem (
  id bigint generated always as identity primary key,
  codigo text unique,                       -- BEM-2026-0001
  item_material_id bigint references public.item_material (id),
  descricao text not null,
  quantidade int not null default 1,
  patrimonio text,                          -- nº Siscofis, quando houver
  entrega_id bigint references public.entrega (id),
  nf text,
  secao_destino_id bigint references public.secao (id),
  secao_detentora_id bigint references public.secao (id),
  etapa text not null default 'aguardando_trem',
  etapa_desde timestamptz, responsavel text, prazo date, observacao text,
  cancelado boolean not null default false, motivo_cancelamento text,
  criado_em timestamptz, criado_por uuid, atualizado_em timestamptz, atualizado_por uuid
);

create table public.movimentacao (
  id bigint generated always as identity primary key,
  codigo text unique,                       -- MOV-2026-0001
  bem_id bigint not null references public.bem (id),
  secao_origem_id bigint references public.secao (id),
  secao_destino_id bigint not null references public.secao (id),
  diex text,
  entregue_em date,
  recebedor text,
  etapa text not null default 'designado',
  etapa_desde timestamptz, responsavel text, prazo date, observacao text,
  cancelado boolean not null default false, motivo_cancelamento text,
  criado_em timestamptz, criado_por uuid, atualizado_em timestamptz, atualizado_por uuid
);

create table public.pedido (
  id bigint generated always as identity primary key,
  codigo text unique,                       -- PED-2026-0001
  secao_id bigint not null references public.secao (id),
  solicitante text,
  pedido_em date not null default current_date,
  autorizado_em date,
  entregue_em date,
  etapa text not null default 'pedido',
  etapa_desde timestamptz, responsavel text, prazo date, observacao text,
  cancelado boolean not null default false, motivo_cancelamento text,
  criado_em timestamptz, criado_por uuid, atualizado_em timestamptz, atualizado_por uuid
);

create table public.pedido_item (
  id bigint generated always as identity primary key,
  pedido_id bigint not null references public.pedido (id),
  item_material_id bigint not null references public.item_material (id),
  quantidade numeric(12,2) not null,
  quantidade_entregue numeric(12,2)
);

-- Entradas e saídas de consumo. O saldo é sempre calculado (visão v_estoque).
create table public.estoque_movimento (
  id bigint generated always as identity primary key,
  item_material_id bigint not null references public.item_material (id),
  tipo text not null check (tipo in ('entrada', 'saida', 'ajuste')),
  quantidade numeric(12,2) not null,        -- positiva; saída e ajuste negativo pelo sinal do tipo
  entrega_id bigint references public.entrega (id),
  guia_id bigint references public.guia_fornecimento (id),
  pedido_id bigint references public.pedido (id),
  em date not null default current_date,
  observacao text,
  criado_em timestamptz not null default now(),
  criado_por uuid default auth.uid()
);

-- ===========================================================================
-- PAGAMENTO
-- ===========================================================================
create table public.unidade_consumidora (
  id bigint generated always as identity primary key,
  contrato_id bigint references public.contrato (id),
  numero text,                              -- nº da UC
  descricao text not null,                  -- ex.: EQUATORIAL – 24º BIS
  ativo boolean not null default true,
  criado_em timestamptz, criado_por uuid, atualizado_em timestamptz, atualizado_por uuid
);

create table public.fatura (
  id bigint generated always as identity primary key,
  codigo text unique,                       -- FAT-2026-0001
  contrato_id bigint references public.contrato (id),
  unidade_consumidora_id bigint references public.unidade_consumidora (id),
  empenho_id bigint references public.empenho (id),
  numero text,
  competencia date,                         -- 1º dia do mês de referência
  valor numeric(14,2) not null default 0,
  vencimento date,
  atestada_em date,
  nup text,
  etapa text not null default 'recebida',
  etapa_desde timestamptz, responsavel text, prazo date, observacao text,
  cancelado boolean not null default false, motivo_cancelamento text,
  criado_em timestamptz, criado_por uuid, atualizado_em timestamptz, atualizado_por uuid
);

create table public.liquidacao (
  id bigint generated always as identity primary key,
  codigo text unique,                       -- LIQ-2026-0001
  entrega_id bigint references public.entrega (id),
  fatura_id bigint references public.fatura (id),
  valor numeric(14,2) not null default 0,
  enviado_em date,
  liquidado_em date,
  pago_em date,
  conformidade_em date,
  devolucoes int not null default 0,
  etapa text not null default 'na_tesouraria',
  etapa_desde timestamptz, responsavel text, prazo date, observacao text,
  cancelado boolean not null default false, motivo_cancelamento text,
  criado_em timestamptz, criado_por uuid, atualizado_em timestamptz, atualizado_por uuid,
  check (entrega_id is not null or fatura_id is not null)
);

-- ===========================================================================
-- SISTEMA: documentos e comentários ligados a qualquer registro
-- ===========================================================================
create table public.documento (
  id bigint generated always as identity primary key,
  tabela text not null,
  registro_id bigint not null,
  tipo text not null,                       -- NE, NF, TREM, DIEx, guia, fatura, outro
  nome text not null,
  drive_id text,                            -- id do arquivo no Google Drive
  url text,                                 -- ou link externo
  retirado boolean not null default false,
  criado_em timestamptz not null default now(),
  criado_por uuid default auth.uid()
);
create index documento_registro on public.documento (tabela, registro_id);

create table public.comentario (
  id bigint generated always as identity primary key,
  tabela text not null,
  registro_id bigint not null,
  tipo text not null default 'observacao' check (tipo in ('observacao', 'pendencia', 'cobranca')),
  texto text not null,
  resolvido boolean not null default false,
  criado_em timestamptz not null default now(),
  criado_por uuid default auth.uid()
);
create index comentario_registro on public.comentario (tabela, registro_id);

-- ===========================================================================
-- GATILHOS PADRÃO
-- ===========================================================================
select app.padronizar(t, false) from unnest(array['secao', 'fornecedor', 'militar', 'item_material', 'unidade_consumidora']) t;
select app.padronizar(t, true)  from unnest(array['credito', 'contrato', 'requisicao', 'empenho', 'epc_destino', 'entrega',
  'guia_fornecimento', 'trem', 'bem', 'movimentacao', 'pedido', 'fatura', 'liquidacao']) t;

create trigger requisicao_codigo   before insert on public.requisicao        for each row execute function app.gerar_codigo('REQ');
create trigger entrega_codigo      before insert on public.entrega           for each row execute function app.gerar_codigo('ENT');
create trigger guia_codigo         before insert on public.guia_fornecimento for each row execute function app.gerar_codigo('GF');
create trigger bem_codigo          before insert on public.bem               for each row execute function app.gerar_codigo('BEM');
create trigger movimentacao_codigo before insert on public.movimentacao      for each row execute function app.gerar_codigo('MOV');
create trigger pedido_codigo       before insert on public.pedido            for each row execute function app.gerar_codigo('PED');
create trigger fatura_codigo       before insert on public.fatura            for each row execute function app.gerar_codigo('FAT');
create trigger liquidacao_codigo   before insert on public.liquidacao        for each row execute function app.gerar_codigo('LIQ');
create trigger epc_codigo          before insert on public.epc_destino       for each row execute function app.gerar_codigo('EPC');

-- TREM: código pelo número do TREM (TREM-2026-097); sem número, usa o próximo.
create or replace function app.codigo_trem() returns trigger
language plpgsql as $$
begin
  if new.codigo is null or new.codigo = '' then
    if new.numero is null then
      new.codigo := app.proximo_codigo('TREM', 3);
      new.numero := split_part(new.codigo, '-', 3)::int;
    else
      new.codigo := 'TREM-' || extract(year from coalesce(new.nomeado_em, current_date))::int || '-' || lpad(new.numero::text, 3, '0');
      perform app.registrar_codigo(new.codigo);
    end if;
  else
    perform app.registrar_codigo(new.codigo);
  end if;
  if new.prazo is null and new.nomeado_em is not null then
    new.prazo := new.nomeado_em + coalesce((select valor::int from public.config where chave = 'prazo_trem_dias'), 10);
  end if;
  return new;
end $$;
create trigger trem_codigo before insert on public.trem for each row execute function app.codigo_trem();

-- Movimentação concluída transfere a carga do bem
create or replace function app.transferir_carga() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.etapa = 'transferida' and old.etapa is distinct from 'transferida' then
    update bem set secao_detentora_id = new.secao_destino_id, etapa = 'transferida' where id = new.bem_id;
  end if;
  return new;
end $$;
create trigger movimentacao_transferir after update on public.movimentacao for each row execute function app.transferir_carga();
