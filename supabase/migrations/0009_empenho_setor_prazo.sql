-- 0009 – Empenhos: setor responsável lido do texto do SIAFI, prazo de entrega e dias.
--
-- Setor responsável (secao_id): quando está vazio, é deduzido do texto da NE
-- (observação do SIAFI, observação interna e descrição). Primeiro o setor escrito
-- junto da requisição ("REQ Nº 34 - FUSEX/PMGU", "REQ Nº 130 APROV"); se não houver,
-- palavras-chave do texto. Nunca sobrescreve um setor já informado.
--
-- Prazo de entrega: o digitado na NE; sem ele, data de envio ao fornecedor + config
-- prazo_entrega_dias (30). Dias: quantos faltam para a entrega (negativo = atrasada);
-- vazio depois de entregue ou anulada.

insert into public.config (chave, valor, descricao) values
  ('prazo_entrega_dias', '30', 'Dias para entrega contados do envio da NE ao fornecedor, quando a NE não tem prazo próprio')
on conflict (chave) do nothing;

-- texto em maiúsculas e sem acento
create or replace function app.texto_simples(p text)
returns text language sql immutable set search_path = public, app as $$
  select translate(upper(coalesce(p, '')), 'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇªº°', 'AAAAAEEEEIIIIOOOOOUUUUCA')
$$;

-- regras: (padrão, sigla). Na requisição vale o que aparece primeiro; no texto livre, a ordem da lista.
create or replace function app.setor_do_texto(p_texto text, p_enquadramento text default null)
returns text language plpgsql immutable set search_path = public, app as $$
declare
  t   text := app.texto_simples(p_texto);
  seg text;
  r   record;
  pos int;
  melhor int := 1000000;
  achou text;
begin
  -- 1. trecho da requisição: "REQ Nº 302 - ALMX DE…", "REQUISICAO Nº 59/2025 - FISC CONTR", "REQ Nº ALMX - 111"
  seg := substring(t from '\mREQ[A-Z]*\M.{0,70}');
  if seg is not null then
    for r in select * from (values
        ('FUSEX|PMGU|ODONTO', 'PMGU'),
        ('\mALMX\M|\mALMOX', 'ALMOX'),
        ('\mAPROV', 'APROV'),
        ('\mPMT\M', 'PMT'),
        ('\mNPOR\M', 'NPOR'),
        ('SER INFOR|SEC INFO|\mINFORMATICA', 'SEÇ INFO'),
        ('FISC(AL)? (DE )?CONTR', 'FISC CONTR'),
        ('\mHT\M', 'HT'),
        ('\mPRM\M', 'PRM'),
        ('\mSFPC\M', 'SFPC'),
        ('\mPEL ?COM\M', 'PELCOM'),
        ('1 CIA FUZ|1A CIA FUZ', '1ª CIA FUZ SL')) v(padrao, sigla)
    loop
      pos := regexp_instr(seg, r.padrao);
      if pos > 0 and pos < melhor then melhor := pos; achou := r.sigla; end if;
    end loop;
    if achou is not null then return achou; end if;
  end if;

  -- 2. palavras-chave no texto todo (ordem de prioridade)
  for r in select * from (values
      ('PARA O HT|DO HT\M|\mHT PELA', 'HT'),
      ('FUSEX|PMGU|MEDICO-HOSPITALAR|SERVICOS MEDICOS|ODONTOLOG|FARMACOLOGICO', 'PMGU'),
      ('GENEROS ALIMENTICIOS|GAS ENGARRAFADO|APROVISIONAMENTO|\mAPROV\M|COPA E COZINHA|RANCHO', 'APROV'),
      ('\mPRM\M', 'PRM'),
      ('\mNPOR\M', 'NPOR'),
      ('\mSFPC\M|PRODUTOS CONTROLADOS', 'SFPC'),
      ('ENERGIA ELETRICA|AGUA E ESGOTO|\mCAEMA\M|FISC(AL)? (DE )?CONTR', 'FISC CONTR'),
      ('\mPMT\M|MOTOMEC', 'PMT'),
      ('\mALMX\M|\mALMOX', 'ALMOX')) v(padrao, sigla)
  loop
    if t ~ r.padrao then return r.sigla; end if;
  end loop;

  -- 3. enquadramento do SIAFI
  return case app.texto_simples(p_enquadramento)
           when 'SAUDE' then 'PMGU'
           when 'ALIMENTACAO' then 'APROV'
           when 'CONTROLADOS' then 'SFPC'
         end;
end $$;

-- id da seção pela sigla (cadastra se ainda não existir)
create or replace function app.secao_id(p_sigla text)
returns bigint language plpgsql security definer set search_path = public, app as $$
declare v bigint;
begin
  if p_sigla is null then return null; end if;
  select id into v from secao where sigla = p_sigla;
  if v is null then
    insert into secao (sigla) values (p_sigla) on conflict (sigla) do nothing returning id into v;
    if v is null then select id into v from secao where sigla = p_sigla; end if;
  end if;
  return v;
end $$;
revoke execute on function app.secao_id(text) from public, anon;
grant execute on function app.secao_id(text) to authenticated;

create or replace function app.empenho_setor_trg()
returns trigger language plpgsql set search_path = public, app as $$
begin
  if new.secao_id is null then
    new.secao_id := app.secao_id(app.setor_do_texto(
      concat_ws(' ', new.siafi_descricao, new.observacao, new.descricao), new.enquadramento));
  end if;
  return new;
end $$;

drop trigger if exists empenho_setor on public.empenho;
create trigger empenho_setor before insert or update on public.empenho
  for each row execute function app.empenho_setor_trg();

-- preenche os que estão vazios hoje
select set_config('app.observacao', 'Setor responsável lido do texto da NE', true);
update public.empenho set secao_id = app.secao_id(app.setor_do_texto(
         concat_ws(' ', siafi_descricao, observacao, descricao), enquadramento))
 where secao_id is null;

-- visão: acrescenta (no fim) prazo de entrega, dias para a entrega e a ordem da etapa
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
           and c.tipo = 'cobranca') as ultima_cobranca,
       pe.entrega_prazo,
       case when e.etapa in ('emitida', 'enviada', 'entrega_parcial') and not e.cancelado
            then pe.entrega_prazo - current_date end as entrega_dias,
       (select et.ordem from public.etapa et where et.modulo = 'empenho' and et.codigo = e.etapa) as etapa_ordem
  from public.empenho e
  left join public.fornecedor f on f.id = e.fornecedor_id
  left join public.secao s on s.id = e.secao_id
  left join lateral (select sum(valor) total, count(*) qtd from public.entrega
                      where empenho_id = e.id and not cancelado) nf on true
  left join lateral (select coalesce(e.prazo_entrega,
                       e.enviado_em + coalesce((select valor::int from public.config where chave = 'prazo_entrega_dias'), 30))
                       as entrega_prazo) pe on true;
