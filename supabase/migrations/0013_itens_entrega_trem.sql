-- 0013 – Itens da NE na entrega e no TREM
-- A entrega aponta para o empenho e o TREM para a entrega: os itens vêm da NE.
--  * v_entrega_item / v_trem_item: lista de itens para a ficha da entrega e do TREM;
--  * coluna "itens" em v_entrega e v_trem: resumo ("11 × MESA ESCRITORIO; 3 × CADEIRA…"),
--    usado na busca; sem itens na NE (guia, NE antiga), vale o texto antigo de material.

-- resumo dos itens de uma NE: quantidade × descrição curta (até a 1ª vírgula ou " - ")
create or replace function app.itens_resumo(p_empenho_id bigint)
returns text language sql stable set search_path = public, app as $$
  select string_agg(regexp_replace(i.quantidade::text, '\.?0+$', '') || ' × '
                    || regexp_replace(i.descricao, '\s*(,| - ).*$', ''), '; ' order by i.numero)
    from public.empenho_item i
   where i.empenho_id = p_empenho_id and i.quantidade > 0
$$;

create view public.v_entrega_item with (security_invoker = true) as
select i.*, e.codigo as ne, e.ug, en.id as entrega_id,
       case when i.quantidade > 0 then greatest(i.quantidade - coalesce(i.quantidade_entregue, 0), 0) end as a_entregar
  from public.empenho_item i
  join public.empenho e on e.id = i.empenho_id
  join public.entrega en on en.empenho_id = i.empenho_id and not en.cancelado;

create view public.v_trem_item with (security_invoker = true) as
select i.*, e.codigo as ne, e.ug, en.id as entrega_id, t.id as trem_id,
       case when i.quantidade > 0 then greatest(i.quantidade - coalesce(i.quantidade_entregue, 0), 0) end as a_entregar
  from public.empenho_item i
  join public.empenho e on e.id = i.empenho_id
  join public.entrega en on en.empenho_id = i.empenho_id and not en.cancelado
  join public.trem t on t.entrega_id = en.id and not t.cancelado;

-- visões já existentes: acrescenta "itens" no fim (definição igual à 0004 + a coluna nova)
create or replace view public.v_entrega with (security_invoker = true) as
select en.*,
       app.etapa_nome('entrega', en.etapa) as etapa_nome,
       app.situacao(en.cancelado, 'entrega', en.etapa, en.prazo) as situacao,
       (current_date - en.etapa_desde::date) as dias_na_etapa,
       e.codigo as ne,
       f.nome as fornecedor,
       s.sigla as secao,
       (select t.codigo from public.trem t where t.entrega_id = en.id and not t.cancelado order by t.id desc limit 1) as trem,
       coalesce(app.itens_resumo(en.empenho_id), en.material) as itens
  from public.entrega en
  left join public.empenho e on e.id = en.empenho_id
  left join public.fornecedor f on f.id = e.fornecedor_id
  left join public.secao s on s.id = e.secao_id;

create or replace view public.v_trem with (security_invoker = true) as
select t.*,
       app.etapa_nome('trem', t.etapa) as etapa_nome,
       app.situacao(t.cancelado, 'trem', t.etapa, t.prazo) as situacao,
       (current_date - t.etapa_desde::date) as dias_na_etapa,
       (select string_agg(m.nome_guerra, ', ' order by tm.funcao desc, m.nome_guerra)
          from public.trem_membro tm join public.militar m on m.id = tm.militar_id
         where tm.trem_id = t.id and tm.funcao = 'presidente') as presidente,
       (select string_agg(m.nome_guerra, ', ' order by m.nome_guerra)
          from public.trem_membro tm join public.militar m on m.id = tm.militar_id
         where tm.trem_id = t.id and tm.funcao = 'membro') as membros,
       en.codigo as entrega,
       e.codigo as ne,
       coalesce(app.itens_resumo(en.empenho_id), t.material, en.material) as itens
  from public.trem t
  left join public.entrega en on en.id = t.entrega_id
  left join public.empenho e on e.id = en.empenho_id;

revoke all on public.v_entrega_item, public.v_trem_item from anon;
grant select on public.v_entrega_item, public.v_trem_item to authenticated;
