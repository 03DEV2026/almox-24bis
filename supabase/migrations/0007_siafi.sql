-- ALMOX 24 BIS – 0007: empenhos identificados por UG + número e importação do relatório do SIAFI
-- O mesmo número de NE existe em UGs diferentes (167105 e 160105), então a chave passa a ser (ug, codigo).

alter table public.empenho drop constraint empenho_codigo_key;
alter table public.empenho add constraint empenho_ug_codigo_key unique nulls not distinct (ug, codigo);

alter table public.empenho
  add column tipo_ne text,                 -- ORDINARIO, ESTIMATIVO, GLOBAL
  add column enquadramento text,           -- SAÚDE, DISCRICIONÁRIA, ALIMENTAÇÃO…
  add column nc text,                      -- nota de crédito citada no SIAFI
  add column siafi_situacao text,          -- ATIVA ou CANCELADA
  add column siafi_descricao text,         -- campo OBS do SIAFI
  add column controle_almox boolean not null default true; -- false = empenho de outra seção, só registrado

-- Nome comparável: maiúsculas, sem acento, só letras e números
-- (sem o CNPJ que o SIAFI põe na frente do nome de MEI)
create or replace function app.chave_nome(t text) returns text
language sql immutable set search_path = public, app as $$
  select regexp_replace(regexp_replace(translate(upper(coalesce(t, '')), 'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ', 'AAAAAEEEEIIIIOOOOOUUUUC'),
                                       '[^A-Z0-9]', '', 'g'), '^[0-9]+', '')
$$;

-- Dois nomes "batem" se um começa como o outro (até 5 letras): V ALE × VALE COMERCIO, LICITAX × LICITAX COMERCIO
create or replace function app.nomes_batem(a text, b text) returns boolean
language sql immutable set search_path = public, app as $$
  select case when app.chave_nome(a) = '' or app.chave_nome(b) = '' then false
              else left(app.chave_nome(a), least(5, length(app.chave_nome(a)), length(app.chave_nome(b))))
                 = left(app.chave_nome(b), least(5, length(app.chave_nome(a)), length(app.chave_nome(b)))) end
$$;

create or replace function app.reais(v numeric) returns text
language sql immutable set search_path = public, app as $$
  select 'R$ ' || translate(to_char(coalesce(v, 0), 'FM999,999,990.00'), ',.', '.,')
$$;

-- As visões que usam e.* precisam ser recriadas para enxergar as colunas novas
drop view public.v_hoje;
drop view public.v_empenho;

create view public.v_empenho with (security_invoker = true) as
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

