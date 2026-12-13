-- 0008 – Importação SIAFI: a razão social do SIAFI substitui o nome abreviado
-- dos fornecedores que já estavam cadastrados (mesmo CNPJ).

create or replace function public.importar_siafi_ne(p_linhas jsonb)
returns jsonb language plpgsql security definer set search_path = public, app as $$
declare
  v_linhas int; v_forn int; v_forn_nome int; v_ug int; v_pend int; v_atual int; v_novos int; v_anuladas int;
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

  -- 1b. o SIAFI manda na razão social: renomeia os fornecedores que já existiam
  --     (vindos das planilhas com nome abreviado, ex.: "VALE COMERCIO")
  update fornecedor f set nome = s.favorecido
    from (select distinct on (cnpj) cnpj, favorecido from _ne
           where cnpj <> '' and favorecido is not null
           order by cnpj, emissao desc nulls last) s
   where f.cnpj = s.cnpj and f.nome is distinct from s.favorecido;
  get diagnostics v_forn_nome = row_count;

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
    'linhas', v_linhas, 'fornecedores_novos', v_forn, 'fornecedores_renomeados', v_forn_nome, 'ug_definida', v_ug, 'pendencias', v_pend,
    'atualizados', v_atual, 'anuladas_agora', v_anuladas, 'novos', v_novos);
end $$;

revoke execute on function public.importar_siafi_ne(jsonb) from public, anon;
grant execute on function public.importar_siafi_ne(jsonb) to authenticated;
