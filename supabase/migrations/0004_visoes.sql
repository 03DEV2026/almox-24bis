-- ALMOX 24 BIS – 0004: visões usadas pelas telas
-- Todas com security_invoker: respeitam as regras de acesso de quem consulta.

-- Situação pelo prazo: cancelado | concluido | atrasado | atencao | no_prazo | sem_prazo
create or replace function app.situacao(p_cancelado boolean, p_modulo text, p_etapa text, p_prazo date)
returns text language sql stable as $$
  select case
    when p_cancelado then 'cancelado'
    when coalesce((select final from public.etapa where modulo = p_modulo and codigo = p_etapa), false) then 'concluido'
    when p_prazo is null then 'sem_prazo'
    when p_prazo < current_date then 'atrasado'
    when p_prazo <= current_date + coalesce((select valor::int from public.config where chave = 'alerta_dias'), 3) then 'atencao'
    else 'no_prazo'
  end
$$;

create or replace function app.etapa_nome(p_modulo text, p_etapa text)
returns text language sql stable as $$
  select coalesce((select nome from public.etapa where modulo = p_modulo and codigo = p_etapa), p_etapa)
$$;

create or replace view public.v_credito with (security_invoker = true) as
select c.*,
       app.etapa_nome('credito', c.etapa) as etapa_nome,
       app.situacao(c.cancelado, 'credito', c.etapa, c.prazo) as situacao,
       (current_date - c.etapa_desde::date) as dias_na_etapa,
       coalesce((select sum(ec.valor) from public.empenho_credito ec
                  join public.empenho e on e.id = ec.empenho_id and e.etapa <> 'anulada'
                 where ec.credito_id = c.id), 0) as empenhado,
       c.valor_recebido - c.valor_anulado
         - coalesce((select sum(ec.valor) from public.empenho_credito ec
                      join public.empenho e on e.id = ec.empenho_id and e.etapa <> 'anulada'
                     where ec.credito_id = c.id), 0) as saldo
  from public.credito c;

create or replace view public.v_requisicao with (security_invoker = true) as
select r.*,
       app.etapa_nome('requisicao', r.etapa) as etapa_nome,
       app.situacao(r.cancelado, 'requisicao', r.etapa, r.prazo) as situacao,
       (current_date - r.etapa_desde::date) as dias_na_etapa,
       s.sigla as secao, f.nome as fornecedor
  from public.requisicao r
  left join public.secao s on s.id = r.secao_id
  left join public.fornecedor f on f.id = r.fornecedor_id;

create or replace view public.v_empenho with (security_invoker = true) as
select e.*,
       app.etapa_nome('empenho', e.etapa) as etapa_nome,
       app.situacao(e.cancelado, 'empenho', e.etapa, e.prazo) as situacao,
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
           and c.tipo = 'cobranca') as ultima_cobranca
  from public.empenho e
  left join public.fornecedor f on f.id = e.fornecedor_id
  left join public.secao s on s.id = e.secao_id
  left join lateral (select sum(valor) total, count(*) qtd from public.entrega
                      where empenho_id = e.id and not cancelado) nf on true;

create or replace view public.v_epc with (security_invoker = true) as
select d.*,
       app.etapa_nome('epc_destino', d.etapa) as etapa_nome,
       app.situacao(d.cancelado, 'epc_destino', d.etapa, d.prazo) as situacao,
       (current_date - d.etapa_desde::date) as dias_na_etapa,
       d.quantidade * d.valor_unitario as valor_total,
       o.codigo as ne_origem, o.valor as ne_origem_valor, fo.nome as ne_origem_fornecedor,
       n.codigo as ne_nova
  from public.epc_destino d
  left join public.empenho o on o.id = d.empenho_origem_id
  left join public.fornecedor fo on fo.id = o.fornecedor_id
  left join public.empenho n on n.id = d.empenho_novo_id;

