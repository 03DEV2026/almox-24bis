-- 0024 – Contratos, empenhos e faturas ligados
--
-- • fatura "A cargo do HT": paga pelo HT, não pelo almox (legenda laranja da planilha do fiscal);
-- • fatura nova sem NE: o sistema liga à NE do contrato que ainda tem saldo para ela
--   (mais antiga primeiro; saldo = a liquidar no SIAFI − faturas já ligadas e não pagas);
-- • v_empenho ganha o código do contrato (ficha do empenho mostra o contrato e as faturas).

insert into public.etapa (modulo, codigo, nome, ordem, final, desvio, prazo_dias) values
  ('fatura', 'a_cargo_ht', 'A cargo do HT', 85, true, true, null)
on conflict do nothing;

create or replace function app.fatura_sugere_ne()
returns trigger language plpgsql security definer set search_path = public, app as $$
begin
  if new.empenho_id is null and new.contrato_id is not null and coalesce(new.etapa, 'recebida') <> 'a_cargo_ht' then
    select e.id into new.empenho_id
      from empenho e
     where e.contrato_id = new.contrato_id and not e.cancelado and e.etapa <> 'anulada'
       and e.nd = '339039'
       and coalesce(e.siafi_descricao, e.descricao, '') not ilike '%ILUMINACAO PUBLICA%'   -- taxa de iluminação não paga fatura de UC
       and coalesce(e.siafi_a_liquidar, e.valor, 0)
           - coalesce((select sum(f.valor) from fatura f where f.empenho_id = e.id and not f.cancelado
                        and f.etapa not in ('paga', 'a_cargo_ht')), 0) >= new.valor
     order by e.emitido_em, e.codigo
     limit 1;
  end if;
  return new;
end $$;
drop trigger if exists fatura_sugere_ne on public.fatura;
create trigger fatura_sugere_ne before insert on public.fatura
  for each row execute function app.fatura_sugere_ne();

