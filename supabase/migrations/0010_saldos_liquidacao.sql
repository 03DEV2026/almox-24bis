-- 0010 – Saldos de liquidação do SIAFI ("planilhão": A LIQUIDAR, EM LIQUIDAÇÃO, LIQUIDADO, PAGO)
--
-- Regra de acompanhamento: o almox acompanha só o empenho com saldo a liquidar
-- (a liquidar + em liquidação > 0). Empenho totalmente pago é processo finalizado
-- (etapa Paga). Liquidado e ainda não pago sai do acompanhamento, mas continua
-- na etapa Liquidada (aguardando pagamento) até o SIAFI mostrar o pagamento.

alter table public.empenho
  add column if not exists siafi_a_liquidar numeric(14,2),
  add column if not exists siafi_em_liquidacao numeric(14,2),
  add column if not exists siafi_saldos_em date;

comment on column public.empenho.siafi_liquidado is 'Total liquidado no SIAFI (liquidado a pagar + pago)';
comment on column public.empenho.siafi_pago is 'Total pago no SIAFI';

-- etapa: agora também considera o valor "em liquidação" do SIAFI
drop function if exists app.etapa_empenho(bigint, numeric, numeric, numeric, text, date);
create or replace function app.etapa_empenho(p_id bigint, p_valor numeric, p_siafi_liq numeric, p_siafi_pago numeric,
                                             p_atual text, p_enviado date, p_siafi_em_liq numeric default 0)
returns text language plpgsql stable security definer set search_path = public, app as $$
declare
  v_nf   numeric;
  v_liq  numeric;
  v_pago numeric;
  v_em_liq boolean;
begin
  if p_atual = 'anulada' then return p_atual; end if;
  select coalesce(sum(valor), 0) into v_nf from entrega where empenho_id = p_id and not cancelado;
  select coalesce(sum(l.valor) filter (where l.etapa in ('liquidada', 'paga', 'na_conformidade', 'conforme')), 0),
         coalesce(sum(l.valor) filter (where l.etapa in ('paga', 'na_conformidade', 'conforme') or l.pago_em is not null), 0),
         coalesce(bool_or(l.etapa in ('na_tesouraria', 'devolvida')), false)
    into v_liq, v_pago, v_em_liq
    from liquidacao l join entrega e on e.id = l.entrega_id
   where e.empenho_id = p_id and not l.cancelado;
  v_liq  := greatest(v_liq, coalesce(p_siafi_liq, 0));
  v_pago := greatest(v_pago, coalesce(p_siafi_pago, 0));

  if p_valor > 0 and v_pago >= p_valor then return 'paga'; end if;
  if p_valor > 0 and v_liq >= p_valor then return 'liquidada'; end if;
  if v_em_liq or v_liq > 0 or coalesce(p_siafi_em_liq, 0) > 0 then return 'em_liquidacao'; end if;
  if p_valor > 0 and v_nf >= p_valor then return 'entregue'; end if;
  if v_nf > 0 then return 'entrega_parcial'; end if;
  if p_enviado is not null or p_atual = 'enviada' then return 'enviada'; end if;
  return 'emitida';
end $$;

create or replace function app.recalcular_empenho_trg()
returns trigger language plpgsql set search_path = public, app as $$
begin
  if not new.cancelado then
    new.etapa := app.etapa_empenho(new.id, new.valor, new.siafi_liquidado, new.siafi_pago, new.etapa,
                                   new.enviado_em, new.siafi_em_liquidacao);
  end if;
  return new;
end $$;

-- importação do planilhão: uma linha por UG + NE + ND (somadas aqui); só atualiza NEs que já existem
create or replace function public.importar_siafi_saldos(p_linhas jsonb)
returns jsonb language plpgsql security definer set search_path = public, app as $$
declare
  v_linhas int; v_nes int; v_atual int; v_fora int; v_pagas int; v_a_pagar int; v_saldo int; v_pend int;
