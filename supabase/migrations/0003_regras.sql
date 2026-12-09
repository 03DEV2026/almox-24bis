-- ALMOX 24 BIS – 0003: etapas, regras automáticas e ações
-- ===========================================================================
-- CATÁLOGO DE ETAPAS (ordem = sequência normal; desvio = fora da sequência)
-- ===========================================================================
insert into public.etapa (modulo, codigo, nome, ordem, final, desvio, prazo_dias) values
  ('credito', 'recebido', 'Recebido', 1, false, false, 30),
  ('credito', 'parcial', 'Parcialmente empenhado', 2, false, false, 30),
  ('credito', 'empenhado', 'Empenhado', 3, true, false, null),
  ('credito', 'anulado', 'Anulado', 90, true, true, null),
  ('credito', 'recolhido', 'Recolhido', 91, true, true, null),

  ('requisicao', 'rascunho', 'Rascunho', 1, false, false, 5),
  ('requisicao', 'ass_fisc_adm', 'Aguardando assinatura do Fisc Adm', 2, false, false, 3),
  ('requisicao', 'ass_od', 'Aguardando assinatura do OD', 3, false, false, 3),
  ('requisicao', 'na_salc', 'Na SALC', 4, false, false, 10),
  ('requisicao', 'empenhada', 'Empenhada', 5, true, false, null),
  ('requisicao', 'em_correcao', 'Em correção', 80, false, true, 5),
  ('requisicao', 'cancelada', 'Cancelada', 90, true, true, null),

  ('empenho', 'emitida', 'Emitida', 1, false, false, 3),
  ('empenho', 'enviada', 'Enviada ao fornecedor', 2, false, false, 30),
  ('empenho', 'entrega_parcial', 'Entrega parcial', 3, false, false, 30),
  ('empenho', 'entregue', 'Entregue', 4, false, false, 15),
  ('empenho', 'em_liquidacao', 'Em liquidação', 5, false, false, 15),
  ('empenho', 'liquidada', 'Liquidada', 6, false, false, 10),
  ('empenho', 'paga', 'Paga', 7, true, false, null),
  ('empenho', 'anulada', 'Anulada', 90, true, true, null),

  ('epc_destino', 'planejado', 'Planejado', 1, false, false, null),
  ('epc_destino', 'anulacao_solicitada', 'Anulação solicitada', 2, false, false, 5),
  ('epc_destino', 'anulado', 'NE de origem anulada', 3, false, false, 10),
  ('epc_destino', 'reempenhado', 'Reempenhado', 4, true, false, null),
  ('epc_destino', 'inscrito_rp', 'Inscrito em restos a pagar', 80, true, true, null),
  ('epc_destino', 'cancelado', 'Cancelado', 90, true, true, null),

  ('entrega', 'aguardando_entrega', 'Aguardando entrega', 1, false, false, null),
  ('entrega', 'entregue', 'Entregue', 2, false, false, 1),
  ('entrega', 'conferida', 'Conferida (NE × NF)', 3, false, false, 2),
  ('entrega', 'siscofis', 'Cadastrada no Siscofis', 4, false, false, 2),
  ('entrega', 'espelho_fisc_adm', 'Espelho ao Fisc Adm', 5, false, false, 2),
  ('entrega', 'aguardando_trem', 'Aguardando TREM', 6, false, false, 12),
  ('entrega', 'trem_concluido', 'TREM concluído', 7, false, false, 2),
  ('entrega', 'nf_assinada_od', 'NF assinada pelo OD', 8, false, false, 2),
  ('entrega', 'enviada_tesouraria', 'Enviada à Tesouraria', 9, true, false, null),
  ('entrega', 'com_pendencia', 'Com pendência', 80, false, true, 5),

  ('trem', 'nomeado', 'Nomeado', 1, false, false, 10),
  ('trem', 'em_exame', 'Em exame', 2, false, false, 10),
  ('trem', 'concluido', 'Concluído', 3, true, false, null),
  ('trem', 'com_pendencia', 'Com pendência', 80, false, true, 5),

  ('guia_fornecimento', 'recebida', 'Recebida', 1, false, false, 1),
  ('guia_fornecimento', 'conferida', 'Conferida', 2, false, false, 2),
  ('guia_fornecimento', 'siscofis', 'Cadastrada no Siscofis', 3, false, false, 2),
  ('guia_fornecimento', 'guia_4a_secao', 'Guia à 4ª Seção', 4, false, false, 3),
  ('guia_fornecimento', 'aguardando_trem', 'Aguardando TREM', 5, false, false, 12),
  ('guia_fornecimento', 'disponivel', 'Disponível', 6, true, false, null),

  ('bem', 'previsto', 'Previsto (em trânsito ou a empenhar)', 0, false, false, null),
  ('bem', 'aguardando_trem', 'Aguardando TREM', 1, false, false, 12),
  ('bem', 'deposito', 'No depósito (carga do almox)', 2, false, false, 30),
  ('bem', 'designado', 'Destino designado pelo Fisc Adm', 3, false, false, 5),
  ('bem', 'diex', 'DIEx emitido', 4, false, false, 5),
  ('bem', 'entregue', 'Entregue com assinatura', 5, false, false, 5),
  ('bem', 'diex_fisc_adm', 'DIEx ao Fisc Adm', 6, false, false, 10),
  ('bem', 'transferida', 'Carga transferida', 7, true, false, null),

  ('movimentacao', 'designado', 'Destino designado', 1, false, false, 5),
  ('movimentacao', 'diex', 'DIEx emitido', 2, false, false, 5),
  ('movimentacao', 'entregue', 'Entregue com assinatura', 3, false, false, 5),
  ('movimentacao', 'diex_fisc_adm', 'DIEx ao Fisc Adm', 4, false, false, 10),
  ('movimentacao', 'transferida', 'Carga transferida', 5, true, false, null),

  ('pedido', 'pedido', 'Pedido', 1, false, false, 2),
  ('pedido', 'autorizado', 'Autorizado pelo Fisc Adm', 2, false, false, 2),
  ('pedido', 'separado', 'Separado', 3, false, false, 2),
  ('pedido', 'entregue', 'Entregue', 4, true, false, null),
  ('pedido', 'negado', 'Negado', 90, true, true, null),

  ('liquidacao', 'na_tesouraria', 'Na Tesouraria', 1, false, false, 10),
  ('liquidacao', 'liquidada', 'Liquidada', 2, false, false, 10),
  ('liquidacao', 'paga', 'Paga', 3, false, false, 10),
  ('liquidacao', 'na_conformidade', 'Na Conformidade', 4, false, false, 10),
  ('liquidacao', 'conforme', 'Conforme', 5, true, false, null),
  ('liquidacao', 'devolvida', 'Devolvida', 80, false, true, 5),

  ('contrato', 'vigente', 'Vigente', 1, false, false, null),
  ('contrato', 'encerrado', 'Encerrado', 2, true, false, null),

  ('fatura', 'recebida', 'Recebida', 1, false, false, 3),
  ('fatura', 'atestada', 'Atestada', 2, false, false, 3),
  ('fatura', 'nup', 'NUP gerado', 3, false, false, 3),
  ('fatura', 'na_tesouraria', 'Na Tesouraria', 4, false, false, 10),
  ('fatura', 'paga', 'Paga', 5, true, false, null);