create or replace view public.v_empenho with (security_invoker = true) as
select e.*,
       app.etapa_nome('empenho', e.etapa) as etapa_nome,
       app.situacao(e.cancelado, 'empenho', e.etapa, case when ac.acompanhar then pa.prazo_atual end) as situacao,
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
       ac.acompanhar,
       -- novos (0012)
       perm.permanente,
       tr.sem_trem as entregas_sem_trem,
       tr.trens_abertos,
       pa.prazo_atual,
       case when ac.acompanhar then pa.prazo_atual - current_date end as dias,
       pa.aguardando,
       case when perm.permanente and e.etapa in ('entrega_parcial', 'entregue', 'em_liquidacao', 'liquidada')
                 and (tr.sem_trem > 0 or tr.trens_abertos is not null or tr.trem_concluido)
            then app.etapa_nome('empenho', e.etapa) || ' · ' ||
                 case when tr.sem_trem > 0 then 'sem TREM'
                      when tr.trens_abertos is not null then 'TREM em exame'
                      else 'TREM concluído' end
            else app.etapa_nome('empenho', e.etapa) end as etapa_detalhe,
       (tr.trens_abertos is not null and coalesce(e.siafi_liquidado, 0) > 0) as liquidado_com_trem_aberto,
       -- 0021: três colunas no lugar da etapa
       st.entrega_status,
       st.recebimento,
       case when st.financeiro in ('Em liquidação', 'Liquidada', 'Paga') and st.recebimento_cor in ('falta', 'exame')
            then st.financeiro || ' ⚠' else st.financeiro end as financeiro,
       st.recebimento_cor,
       ct.codigo as contrato
  from public.empenho e
  left join public.contrato ct on ct.id = e.contrato_id
  left join public.fornecedor f on f.id = e.fornecedor_id
  left join public.secao s on s.id = e.secao_id
  left join lateral (select sum(valor) total, count(*) qtd from public.entrega
                      where empenho_id = e.id and not cancelado and etapa <> 'aguardando_entrega') nf on true
  left join lateral (select coalesce(e.prazo_entrega,
                       e.enviado_em + coalesce((select valor::int from public.config where chave = 'prazo_entrega_dias'), 30))
                       as entrega_prazo) pe on true
  left join lateral (select (not e.cancelado and e.etapa <> 'anulada' and e.contrato_id is null and
                       case when e.siafi_saldos_em is not null
                            then coalesce(e.siafi_a_liquidar, 0) + coalesce(e.siafi_em_liquidacao, 0) > 0
                            else e.etapa <> 'paga' end) as acompanhar) ac on true
  left join lateral (select (e.nd like '4490%' or e.nd = '52'
                             or exists (select 1 from public.empenho_item i where i.empenho_id = e.id and i.tipo = 'permanente'))
                            as permanente) perm on true
  -- entregas recebidas e seus TREMs
  left join lateral (
    select count(*) filter (where perm.permanente and x.trem_qtd = 0
                              and x.etapa in ('entregue', 'conferida', 'siscofis', 'espelho_fisc_adm', 'aguardando_trem', 'com_pendencia')) as sem_trem,
           min(coalesce(x.prazo, x.etapa_desde::date + 12)) filter (where perm.permanente and x.trem_qtd = 0
                              and x.etapa in ('entregue', 'conferida', 'siscofis', 'espelho_fisc_adm', 'aguardando_trem', 'com_pendencia')) as prazo_sem_trem,
           string_agg(x.trem_aberto, ', ') as trens_abertos,
           min(x.trem_prazo) as prazo_trem,
           bool_or(x.trem_fechado) as trem_concluido,
           string_agg(x.trem_fechado_cod, ', ') as trens_concluidos,
           min(coalesce(x.prazo, x.etapa_desde::date + 2)) filter (where x.etapa in ('trem_concluido', 'nf_assinada_od')
                              or (not perm.permanente and x.etapa in ('entregue', 'conferida', 'siscofis', 'espelho_fisc_adm', 'com_pendencia'))) as prazo_tesouraria
      from (select en.etapa, en.prazo, en.etapa_desde,
                   count(t.id) as trem_qtd,
                   string_agg(t.codigo, ', ') filter (where t.etapa <> 'concluido') as trem_aberto,
                   min(t.prazo) filter (where t.etapa <> 'concluido') as trem_prazo,
                   bool_or(t.etapa = 'concluido') as trem_fechado,
                   string_agg(t.codigo, ', ') filter (where t.etapa = 'concluido') as trem_fechado_cod
              from public.entrega en
              left join public.trem t on t.entrega_id = en.id and not t.cancelado
             where en.empenho_id = e.id and not en.cancelado and en.etapa <> 'aguardando_entrega'
             group by en.id) x
  ) tr on true
  -- passo pendente e prazo dele
  left join lateral (
    select case
             when e.etapa = 'emitida' then
               coalesce(e.emitido_em, e.etapa_desde::date)
               + coalesce((select prazo_dias from public.etapa where modulo = 'empenho' and codigo = 'emitida'), 3)
             when e.etapa in ('enviada', 'entrega_parcial') then
               least(pe.entrega_prazo, tr.prazo_sem_trem, tr.prazo_trem)
             when tr.sem_trem > 0 then tr.prazo_sem_trem
             when tr.prazo_trem is not null then tr.prazo_trem
             when e.etapa = 'entregue' then coalesce(tr.prazo_tesouraria, e.prazo)
             else e.prazo
           end as prazo_atual,
           case
             when e.etapa = 'emitida' then 'Enviar a NE ao fornecedor'
             when tr.sem_trem > 0 then 'Nomear TREM (' || tr.sem_trem || ' entrega(s) de permanente sem TREM)'
             when tr.trens_abertos is not null then 'Concluir ' || tr.trens_abertos
                  || case when coalesce(e.siafi_liquidado, 0) > 0 then ' — já liquidado no SIAFI' else '' end
             when e.etapa in ('enviada', 'entrega_parcial') then 'Entrega do fornecedor'
             when e.etapa = 'entregue' then 'Enviar à Tesouraria'
             when e.etapa = 'em_liquidacao' then 'Liquidação'
             when e.etapa = 'liquidada' then 'Pagamento'
           end as aguardando
  ) pa on true
  -- consumo: entregas recebidas ainda sem cadastro no Siscofis
  left join lateral (
    select count(*) filter (where en.siscofis_em is null and en.etapa not in
                              ('siscofis', 'espelho_fisc_adm', 'aguardando_trem', 'trem_concluido', 'nf_assinada_od', 'enviada_tesouraria')) as sem_siscofis,
           count(*) as recebidas
      from public.entrega en
     where en.empenho_id = e.id and not en.cancelado and en.etapa <> 'aguardando_entrega'
  ) cs on true
  left join lateral (
    select case e.etapa when 'emitida' then 'Não enviada' when 'enviada' then 'Aguardando'
                        when 'entrega_parcial' then 'Parcial' when 'anulada' then null else 'Entregue' end as entrega_status,
           case when e.etapa in ('emitida', 'enviada', 'anulada') then null
                when perm.permanente then
                  case when tr.sem_trem > 0 then 'Falta TREM'
                       when tr.trens_abertos is not null then tr.trens_abertos
                       when tr.trem_concluido then tr.trens_concluidos end
                when cs.recebidas > 0 then
                  case when cs.sem_siscofis > 0 then 'Falta Siscofis' else 'No Siscofis' end
           end as recebimento,
           case e.etapa when 'em_liquidacao' then 'Em liquidação' when 'liquidada' then 'Liquidada'
                        when 'paga' then 'Paga' when 'anulada' then null else 'A liquidar' end as financeiro,
           -- cor do recebimento: falta (vermelho) · exame (amarelo) · ok (verde)
           case when e.etapa in ('emitida', 'enviada', 'anulada') then null
                when perm.permanente then
                  case when tr.sem_trem > 0 then 'falta' when tr.trens_abertos is not null then 'exame'
                       when tr.trem_concluido then 'ok' end
                when cs.recebidas > 0 then case when cs.sem_siscofis > 0 then 'falta' else 'ok' end
           end as recebimento_cor
  ) st on true;


