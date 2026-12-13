-- 0019 – Entrega parcial por item
--
-- Quando a NE chega só em parte (ex.: chegaram as cadeiras, as mesas não), informa-se a
-- "quantidade entregue" de cada item. Os bens previstos avançam só até essa quantidade;
-- o restante continua "Previsto". Sem quantidade informada em nenhum item, vale a NE inteira.

create or replace function app.gerar_bens(p_empenho_id bigint)
returns int language plpgsql security definer set search_path = public, app as $$
declare
  e record; ent record; r record; p record; v_qtd int; v_resta int; v_novos int := 0; v_almox bigint;
  v_etapa text; v_trem_ok boolean; v_recebido boolean; v_item bigint; v_bem bigint;
  v_parcial boolean; v_recebida int;
begin
  select * into e from empenho where id = p_empenho_id;
  if e.id is null then return 0; end if;

  if e.cancelado or e.etapa = 'anulada' or coalesce(e.valor, 0) <= 0 then
    update bem set cancelado = true, motivo_cancelamento = 'NE ' || e.codigo || ' anulada/cancelada: material não virá'
     where etapa = 'previsto' and not cancelado
       and empenho_item_id in (select id from empenho_item where empenho_id = e.id);
    return 0;
  end if;

  select en.* into ent from entrega en
   where en.empenho_id = e.id and not en.cancelado and en.etapa <> 'aguardando_entrega'
   order by en.id limit 1;
  v_recebido := ent.id is not null or coalesce(e.siafi_liquidado, 0) > 0 or e.etapa in ('liquidada', 'paga');

  -- NE não recebida: o que falta de cada item vira "Previsto"
  if not v_recebido then
    for r in select * from empenho_item where empenho_id = e.id and tipo = 'permanente' and quantidade > 0 order by numero loop
      select coalesce(sum(quantidade), 0) into v_qtd from bem where empenho_item_id = r.id and not cancelado;
      -- quantidade do item diminuiu (anulação parcial): previstos encolhem
      v_resta := v_qtd - ceil(r.quantidade)::int;
      for p in select * from bem where empenho_item_id = r.id and not cancelado and etapa = 'previsto' order by id desc loop
        exit when v_resta <= 0;
        if p.quantidade <= v_resta then
          update bem set cancelado = true, motivo_cancelamento = 'Quantidade do item da NE reduzida' where id = p.id;
        else
          update bem set quantidade = p.quantidade - v_resta where id = p.id;
        end if;
        v_resta := v_resta - p.quantidade;
      end loop;
      if v_qtd < ceil(r.quantidade) then
        insert into bem (descricao, quantidade, empenho_item_id, valor_unitario, secao_destino_id, etapa, observacao)
        values (app.nome_curto(r.descricao), ceil(r.quantidade)::int - v_qtd, r.id, r.valor_unitario, e.secao_id, 'previsto',
                'Previsto do item ' || r.numero || ' da ' || e.codigo || coalesce(' (UG ' || e.ug || ')', '')
                || ': material ainda não recebido. Destino = setor responsável da NE.');
        v_novos := v_novos + 1;
      end if;
    end loop;
    return v_novos;
  end if;

  v_almox := app.secao_id('ALMOX');
  v_trem_ok := ent.id is not null and (
      ent.etapa in ('trem_concluido', 'nf_assinada_od', 'enviada_tesouraria')
      or exists (select 1 from trem t where t.entrega_id = ent.id and not t.cancelado and t.etapa = 'concluido'));
  v_etapa := case when e.etapa = 'paga' or v_trem_ok then 'deposito' else 'aguardando_trem' end;

  -- 1. aproveita bens já cadastrados desta NE (mesma NF/entrega) com nome compatível
  for r in select * from empenho_item where empenho_id = e.id and tipo = 'permanente' and quantidade > 0 order by numero loop
    update bem b set empenho_item_id = r.id, entrega_id = coalesce(b.entrega_id, ent.id),
           nf = coalesce(app.so_digitos(b.nf), ent.nf), valor_unitario = coalesce(b.valor_unitario, r.valor_unitario)
     where app.bem_da_ne(b, e.id) and app.bem_combina(b.descricao, r.descricao);
  end loop;

  -- 2. sobra única: 1 item sem bem físico e 1 bem solto desta NE
  select min(i.id) into v_item from empenho_item i
   where i.empenho_id = e.id and i.tipo = 'permanente' and i.quantidade > 0
     and not exists (select 1 from bem b where b.empenho_item_id = i.id and not b.cancelado and b.etapa <> 'previsto')
  having count(*) = 1;
  select min(b.id) into v_bem from bem b where app.bem_da_ne(b, e.id) having count(*) = 1;
  if v_item is not null and v_bem is not null then
    update bem b set empenho_item_id = v_item, entrega_id = coalesce(b.entrega_id, ent.id),
           nf = coalesce(app.so_digitos(b.nf), ent.nf),
           valor_unitario = coalesce(b.valor_unitario, (select valor_unitario from empenho_item where id = v_item))
     where b.id = v_bem;
  end if;

  -- entrega parcial: se algum item da NE tem "quantidade entregue" informada, vale item a item
  v_parcial := exists (select 1 from empenho_item where empenho_id = e.id and quantidade_entregue is not null);

  for r in select * from empenho_item where empenho_id = e.id and tipo = 'permanente' and quantidade > 0 order by numero loop
    -- 3. previstos avançam até a quantidade recebida (o resto continua previsto)
    select coalesce(sum(quantidade), 0) into v_qtd from bem
     where empenho_item_id = r.id and not cancelado and etapa <> 'previsto';
    v_recebida := case when v_parcial then least(ceil(coalesce(r.quantidade_entregue, 0)), ceil(r.quantidade))::int
                       else ceil(r.quantidade)::int end;
    v_resta := v_recebida - v_qtd;
    for p in select * from bem where empenho_item_id = r.id and not cancelado and etapa = 'previsto' order by id loop
      exit when v_resta <= 0;
      if p.quantidade <= v_resta then
        update bem set etapa = v_etapa, entrega_id = coalesce(entrega_id, ent.id), nf = coalesce(app.so_digitos(nf), ent.nf),
               valor_unitario = coalesce(valor_unitario, r.valor_unitario)
         where id = p.id;
        v_resta := v_resta - p.quantidade;
      else
        -- parte chegou: o previsto fica com o que falta e a parte recebida vira outro bem
        update bem set quantidade = p.quantidade - v_resta where id = p.id;
        insert into bem (descricao, quantidade, empenho_item_id, entrega_id, nf, valor_unitario,
                         secao_destino_id, etapa, observacao)
        values (p.descricao, v_resta, r.id, ent.id, ent.nf, coalesce(p.valor_unitario, r.valor_unitario),
                p.secao_destino_id, v_etapa, concat_ws(' | ', p.observacao, 'Parte recebida do ' || p.codigo));
        v_resta := 0;
      end if;
    end loop;
    -- 4. recebido sem previsto suficiente vira bem novo
    if v_resta > 0 then
      insert into bem (descricao, quantidade, empenho_item_id, entrega_id, nf, valor_unitario,
                       secao_destino_id, secao_detentora_id, etapa, observacao)
      values (app.nome_curto(r.descricao), v_resta, r.id, ent.id, ent.nf, r.valor_unitario,
              e.secao_id, null, v_etapa,
              'Gerado do item ' || r.numero || ' da ' || e.codigo || coalesce(' (UG ' || e.ug || ')', '')
              || '. Destino = setor responsável da NE; confirmar com o Fisc Adm.');
      v_novos := v_novos + 1;
    end if;
    -- 5. previsto além da quantidade do item (já coberto) é cancelado
    select coalesce(sum(quantidade), 0) - ceil(r.quantidade)::int into v_resta from bem
     where empenho_item_id = r.id and not cancelado;
    for p in select * from bem where empenho_item_id = r.id and not cancelado and etapa = 'previsto' order by id desc loop
      exit when v_resta <= 0;
      if p.quantidade <= v_resta then
        update bem set cancelado = true, motivo_cancelamento = 'Previsto já coberto por bem recebido do mesmo item' where id = p.id;
      else
        update bem set quantidade = p.quantidade - v_resta where id = p.id;
      end if;
      v_resta := v_resta - p.quantidade;
    end loop;
    -- 6. item com parte ainda não recebida e sem previsto: volta a prever o que falta
    select coalesce(sum(quantidade), 0) into v_qtd from bem where empenho_item_id = r.id and not cancelado;
    if v_qtd < ceil(r.quantidade) then
      insert into bem (descricao, quantidade, empenho_item_id, valor_unitario, secao_destino_id, etapa, observacao)
      values (app.nome_curto(r.descricao), ceil(r.quantidade)::int - v_qtd, r.id, r.valor_unitario, e.secao_id, 'previsto',
              'Previsto do item ' || r.numero || ' da ' || e.codigo || ': parte ainda não recebida.');
    end if;
  end loop;
  return v_novos;
end $$;


drop trigger if exists item_gera_bens on public.empenho_item;
create trigger item_gera_bens after insert or update of quantidade, quantidade_entregue, tipo on public.empenho_item
  for each row when (new.tipo = 'permanente')
  execute function app.gerar_bens_item_trg();