-- Saldo do plano EPC por NE de origem
create or replace view public.v_epc_saldo with (security_invoker = true) as
select o.id as empenho_id, o.codigo as ne_origem, f.nome as fornecedor, o.valor,
       coalesce(sum(d.quantidade * d.valor_unitario) filter (where not d.cancelado), 0) as destinado,
       o.valor - coalesce(sum(d.quantidade * d.valor_unitario) filter (where not d.cancelado), 0) as saldo
  from public.empenho o
  left join public.fornecedor f on f.id = o.fornecedor_id
  left join public.epc_destino d on d.empenho_origem_id = o.id
 where o.epc
 group by o.id, o.codigo, f.nome, o.valor;

create or replace view public.v_entrega with (security_invoker = true) as
select en.*,
       app.etapa_nome('entrega', en.etapa) as etapa_nome,
       app.situacao(en.cancelado, 'entrega', en.etapa, en.prazo) as situacao,
       (current_date - en.etapa_desde::date) as dias_na_etapa,
       e.codigo as ne, f.nome as fornecedor, s.sigla as secao,
       (select t.codigo from public.trem t where t.entrega_id = en.id and not t.cancelado order by t.id desc limit 1) as trem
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
       en.codigo as entrega, e.codigo as ne
  from public.trem t
  left join public.entrega en on en.id = t.entrega_id
  left join public.empenho e on e.id = en.empenho_id;

create or replace view public.v_rodizio_trem with (security_invoker = true) as
select m.id, m.categoria, m.posto_grad,
       coalesce(m.posto_grad || ' ', '') || m.nome_guerra as nome,
       m.disponivel, m.motivo_indisponivel,
       count(t.id) filter (where not t.cancelado) as trens,
       count(t.id) filter (where not t.cancelado and t.etapa <> 'concluido') as trens_abertos,
       max(t.nomeado_em) as ultimo_trem
  from public.militar m
  left join public.trem_membro tm on tm.militar_id = m.id
  left join public.trem t on t.id = tm.trem_id
 where m.ativo
 group by m.id;

create or replace view public.v_guia with (security_invoker = true) as
select g.*,
       app.etapa_nome('guia_fornecimento', g.etapa) as etapa_nome,
       app.situacao(g.cancelado, 'guia_fornecimento', g.etapa, g.prazo) as situacao,
       (current_date - g.etapa_desde::date) as dias_na_etapa
  from public.guia_fornecimento g;

create or replace view public.v_bem with (security_invoker = true) as
select b.*,
       app.etapa_nome('bem', b.etapa) as etapa_nome,
       app.situacao(b.cancelado, 'bem', b.etapa, b.prazo) as situacao,
       (current_date - b.etapa_desde::date) as dias_na_etapa,
       sd.sigla as destino, sh.sigla as detentor
  from public.bem b
  left join public.secao sd on sd.id = b.secao_destino_id
  left join public.secao sh on sh.id = b.secao_detentora_id;

create or replace view public.v_movimentacao with (security_invoker = true) as
select m.*,
       app.etapa_nome('movimentacao', m.etapa) as etapa_nome,
       app.situacao(m.cancelado, 'movimentacao', m.etapa, m.prazo) as situacao,
       (current_date - m.etapa_desde::date) as dias_na_etapa,
       b.codigo as bem, b.descricao as bem_descricao, so.sigla as origem, sd.sigla as destino
  from public.movimentacao m
  join public.bem b on b.id = m.bem_id
  left join public.secao so on so.id = m.secao_origem_id
  left join public.secao sd on sd.id = m.secao_destino_id;

create or replace view public.v_pedido with (security_invoker = true) as
select p.*,
       app.etapa_nome('pedido', p.etapa) as etapa_nome,
       app.situacao(p.cancelado, 'pedido', p.etapa, p.prazo) as situacao,
       (current_date - p.etapa_desde::date) as dias_na_etapa,
       s.sigla as secao,
       (select count(*) from public.pedido_item i where i.pedido_id = p.id) as itens
  from public.pedido p
  join public.secao s on s.id = p.secao_id;