create or replace view public.v_contrato with (security_invoker = true) as
select c.*,
       app.etapa_nome('contrato', c.etapa) as etapa_nome,
       case when c.cancelado then 'cancelado'
            when c.etapa = 'encerrado' then 'concluido'
            when c.vigencia_fim < current_date then 'atrasado'
            when c.vigencia_fim <= current_date + 60 then 'atencao'
            else 'no_prazo' end as situacao,
       (current_date - c.etapa_desde::date) as dias_na_etapa,
       f.nome as fornecedor,
       (c.vigencia_fim - current_date) as dias_para_vencer,
       coalesce((select sum(valor) from public.empenho e where e.contrato_id = c.id and e.etapa <> 'anulada' and not e.cancelado), 0) as empenhado,
       coalesce((select sum(valor) from public.fatura fa where fa.contrato_id = c.id and not fa.cancelado), 0) as faturado,
       ne.qtd as nes,
       ne.a_liquidar,
       ne.pago,
       (select count(*) from public.fatura fa where fa.contrato_id = c.id and not fa.cancelado and fa.etapa not in ('paga', 'a_cargo_ht')) as faturas_abertas
  from public.contrato c
  left join public.fornecedor f on f.id = c.fornecedor_id
  left join lateral (select count(*) qtd,
                            coalesce(sum(coalesce(e.siafi_a_liquidar, 0) + coalesce(e.siafi_em_liquidacao, 0)), 0) a_liquidar,
                            coalesce(sum(e.siafi_pago), 0) pago
                       from public.empenho e
                      where e.contrato_id = c.id and e.etapa <> 'anulada' and not e.cancelado) ne on true;