insert into public.config (chave, valor, descricao) values
  ('unidade', '24º BIS', 'Nome da unidade nos relatórios'),
  ('prazo_trem_dias', '10', 'Prazo padrão de um TREM, em dias corridos'),
  ('alerta_dias', '3', 'Dias antes do prazo para a situação virar "atenção"');

-- ===========================================================================
-- PRAZO AUTOMÁTICO: ao entrar numa etapa com prazo_dias, o prazo é recalculado
-- (só se ninguém informou outro prazo na mesma gravação)
-- ===========================================================================
create or replace function app.prazo_da_etapa() returns trigger
language plpgsql as $$
declare v_dias int;
begin
  if tg_op = 'INSERT' or new.etapa is distinct from old.etapa then
    if tg_op = 'INSERT' and new.prazo is not null then return new; end if;
    if tg_op = 'UPDATE' and new.prazo is distinct from old.prazo then return new; end if;
    select prazo_dias into v_dias from public.etapa where modulo = tg_table_name and codigo = new.etapa;
    new.prazo := case when v_dias is null then null else current_date + v_dias end;
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['credito', 'requisicao', 'empenho', 'epc_destino', 'entrega', 'guia_fornecimento',
                           'bem', 'movimentacao', 'pedido', 'liquidacao', 'fatura']
  loop
    execute format('create trigger %I before insert or update on public.%I
                    for each row execute function app.prazo_da_etapa()', t || '_prazo', t);
  end loop;
end $$;

-- ===========================================================================
-- EMPENHO: etapa calculada pelas entregas, liquidações e SIAFI
-- (emitida/enviada/anulada são manuais; o resto o sistema define)
-- ===========================================================================
create or replace function app.etapa_empenho(p_id bigint, p_valor numeric, p_siafi_liq numeric,
                                             p_siafi_pago numeric, p_atual text, p_enviado date)
returns text language plpgsql stable security definer set search_path = public as $$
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
  if v_em_liq or v_liq > 0 then return 'em_liquidacao'; end if;
  if p_valor > 0 and v_nf >= p_valor then return 'entregue'; end if;
  if v_nf > 0 then return 'entrega_parcial'; end if;
  if p_enviado is not null or p_atual = 'enviada' then return 'enviada'; end if;
  return 'emitida';
end $$;

create or replace function app.recalcular_empenho_trg() returns trigger
language plpgsql as $$
begin
  if not new.cancelado then
    new.etapa := app.etapa_empenho(new.id, new.valor, new.siafi_liquidado, new.siafi_pago, new.etapa, new.enviado_em);
  end if;
  return new;
end $$;
create trigger empenho_a_recalcular before insert or update on public.empenho
  for each row execute function app.recalcular_empenho_trg();

-- Entrega ou liquidação mudou → o empenho se recalcula
create or replace function app.tocar_empenho() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_emp bigint;
begin
  if tg_table_name = 'entrega' then
    v_emp := coalesce(new.empenho_id, old.empenho_id);
  else
    select e.empenho_id into v_emp from entrega e where e.id = coalesce(new.entrega_id, old.entrega_id);
  end if;
  if v_emp is not null then
    update empenho set atualizado_em = now() where id = v_emp;
  end if;
  return coalesce(new, old);
end $$;
create trigger entrega_tocar_empenho after insert or update on public.entrega
  for each row execute function app.tocar_empenho();
create trigger liquidacao_tocar_empenho after insert or update on public.liquidacao
  for each row execute function app.tocar_empenho();

-- Entrega enviada à Tesouraria → abre a liquidação automaticamente
create or replace function app.abrir_liquidacao() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.etapa = 'enviada_tesouraria' and old.etapa is distinct from 'enviada_tesouraria'
     and not exists (select 1 from liquidacao where entrega_id = new.id and not cancelado) then
    insert into liquidacao (entrega_id, valor, enviado_em) values (new.id, new.valor, coalesce(new.tesouraria_em, current_date));
  end if;
  return new;
end $$;
create trigger entrega_abrir_liquidacao after update on public.entrega
  for each row execute function app.abrir_liquidacao();

-- TREM concluído → a entrega (ou guia) ligada avança
create or replace function app.trem_concluido() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.etapa = 'concluido' and old.etapa is distinct from 'concluido' then
    if new.entrega_id is not null then
      update entrega set etapa = 'trem_concluido'
       where id = new.entrega_id
         and etapa in ('entregue', 'conferida', 'siscofis', 'espelho_fisc_adm', 'aguardando_trem');
      update bem set etapa = 'deposito' where entrega_id = new.entrega_id and etapa = 'aguardando_trem';
    end if;
    if new.guia_id is not null then
      update guia_fornecimento set etapa = 'disponivel' where id = new.guia_id and etapa <> 'disponivel';
    end if;
    if new.concluido_em is null then
      update trem set concluido_em = current_date where id = new.id;
    end if;
  end if;
  return new;
end $$;
create trigger trem_ao_concluir after update on public.trem
  for each row execute function app.trem_concluido();

-- ===========================================================================
-- AÇÕES CHAMADAS PELO SITE (RPC)
-- ===========================================================================
-- Avançar (ou mudar) a etapa de qualquer registro, com observação no histórico
create or replace function public.mudar_etapa(p_tabela text, p_id bigint, p_etapa text, p_observacao text default null)
returns void language plpgsql security invoker set search_path = public as $$
begin
  if not app.pode_escrever() then raise exception 'Sem permissão'; end if;
  if not exists (select 1 from etapa where modulo = p_tabela and codigo = p_etapa) then
    raise exception 'Etapa % não existe no módulo %', p_etapa, p_tabela;
  end if;
  perform set_config('app.observacao', coalesce(p_observacao, ''), true);
  execute format('update public.%I set etapa = $1 where id = $2', p_tabela) using p_etapa, p_id;
end $$;

-- Cancelar (nunca apagar)
create or replace function public.cancelar(p_tabela text, p_id bigint, p_motivo text)
returns void language plpgsql security invoker set search_path = public as $$
begin
  if not app.pode_escrever() then raise exception 'Sem permissão'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Informe o motivo do cancelamento'; end if;
  if not exists (select 1 from etapa where modulo = p_tabela) then raise exception 'Módulo inválido'; end if;
  perform set_config('app.observacao', p_motivo, true);
  execute format('update public.%I set cancelado = true, motivo_cancelamento = $1 where id = $2', p_tabela)
    using p_motivo, p_id;
end $$;

-- Registrar no histórico ações sem alteração de dados (exportação, abertura de arquivo)
create or replace function public.registrar_evento(p_tabela text, p_id bigint, p_acao text, p_observacao text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not app.pode_ler() then raise exception 'Sem permissão'; end if;
  if p_acao not in ('exportacao', 'arquivo', 'login') then raise exception 'Ação inválida'; end if;
  insert into evento (tabela, registro_id, acao, observacao) values (p_tabela, p_id, p_acao, p_observacao);
end $$;

-- A observação passada em mudar_etapa/cancelar entra no evento gerado pela auditoria
create or replace function app.observacao_no_evento() returns trigger
language plpgsql as $$
begin
  if new.observacao is null then
    new.observacao := nullif(current_setting('app.observacao', true), '');
  end if;
  return new;
end $$;
create trigger evento_observacao before insert on public.evento
  for each row execute function app.observacao_no_evento();

-- Novo login no Supabase → cria o usuário do sistema como "consulta".
-- (Cadastro aberto fica desligado: só entra quem o Admin convidar.)
create or replace function app.novo_usuario() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.usuario (id, nome, email, papel)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'nome', split_part(new.email, '@', 1)), new.email, 'consulta')
  on conflict (id) do nothing;
  return new;
end $$;
create trigger ao_criar_login after insert on auth.users
  for each row execute function app.novo_usuario();
