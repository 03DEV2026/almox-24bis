-- 0011 – Itens dos empenhos (relatório de itens da NE do SIAFI: INCLUSÃO / REFORÇO / ANULAÇÃO)
--
-- Regras (decididas pelo almox):
--  * só empenhos abertos: não cancelados, não pagos, não anulados e com valor > 0;
--  * material permanente (ND 4490.52): todos os itens;
--  * material de consumo (ND 3390.30): fora os insumos de alimentação (NE com enquadramento
--    ALIMENTAÇÃO: gêneros, gás e vasilhame do rancho) e os de saúde (odontológico, medicamento,
--    reagente, material médico-hospitalar…), reconhecidos pela descrição do item;
--  * serviços e demais NDs: sem itens.
-- O enquadramento "SAÚDE" do SIAFI é a fonte do recurso, não o tipo do item: cimento ou cabo
-- de rede empenhados como SAÚDE entram normalmente.

create table public.empenho_item (
  id bigint generated always as identity primary key,
  empenho_id bigint not null references public.empenho (id),
  numero int not null,                       -- nº do item na NE
  item_compra text,                          -- nº do item na compra (pregão/dispensa)
  descricao text not null,
  tipo text not null check (tipo in ('permanente', 'consumo')),
  quantidade numeric(14,4) not null,         -- líquida: inclusões + reforços − anulações
  valor_unitario numeric(14,2),
  valor_total numeric(14,2),
  quantidade_entregue numeric(14,4),
  siafi_em date,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz,
  unique (empenho_id, numero)
);
create index on public.empenho_item (empenho_id);

alter table public.empenho_item enable row level security;
create policy empenho_item_ler on public.empenho_item for select to authenticated using (app.pode_ler());
create policy empenho_item_incluir on public.empenho_item for insert to authenticated with check (app.pode_escrever());
create policy empenho_item_alterar on public.empenho_item for update to authenticated
  using (app.pode_escrever()) with check (app.pode_escrever());
revoke all on public.empenho_item from anon;

create view public.v_empenho_item with (security_invoker = true) as
select i.*, e.codigo as ne, e.ug,
       case when i.quantidade > 0 then greatest(i.quantidade - coalesce(i.quantidade_entregue, 0), 0) end as a_entregar
  from public.empenho_item i
  join public.empenho e on e.id = i.empenho_id;
revoke all on public.v_empenho_item from anon;
grant select on public.v_empenho_item to authenticated;

-- insumo de saúde pela descrição do item
create or replace function app.item_de_saude(p_descricao text)
returns boolean language sql immutable set search_path = public, app as $$
  select app.texto_simples(p_descricao) ~
    ('ODONTOLOG|ENDODONT|DENTAL|MEDICAMENT|USO MEDICO|MEDICO.HOSPITALAR|HOSPITALAR|CIRURGIC|REAGENTE|'
     'DIAGNOSTICO CLINICO|LABORATORI|DOSAGEM|INJETAVEL|COMPRIMIDO|AMPOLA|SERINGA|AGULHA|CATETER|ANESTESI|'
     'LIDOCAINA|CURATIVO|\mGAZE\M|ATADURA|ESPARADRAPO|SUTURA|\mSONDA\M|LUVA (DE )?PROCEDIMENTO|'
     'MASCARA CIRURG|[0-9] ?MG\M|MG/ML')
$$;

-- p_itens: um elemento por item já consolidado (UG, NE, nº do item, quantidade e valor líquidos)
create or replace function public.importar_siafi_itens(p_itens jsonb)
returns jsonb language plpgsql security definer set search_path = public, app as $$
declare
  v_linhas int; v_incl int; v_atual int; v_nes int;
  v_sem_ne int; v_fechado int; v_servico int; v_alim int; v_saude int; v_anulado int;
begin
  if not (app.pode_escrever() or current_setting('role') in ('none', 'service_role')) then
    raise exception 'Sem permissão';
  end if;

  drop table if exists _it;
  create temp table _it on commit drop as
  select x.*, e.id empenho_id, e.etapa, e.cancelado, e.valor valor_ne, e.enquadramento,
         case when e.nd like '4490%' or e.nd = '52' then 'permanente'
              when e.nd in ('339030', '339130', '30') then 'consumo' end as tipo
    from (select nullif(trim(j ->> 'ug'), '') ug, upper(trim(j ->> 'codigo')) codigo, (j ->> 'numero')::int numero,
                 nullif(trim(j ->> 'item_compra'), '') item_compra, trim(j ->> 'descricao') descricao,
                 coalesce(nullif(j ->> 'quantidade', '')::numeric, 0) quantidade,
                 nullif(j ->> 'valor_unitario', '')::numeric valor_unitario,
                 coalesce(nullif(j ->> 'valor_total', '')::numeric, 0) valor_total
            from jsonb_array_elements(p_itens) j) x
    left join empenho e on e.ug = x.ug and e.codigo = x.codigo;
  get diagnostics v_linhas = row_count;

  alter table _it add column motivo text;
  update _it set motivo = case
      when empenho_id is null then 'sem_ne'
      when cancelado or etapa in ('paga', 'anulada') or valor_ne <= 0 then 'fechado'
      when tipo is null then 'servico'
      when tipo = 'consumo' and app.texto_simples(enquadramento) = 'ALIMENTACAO' then 'alimento'
      when tipo = 'consumo' and app.item_de_saude(descricao) then 'saude'
      when valor_total <= 0 and not exists (select 1 from empenho_item i
                                             where i.empenho_id = _it.empenho_id and i.numero = _it.numero) then 'anulado'
    end;

  select count(*) filter (where motivo = 'sem_ne'), count(*) filter (where motivo = 'fechado'),
         count(*) filter (where motivo = 'servico'), count(*) filter (where motivo = 'alimento'),
         count(*) filter (where motivo = 'saude'), count(*) filter (where motivo = 'anulado')
    into v_sem_ne, v_fechado, v_servico, v_alim, v_saude, v_anulado from _it;

  update empenho_item i set
    item_compra = s.item_compra, descricao = s.descricao, tipo = s.tipo,
    quantidade = greatest(s.quantidade, 0), valor_unitario = s.valor_unitario,
    valor_total = greatest(s.valor_total, 0), siafi_em = current_date, atualizado_em = now()
    from _it s
   where s.motivo is null and i.empenho_id = s.empenho_id and i.numero = s.numero;
  get diagnostics v_atual = row_count;

  insert into empenho_item (empenho_id, numero, item_compra, descricao, tipo, quantidade, valor_unitario, valor_total, siafi_em)
  select empenho_id, numero, item_compra, descricao, tipo, quantidade, valor_unitario, valor_total, current_date
    from _it s
   where motivo is null
     and not exists (select 1 from empenho_item i where i.empenho_id = s.empenho_id and i.numero = s.numero);
  get diagnostics v_incl = row_count;

  select count(distinct empenho_id) into v_nes from _it where motivo is null;

  return jsonb_build_object('linhas', v_linhas, 'empenhos', v_nes, 'itens_novos', v_incl, 'itens_atualizados', v_atual,
                            'ignorados_sem_ne', v_sem_ne, 'ignorados_pagos_ou_anulados', v_fechado,
                            'ignorados_servico', v_servico, 'ignorados_alimentacao', v_alim, 'ignorados_saude', v_saude,
                            'ignorados_item_anulado', v_anulado);
end $$;
revoke execute on function public.importar_siafi_itens(jsonb) from public, anon;
grant execute on function public.importar_siafi_itens(jsonb) to authenticated;
