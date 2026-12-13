-- 0015 – Aproveitamento dos bens já cadastrados mais esperto
--
-- Na carga real, bens lançados com outro nome ("Web Cam" × CAMERA VIDEOCONFERENCIA,
-- "Parafusadeira" × FURADEIRA E PARAFUSADEIRA, "Receiver" × AMPLIFICADOR SOM) viraram bem novo
-- em duplicidade. Agora:
--   • o nome do bem é procurado também na descrição completa do item, não só no nome curto;
--   • sobra única: se na mesma NF sobrou 1 item sem bem e 1 bem sem item, um é do outro;
--   • só depois disso o que faltar vira bem novo.

create or replace function app.bem_combina(p_bem text, p_item text)
returns boolean language plpgsql immutable set search_path = public, app as $$
declare
  palavras text[] := regexp_split_to_array(trim(regexp_replace(app.texto_simples(p_bem), '[^A-Z ]', ' ', 'g')), '\s+');
  chave text := coalesce(palavras[1], '');
  item text := regexp_replace(app.texto_simples(p_item), '[^A-Z]', '', 'g');
begin
  if length(chave) < 4 then chave := chave || coalesce(palavras[2], ''); end if;
  if length(chave) < 4 then return false; end if;
  return position(left(chave, 6) in item) > 0;
end $$;

-- bens soltos (sem item) que pertencem a esta NE: mesma entrega ou mesma NF de entrega dela
create or replace function app.bem_da_ne(b public.bem, p_empenho_id bigint)
returns boolean language sql stable set search_path = public, app as $$
  select not b.cancelado and b.empenho_item_id is null
     and (b.entrega_id in (select x.id from entrega x where x.empenho_id = p_empenho_id)
          or (b.entrega_id is null and app.so_digitos(b.nf) is not null
              and app.so_digitos(b.nf) in (select app.so_digitos(x.nf) from entrega x
                                            where x.empenho_id = p_empenho_id and not x.cancelado)))
$$;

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