begin
  if not (app.pode_escrever() or current_setting('role') in ('none', 'service_role')) then
    raise exception 'Sem permissão';
  end if;
  perform set_config('app.observacao', 'Saldos de liquidação do SIAFI (planilhão)', true);

  select count(*) into v_linhas from jsonb_array_elements(p_linhas);

  drop table if exists _sal;
  create temp table _sal on commit drop as
  select ug, codigo,
         sum(a_liquidar) a_liquidar, sum(em_liquidacao) em_liquidacao, sum(liquidado) liquidado, sum(pago) pago
    from (select nullif(trim(x ->> 'ug'), '') ug, upper(trim(x ->> 'codigo')) codigo,
                 coalesce(nullif(x ->> 'a_liquidar', '')::numeric, 0) a_liquidar,
                 coalesce(nullif(x ->> 'em_liquidacao', '')::numeric, 0) em_liquidacao,
                 coalesce(nullif(x ->> 'liquidado', '')::numeric, 0) liquidado,
                 coalesce(nullif(x ->> 'pago', '')::numeric, 0) pago
            from jsonb_array_elements(p_linhas) x) y
   where codigo ~ '^\d{4}NE\d{6}$' and ug is not null
   group by ug, codigo;
  get diagnostics v_nes = row_count;

  select count(*) into v_fora from _sal s
   where not exists (select 1 from empenho e where e.ug = s.ug and e.codigo = s.codigo);

  -- NE marcada como anulada aqui, mas com saldo a liquidar no SIAFI: só avisa (anular é decisão manual)
  insert into comentario (tabela, registro_id, tipo, texto)
  select 'empenho', e.id, 'pendencia',
         format('Está como anulada, mas o planilhão do SIAFI mostra %s a liquidar e %s pagos. Conferir.',
                app.reais(s.a_liquidar + s.em_liquidacao), app.reais(s.pago))
    from empenho e join _sal s on s.ug = e.ug and s.codigo = e.codigo
   where e.etapa = 'anulada' and not e.cancelado and s.a_liquidar + s.em_liquidacao > 0
     and not exists (select 1 from comentario c where c.tabela = 'empenho' and c.registro_id = e.id
                        and c.tipo = 'pendencia' and not c.resolvido and c.texto like 'Está como anulada, mas o planilhão%');
  get diagnostics v_pend = row_count;

  update empenho e set
    siafi_a_liquidar    = s.a_liquidar,
    siafi_em_liquidacao = s.em_liquidacao,
    siafi_liquidado     = s.liquidado + s.pago,
    siafi_pago          = s.pago,
    siafi_saldos_em     = current_date
    from _sal s
   where e.ug = s.ug and e.codigo = s.codigo;
  get diagnostics v_atual = row_count;

  select count(*) filter (where e.etapa = 'paga'),
         count(*) filter (where e.etapa = 'liquidada' and s.a_liquidar + s.em_liquidacao = 0),
         count(*) filter (where e.etapa <> 'anulada' and s.a_liquidar + s.em_liquidacao > 0)
    into v_pagas, v_a_pagar, v_saldo
    from empenho e join _sal s on s.ug = e.ug and s.codigo = e.codigo
   where e.controle_almox and not e.cancelado;

  return jsonb_build_object('linhas', v_linhas, 'nes', v_nes, 'atualizados', v_atual, 'nao_encontrados', v_fora,
                            'almox_pagos', v_pagas, 'almox_a_pagar', v_a_pagar, 'almox_com_saldo', v_saldo,
                            'pendencias', v_pend);
end $$;
revoke execute on function public.importar_siafi_saldos(jsonb) from public, anon;
grant execute on function public.importar_siafi_saldos(jsonb) to authenticated;

