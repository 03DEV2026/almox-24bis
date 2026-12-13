-- 0012 – Empenho: prazo do passo pendente (com o TREM no material permanente)
--
-- 1. Entrega ainda "aguardando entrega" (NF registrada, material não recebido) não conta
--    como recebida: o empenho só passa a Entregue com material de fato recebido.
-- 2. Material permanente recebido exige TREM. Para cada empenho a visão mostra o passo
--    pendente (aguardando) e o prazo dele (prazo_atual); "dias" = prazo_atual − hoje:
--      emitida                 → envio da NE ao fornecedor (emissão + prazo da etapa)
--      enviada / entrega parcial → entrega do fornecedor (prazo de entrega)
--      permanente recebido sem TREM → nomear TREM (prazo da entrega)
--      TREM nomeado / em exame → conclusão do TREM (prazo do TREM)
--      TREM concluído / consumo recebido → enviar à Tesouraria (prazo da entrega)
--      em liquidação / liquidada → liquidação / pagamento (prazo da etapa)
--    Empenho já liquidado no SIAFI com TREM ainda aberto é sinalizado.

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
  select coalesce(sum(valor), 0) into v_nf from entrega
   where empenho_id = p_id and not cancelado and etapa <> 'aguardando_entrega';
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

-- recalcula os empenhos que tinham entrega "aguardando entrega" contada como recebida
select set_config('app.observacao', 'Recalculo: entrega aguardando não conta como recebida', true);
update public.empenho e set atualizado_em = now()
 where not e.cancelado and e.etapa <> 'anulada'
   and exists (select 1 from public.entrega en where en.empenho_id = e.id and not en.cancelado and en.etapa = 'aguardando_entrega');

-- um TREM aberto também faz o empenho ser recalculado quando muda (visão já lê ao vivo; isto é só para o histórico)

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
       (tr.trens_abertos is not null and coalesce(e.siafi_liquidado, 0) > 0) as liquidado_com_trem_aberto
  from public.empenho e
  left join public.fornecedor f on f.id = e.fornecedor_id
  left join public.secao s on s.id = e.secao_id
  left join lateral (select sum(valor) total, count(*) qtd from public.entrega
                      where empenho_id = e.id and not cancelado and etapa <> 'aguardando_entrega') nf on true
  left join lateral (select coalesce(e.prazo_entrega,
                       e.enviado_em + coalesce((select valor::int from public.config where chave = 'prazo_entrega_dias'), 30))
                       as entrega_prazo) pe on true
  left join lateral (select (not e.cancelado and e.etapa <> 'anulada' and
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
           min(coalesce(x.prazo, x.etapa_desde::date + 2)) filter (where x.etapa in ('trem_concluido', 'nf_assinada_od')
                              or (not perm.permanente and x.etapa in ('entregue', 'conferida', 'siscofis', 'espelho_fisc_adm', 'com_pendencia'))) as prazo_tesouraria
      from (select en.etapa, en.prazo, en.etapa_desde,
                   count(t.id) as trem_qtd,
                   string_agg(t.codigo, ', ') filter (where t.etapa <> 'concluido') as trem_aberto,
                   min(t.prazo) filter (where t.etapa <> 'concluido') as trem_prazo,
                   bool_or(t.etapa = 'concluido') as trem_fechado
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
  ) pa on true;

-- entregas: TREM pendente aparece também na lista de entregas
comment on column public.empenho.prazo is 'Prazo da etapa atual (catálogo de etapas). O prazo do passo pendente, com TREM, está em v_empenho.prazo_atual';
