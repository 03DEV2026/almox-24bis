-- 0017 – Bens "previstos" ligados ao item da NE
--
-- Os previstos da planilha do Correa (material em trânsito / a empenhar) passam a ser ligados ao item
-- da NE. Quando a entrega dessa NE é recebida, o próprio previsto avança (Aguardando TREM ou
-- No depósito) e recebe a NF — não nasce outro bem em duplicidade.

create or replace function app.gerar_bens(p_empenho_id bigint)
returns int language plpgsql security definer set search_path = public, app as $$
declare
  e record; ent record; r record; v_qtd int; v_novos int := 0; v_almox bigint; v_etapa text; v_trem_ok boolean;
  v_item bigint; v_bem bigint;
begin
  select * into e from empenho where id = p_empenho_id;
  if e.id is null or e.cancelado or e.etapa = 'anulada' then return 0; end if;
  select en.* into ent from entrega en
   where en.empenho_id = e.id and not en.cancelado and en.etapa <> 'aguardando_entrega'
   order by en.id limit 1;
  if ent.id is null and coalesce(e.siafi_liquidado, 0) = 0 and e.etapa not in ('liquidada', 'paga') then
    return 0;   -- material ainda não recebido
  end if;
  v_almox := app.secao_id('ALMOX');
  v_trem_ok := ent.id is not null and (
      ent.etapa in ('trem_concluido', 'nf_assinada_od', 'enviada_tesouraria')
      or exists (select 1 from trem t where t.entrega_id = ent.id and not t.cancelado and t.etapa = 'concluido'));
  v_etapa := case when e.etapa = 'paga' or v_trem_ok then 'deposito' else 'aguardando_trem' end;

  -- 0. bens "previstos" já ligados a itens desta NE: o material chegou → avançam (não geram outro bem)
  update bem b set etapa = v_etapa, entrega_id = coalesce(b.entrega_id, ent.id), nf = coalesce(app.so_digitos(b.nf), ent.nf),
         valor_unitario = coalesce(b.valor_unitario, (select valor_unitario from empenho_item where id = b.empenho_item_id))
   where b.etapa = 'previsto' and not b.cancelado
     and b.empenho_item_id in (select id from empenho_item where empenho_id = e.id);

  -- 1. aproveita bens já cadastrados desta NE com nome compatível
  for r in select * from empenho_item where empenho_id = e.id and tipo = 'permanente' and quantidade > 0 order by numero loop
    update bem b set empenho_item_id = r.id, entrega_id = coalesce(b.entrega_id, ent.id),
           nf = coalesce(app.so_digitos(b.nf), ent.nf), valor_unitario = coalesce(b.valor_unitario, r.valor_unitario)
     where app.bem_da_ne(b, e.id) and app.bem_combina(b.descricao, r.descricao);
  end loop;

  -- 2. sobra única: 1 item sem bem e 1 bem solto desta NE
  select min(i.id) into v_item from empenho_item i
   where i.empenho_id = e.id and i.tipo = 'permanente' and i.quantidade > 0
     and not exists (select 1 from bem b where b.empenho_item_id = i.id and not b.cancelado)
  having count(*) = 1;
  select min(b.id) into v_bem from bem b where app.bem_da_ne(b, e.id) having count(*) = 1;
  if v_item is not null and v_bem is not null then
    update bem b set empenho_item_id = v_item, entrega_id = coalesce(b.entrega_id, ent.id),
           nf = coalesce(app.so_digitos(b.nf), ent.nf),
           valor_unitario = coalesce(b.valor_unitario, (select valor_unitario from empenho_item where id = v_item))
     where b.id = v_bem;
  end if;

  -- 3. o que faltar vira bem novo
  for r in select * from empenho_item where empenho_id = e.id and tipo = 'permanente' and quantidade > 0 order by numero loop
    select coalesce(sum(quantidade), 0) into v_qtd from bem where empenho_item_id = r.id and not cancelado;
    if v_qtd < ceil(r.quantidade) then
      insert into bem (descricao, quantidade, empenho_item_id, entrega_id, nf, valor_unitario,
                       secao_destino_id, secao_detentora_id, etapa, observacao)
      values (app.nome_curto(r.descricao), ceil(r.quantidade)::int - v_qtd, r.id, ent.id, ent.nf, r.valor_unitario,
              e.secao_id, case when v_etapa = 'deposito' then v_almox end, v_etapa,
              'Gerado do item ' || r.numero || ' da ' || e.codigo || coalesce(' (UG ' || e.ug || ')', '')
              || '. Destino = setor responsável da NE; confirmar com o Fisc Adm.');
      v_novos := v_novos + 1;
    end if;
  end loop;
  return v_novos;
end $$;