-- visão: saldo a liquidar e "em acompanhamento" (recriada: a tabela ganhou colunas)
drop view public.v_hoje;
drop view public.v_empenho_fora_siafi;
drop view public.v_empenho;
create view public.v_empenho with (security_invoker = true) as
select e.*,
       app.etapa_nome('empenho', e.etapa) as etapa_nome,
       app.situacao(e.cancelado, 'empenho', e.etapa, case when ac.acompanhar then e.prazo end) as situacao,
       (current_date - e.etapa_desde::date) as dias_na_etapa,
       (current_date - e.emitido_em) as dias_desde_emissao,
       f.nome as fornecedor, f.cnpj as fornecedor_cnpj,
       s.sigla as secao,
       coalesce(nf.total, 0) as valor_nf,
       greatest(e.valor - coalesce(nf.total, 0), 0) as saldo_sem_nf,
       nf.qtd as qtd_nf,
       (select count(*) from public.comentario c where c.tabela = 'empenho' and c.registro_id = e.id
           and c.tipo = 'pendencia' and not c.resolvido) as pendencias,
       (select max(c.criado_em) from public.comentario c where c.tabela = 'empenho' and c.registro_id = e.id
           and c.tipo = 'cobranca') as ultima_cobranca,
       pe.entrega_prazo,
       case when e.etapa in ('emitida', 'enviada', 'entrega_parcial') and ac.acompanhar
            then pe.entrega_prazo - current_date end as entrega_dias,
       (select et.ordem from public.etapa et where et.modulo = 'empenho' and et.codigo = e.etapa) as etapa_ordem,
       case when e.siafi_saldos_em is not null
            then coalesce(e.siafi_a_liquidar, 0) + coalesce(e.siafi_em_liquidacao, 0) end as saldo_a_liquidar,
       greatest(coalesce(e.siafi_liquidado, 0) - coalesce(e.siafi_pago, 0), 0) as liquidado_a_pagar,
       ac.acompanhar
  from public.empenho e
  left join public.fornecedor f on f.id = e.fornecedor_id
  left join public.secao s on s.id = e.secao_id
  left join lateral (select sum(valor) total, count(*) qtd from public.entrega
                      where empenho_id = e.id and not cancelado) nf on true
  left join lateral (select coalesce(e.prazo_entrega,
                       e.enviado_em + coalesce((select valor::int from public.config where chave = 'prazo_entrega_dias'), 30))
                       as entrega_prazo) pe on true
  left join lateral (select (not e.cancelado and e.etapa <> 'anulada' and
                       case when e.siafi_saldos_em is not null
                            then coalesce(e.siafi_a_liquidar, 0) + coalesce(e.siafi_em_liquidacao, 0) > 0
                            else e.etapa <> 'paga' end) as acompanhar) ac on true;

create view public.v_empenho_fora_siafi with (security_invoker = true) as
select id, codigo, ug, fornecedor, valor, etapa_nome
  from public.v_empenho
 where siafi_em is null and controle_almox and etapa <> 'anulada';

-- painel: só os empenhos do almox em acompanhamento
create view public.v_hoje with (security_invoker = true) as
select modulo,
       count(*) filter (where situacao not in ('concluido', 'cancelado')) as abertos,
       count(*) filter (where situacao = 'atrasado') as atrasados,
       count(*) filter (where situacao = 'atencao') as atencao
  from (
    select 'requisicao' modulo, situacao from public.v_requisicao
    union all select 'empenho', situacao from public.v_empenho where controle_almox and acompanhar
    union all select 'epc_destino', situacao from public.v_epc
    union all select 'entrega', situacao from public.v_entrega
    union all select 'trem', situacao from public.v_trem
    union all select 'bem', situacao from public.v_bem
    union all select 'pedido', situacao from public.v_pedido
    union all select 'guia_fornecimento', situacao from public.v_guia
    union all select 'liquidacao', situacao from public.v_liquidacao
    union all select 'fatura', situacao from public.v_fatura
  ) x
 group by modulo;

revoke all on public.v_empenho, public.v_empenho_fora_siafi, public.v_hoje from anon;
grant select on public.v_empenho, public.v_empenho_fora_siafi, public.v_hoje to authenticated;