create or replace view public.v_estoque with (security_invoker = true) as
select i.id, i.nome, i.unidade, i.codigo_siscofis,
       coalesce(sum(case m.tipo when 'entrada' then m.quantidade when 'saida' then -m.quantidade
                                else m.quantidade end), 0) as saldo,
       max(m.em) as ultimo_movimento
  from public.item_material i
  left join public.estoque_movimento m on m.item_material_id = i.id
 where i.tipo = 'consumo' and i.ativo
 group by i.id;

create or replace view public.v_liquidacao with (security_invoker = true) as
select l.*,
       app.etapa_nome('liquidacao', l.etapa) as etapa_nome,
       app.situacao(l.cancelado, 'liquidacao', l.etapa, l.prazo) as situacao,
       (current_date - l.etapa_desde::date) as dias_na_etapa,
       coalesce(en.nf, fa.numero) as documento,
       e.codigo as ne,
       coalesce(f.nome, fc.nome) as fornecedor,
       case when l.entrega_id is not null then 'NF de empenho' else 'Fatura' end as origem
  from public.liquidacao l
  left join public.entrega en on en.id = l.entrega_id
  left join public.empenho e on e.id = en.empenho_id
  left join public.fornecedor f on f.id = e.fornecedor_id
  left join public.fatura fa on fa.id = l.fatura_id
  left join public.contrato ct on ct.id = fa.contrato_id
  left join public.fornecedor fc on fc.id = ct.fornecedor_id;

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
       coalesce((select sum(valor) from public.empenho e where e.contrato_id = c.id and e.etapa <> 'anulada'), 0) as empenhado,
       coalesce((select sum(valor) from public.fatura fa where fa.contrato_id = c.id and not fa.cancelado), 0) as faturado
  from public.contrato c
  left join public.fornecedor f on f.id = c.fornecedor_id;

create or replace view public.v_fatura with (security_invoker = true) as
select fa.*,
       app.etapa_nome('fatura', fa.etapa) as etapa_nome,
       app.situacao(fa.cancelado, 'fatura', fa.etapa, coalesce(fa.prazo, fa.vencimento)) as situacao,
       (current_date - fa.etapa_desde::date) as dias_na_etapa,
       c.codigo as contrato, u.descricao as unidade_consumidora, e.codigo as ne
  from public.fatura fa
  left join public.contrato c on c.id = fa.contrato_id
  left join public.unidade_consumidora u on u.id = fa.unidade_consumidora_id
  left join public.empenho e on e.id = fa.empenho_id;

-- Painel "Hoje": contagem por módulo
create or replace view public.v_hoje with (security_invoker = true) as
select modulo,
       count(*) filter (where situacao not in ('concluido', 'cancelado')) as abertos,
       count(*) filter (where situacao = 'atrasado') as atrasados,
       count(*) filter (where situacao = 'atencao') as atencao
  from (
    select 'requisicao' modulo, situacao from public.v_requisicao
    union all select 'empenho', situacao from public.v_empenho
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
-- Rodízio do TREM: sugere presidente (oficial) e dois membros (sargentos)
-- disponíveis com menos TREMs; em empate, quem está há mais tempo sem TREM.
create or replace function public.sugerir_comissao()
returns table (militar_id bigint, categoria text, nome text, trens bigint)
language sql stable security invoker set search_path = public as $$
  (select id, categoria, nome, trens from v_rodizio_trem
    where categoria = 'oficial' and disponivel order by trens, ultimo_trem nulls first, nome limit 1)
  union all
  (select id, categoria, nome, trens from v_rodizio_trem
    where categoria = 'sargento' and disponivel order by trens, ultimo_trem nulls first, nome limit 2)
$$;

