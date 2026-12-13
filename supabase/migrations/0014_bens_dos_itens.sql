-- 0014 – Bens permanentes a partir dos itens permanentes das NEs recebidas
--
-- NE recebida = tem entrega com material recebido (etapa além de "aguardando entrega")
-- ou já foi liquidada no SIAFI. Para cada item permanente dela o sistema mantém bens
-- que somam a quantidade do item:
--   1. aproveita bens já cadastrados (planilha antiga ou lançados à mão) da mesma entrega
--      ou com a mesma NF, cujo nome combina com o item → só liga o bem ao item;
--   2. o que faltar vira bem novo: "Aguardando TREM" se o TREM não terminou,
--      "No depósito" se o TREM foi concluído ou a NE já está paga.
-- Roda sozinho quando a entrega é recebida, quando a NE é liquidada e quando chegam itens.
-- Importação de itens: material permanente passa a entrar também em NE paga (consumo, não).

alter table public.bem
  add column if not exists empenho_item_id bigint references public.empenho_item (id),
  add column if not exists valor_unitario numeric(14,2);
create index if not exists bem_empenho_item on public.bem (empenho_item_id);

-- só os dígitos (NF "584.0" da planilha = "584")
create or replace function app.so_digitos(p text)
returns text language sql immutable set search_path = public, app as $$
  select nullif(regexp_replace(regexp_replace(coalesce(p, ''), '\.0+$', ''), '\D', '', 'g'), '')
$$;

-- nome curto do item: até a 1ª vírgula ou " - "
create or replace function app.nome_curto(p text)
returns text language sql immutable set search_path = public, app as $$
  select trim(regexp_replace(coalesce(p, ''), '\s*(,| - ).*$', ''))
$$;

-- o nome do bem combina com o item? 1ª palavra do bem (ou as duas primeiras, se curta)
-- aparece no nome curto do item: "Computador" × "MICROCOMPUTADOR", "Web Cam" × "WEBCAM"
create or replace function app.bem_combina(p_bem text, p_item text)
returns boolean language plpgsql immutable set search_path = public, app as $$
declare
  palavras text[] := regexp_split_to_array(trim(regexp_replace(app.texto_simples(p_bem), '[^A-Z ]', ' ', 'g')), '\s+');
  chave text := coalesce(palavras[1], '');
  item text := regexp_replace(app.texto_simples(app.nome_curto(p_item)), '[^A-Z]', '', 'g');
begin
  if length(chave) < 4 then chave := chave || coalesce(palavras[2], ''); end if;
  if length(chave) < 4 then return false; end if;
  return position(left(chave, 6) in item) > 0;
end $$;

create or replace function app.gerar_bens(p_empenho_id bigint)
returns int language plpgsql security definer set search_path = public, app as $$
declare
  e record; ent record; r record; v_qtd int; v_novos int := 0; v_almox bigint; v_etapa text; v_trem_ok boolean;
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

  for r in select * from empenho_item where empenho_id = e.id and tipo = 'permanente' and quantidade > 0 order by numero loop
    -- 1. aproveita bens já cadastrados desta NE (mesma entrega ou mesma NF) com nome compatível
    update bem b set empenho_item_id = r.id,
           entrega_id = coalesce(b.entrega_id, ent.id),
           nf = coalesce(app.so_digitos(b.nf), ent.nf),
           valor_unitario = coalesce(b.valor_unitario, r.valor_unitario)
     where not b.cancelado and b.empenho_item_id is null
       and app.bem_combina(b.descricao, r.descricao)
       and (b.entrega_id in (select x.id from entrega x where x.empenho_id = e.id)
            or (b.entrega_id is null and app.so_digitos(b.nf) is not null
                and app.so_digitos(b.nf) in (select app.so_digitos(x.nf) from entrega x where x.empenho_id = e.id and not x.cancelado)));

    -- 2. o que faltar vira bem novo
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

create or replace function app.gerar_bens_trg()
returns trigger language plpgsql security definer set search_path = public, app as $$
begin
  perform app.gerar_bens(new.empenho_id);
  return new;
end $$;

create or replace function app.gerar_bens_empenho_trg()
returns trigger language plpgsql security definer set search_path = public, app as $$
begin
  if coalesce(new.siafi_liquidado, 0) > 0 and coalesce(old.siafi_liquidado, 0) = 0
     or (new.etapa in ('liquidada', 'paga') and old.etapa is distinct from new.etapa) then
    perform app.gerar_bens(new.id);
  end if;
  return new;
end $$;

drop trigger if exists entrega_gera_bens on public.entrega;
create trigger entrega_gera_bens after insert or update of etapa on public.entrega
  for each row when (new.etapa <> 'aguardando_entrega' and not new.cancelado)
  execute function app.gerar_bens_trg();

drop trigger if exists item_gera_bens on public.empenho_item;
create trigger item_gera_bens after insert on public.empenho_item
  for each row when (new.tipo = 'permanente')
  execute function app.gerar_bens_trg();

drop trigger if exists empenho_gera_bens on public.empenho;
create trigger empenho_gera_bens after update of siafi_liquidado, etapa on public.empenho
  for each row execute function app.gerar_bens_empenho_trg();

-- visão: mesmas colunas de antes + origem (NE, UG, item) e valores, no fim
create or replace view public.v_bem with (security_invoker = true) as
select b.id, b.codigo, b.item_material_id, b.descricao, b.quantidade, b.patrimonio, b.entrega_id, b.nf,
       b.secao_destino_id, b.secao_detentora_id, b.etapa, b.etapa_desde, b.responsavel, b.prazo, b.observacao,
       b.cancelado, b.motivo_cancelamento, b.criado_em, b.criado_por, b.atualizado_em, b.atualizado_por,
       app.etapa_nome('bem', b.etapa) as etapa_nome,
       app.situacao(b.cancelado, 'bem', b.etapa, b.prazo) as situacao,
       (current_date - b.etapa_desde::date) as dias_na_etapa,
       sd.sigla as destino, sh.sigla as detentor,
       b.empenho_item_id, b.valor_unitario,
       (b.quantidade * coalesce(b.valor_unitario, i.valor_unitario)) as valor_total,
       e.id as empenho_id, e.codigo as ne, e.ug, f.nome as fornecedor,
       i.descricao as item_descricao, i.numero as item_numero
  from public.bem b
  left join public.secao sd on sd.id = b.secao_destino_id
  left join public.secao sh on sh.id = b.secao_detentora_id
  left join public.empenho_item i on i.id = b.empenho_item_id
  left join public.entrega en on en.id = b.entrega_id
  left join public.empenho e on e.id = coalesce(i.empenho_id, en.empenho_id)
  left join public.fornecedor f on f.id = e.fornecedor_id;

-- importação de itens: permanente também em NE paga (precisa virar bem); consumo de NE paga continua fora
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
      when cancelado or etapa = 'anulada' or valor_ne <= 0 then 'fechado'
      when etapa = 'paga' and tipo is distinct from 'permanente' then 'fechado'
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

-- todas as NEs já recebidas com itens permanentes
select set_config('app.observacao', 'Bens gerados dos itens permanentes das NEs recebidas', true);
select app.gerar_bens(id) from public.empenho
 where id in (select empenho_id from public.empenho_item where tipo = 'permanente');