-- Painel: empenhos só os que o almox acompanha
create view public.v_hoje with (security_invoker = true) as
select modulo,
       count(*) filter (where situacao not in ('concluido', 'cancelado')) as abertos,
       count(*) filter (where situacao = 'atrasado') as atrasados,
       count(*) filter (where situacao = 'atencao') as atencao
  from (
    select 'requisicao' modulo, situacao from public.v_requisicao
    union all select 'empenho', situacao from public.v_empenho where controle_almox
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

-- ---------------------------------------------------------------------------
-- Importação do relatório "Nota de Empenho" do SIAFI
-- Recebe as linhas já lidas da planilha (o site lê o .xlsx e manda em lotes, agrupados por número de NE).
-- Cada linha: {ug, codigo, tipo, emissao, valor, cnpj, favorecido, obs, enquadramento, nd, situacao}
--   1. cadastra fornecedores novos pelo CNPJ (com a razão social do SIAFI)
--   2. empenhos que vieram das planilhas sem UG: descobre a UG (CNPJ/nome/valor); se o fornecedor diverge, deixa pendência
--   3. atualiza os empenhos que já existem (o SIAFI manda: valor, emissão, favorecido, ND, situação)
--   4. inclui os que faltam como "fora do controle do almox" e sem prazo (não viram alerta)
-- ---------------------------------------------------------------------------
create or replace function public.importar_siafi_ne(p_linhas jsonb)
returns jsonb language plpgsql security definer set search_path = public, app as $$
declare
  v_linhas int; v_forn int; v_ug int; v_pend int; v_atual int; v_novos int; v_anuladas int;
begin
  -- quem chama pelo site entra com SET ROLE authenticated; no SQL Editor (dono do banco) não há SET ROLE
  if not (app.pode_escrever() or current_setting('role') in ('none', 'service_role')) then
    raise exception 'Sem permissão';
  end if;
  perform set_config('app.observacao', 'Importação do relatório Nota de Empenho (SIAFI)', true);

  drop table if exists _ne;
  create temp table _ne on commit drop as
  select distinct on (ug, codigo) *
    from (select nullif(trim(x ->> 'ug'), '') as ug,
                 upper(trim(x ->> 'codigo')) as codigo,
                 nullif(trim(x ->> 'tipo'), '') as tipo_ne,
                 nullif(x ->> 'emissao', '')::date as emissao,
                 coalesce(nullif(x ->> 'valor', '')::numeric, 0) as valor,
                 regexp_replace(coalesce(x ->> 'cnpj', ''), '\D', '', 'g') as cnpj,
                 nullif(trim(x ->> 'favorecido'), '') as favorecido,
                 nullif(trim(x ->> 'obs'), '') as obs,
                 nullif(trim(x ->> 'enquadramento'), '') as enquadramento,
                 nullif(trim(x ->> 'nd'), '') as nd,
                 upper(coalesce(trim(x ->> 'situacao'), '')) as situacao
            from jsonb_array_elements(p_linhas) x) y
   where codigo ~ '^\d{4}NE\d{6}$' and ug is not null
   order by ug, codigo, emissao desc nulls last;
  get diagnostics v_linhas = row_count;

  -- 1. fornecedores
  insert into fornecedor (cnpj, nome)
  select distinct on (cnpj) cnpj, favorecido from _ne n
   where cnpj <> '' and favorecido is not null and not exists (select 1 from fornecedor f where f.cnpj = n.cnpj)
   order by cnpj, emissao desc nulls last;
  get diagnostics v_forn = row_count;

  -- 2. UG dos empenhos vindos das planilhas
  drop table if exists _cand;
  create temp table _cand on commit drop as
  select e.id, n.ug, n.favorecido, n.valor, fs.nome as nome_atual,
         count(*) over (partition by e.id) as qtd,
         (fs.cnpj = n.cnpj or app.nomes_batem(fs.nome, n.favorecido)) is true as bate_nome,
         abs(e.valor - n.valor) < 0.01 as bate_valor
    from empenho e
    join _ne n on n.codigo = e.codigo
    left join fornecedor fs on fs.id = e.fornecedor_id
   where e.ug is null
     and not exists (select 1 from empenho x where x.ug = n.ug and x.codigo = n.codigo);

  insert into comentario (tabela, registro_id, tipo, texto)
  select 'empenho', id, 'pendencia',
         format('No SIAFI (UG %s) esta NE é de %s, %s; aqui constava %s, %s. Conferir se o número está certo.',
                ug, favorecido, app.reais(valor), coalesce(nome_atual, '(sem fornecedor)'),
                app.reais((select valor from empenho where id = c.id)))
    from _cand c where qtd = 1 and not bate_nome and not bate_valor;
  get diagnostics v_pend = row_count;

  update empenho e set ug = s.ug
    from (select distinct on (id) id, ug from _cand
           where bate_nome or bate_valor or qtd = 1
           order by id, bate_nome desc, bate_valor desc) s
   where e.id = s.id;
  get diagnostics v_ug = row_count;

  -- 3. atualiza os que já existem
  select count(*) into v_anuladas
    from empenho e join _ne n on n.ug = e.ug and n.codigo = e.codigo
   where n.situacao = 'CANCELADA' and e.etapa <> 'anulada';

  update empenho e set
    valor           = case when n.situacao = 'CANCELADA' and n.valor = 0 then e.valor else n.valor end,
    emitido_em      = coalesce(n.emissao, e.emitido_em),
    fornecedor_id   = coalesce((select f.id from fornecedor f where f.cnpj = n.cnpj and n.cnpj <> ''), e.fornecedor_id),
    nd              = coalesce(n.nd, e.nd),
    tipo_ne         = n.tipo_ne,
    enquadramento   = n.enquadramento,
    siafi_situacao  = n.situacao,
    siafi_descricao = n.obs,
    nc              = coalesce(substring(n.obs from '\d{4}NC\d{6}'), e.nc),
    nup             = coalesce(e.nup, substring(n.obs from 'NUP:?\s*([0-9][0-9./-]{14,})')),
    descricao       = coalesce(e.descricao, left(n.obs, 150)),
    siafi_em        = current_date,
    etapa           = case when n.situacao = 'CANCELADA' then 'anulada'
                           when e.etapa = 'anulada' then case when e.enviado_em is not null then 'enviada' else 'emitida' end
                           else e.etapa end
    from _ne n
   where e.ug = n.ug and e.codigo = n.codigo;
  get diagnostics v_atual = row_count;

  -- 4. inclui os que faltam
  drop table if exists _novos;
  create temp table _novos (id bigint) on commit drop;
  with ins as (
    insert into empenho (codigo, ug, valor, emitido_em, fornecedor_id, nd, tipo_ne, enquadramento, siafi_situacao,
                         siafi_descricao, nc, nup, descricao, siafi_em, etapa, etapa_desde, controle_almox)
    select n.codigo, n.ug, n.valor, n.emissao,
           (select f.id from fornecedor f where f.cnpj = n.cnpj and n.cnpj <> ''),
           n.nd, n.tipo_ne, n.enquadramento, n.situacao, n.obs,
           substring(n.obs from '\d{4}NC\d{6}'), substring(n.obs from 'NUP:?\s*([0-9][0-9./-]{14,})'),
           left(n.obs, 150), current_date,
           case when n.situacao = 'CANCELADA' then 'anulada' else 'emitida' end,
           coalesce(n.emissao::timestamptz, now()), false
      from _ne n
     where not exists (select 1 from empenho e where e.ug = n.ug and e.codigo = n.codigo)
    returning id)
  insert into _novos select id from ins;
  get diagnostics v_novos = row_count;
  update empenho set prazo = null where id in (select id from _novos);

  return jsonb_build_object(
    'linhas', v_linhas, 'fornecedores_novos', v_forn, 'ug_definida', v_ug, 'pendencias', v_pend,
    'atualizados', v_atual, 'anuladas_agora', v_anuladas, 'novos', v_novos);
end $$;

revoke execute on function public.importar_siafi_ne(jsonb) from public, anon;
grant execute on function public.importar_siafi_ne(jsonb) to authenticated;

-- Empenhos do almox que não apareceram em nenhuma importação do SIAFI
create view public.v_empenho_fora_siafi with (security_invoker = true) as
select id, codigo, ug, fornecedor, valor, etapa_nome
  from public.v_empenho
 where siafi_em is null and controle_almox and etapa <> 'anulada';
