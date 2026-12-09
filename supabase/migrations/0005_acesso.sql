-- ALMOX 24 BIS – 0005: regras de acesso (RLS)
-- admin: lê e grava tudo, gerencia usuários e configurações
-- almox: lê e grava os módulos
-- consulta: só lê
-- Ninguém apaga pela API: não há política de DELETE (cancelar = ação "cancelar").

do $$
declare t text;
begin
  foreach t in array array[
    'secao', 'fornecedor', 'militar', 'item_material', 'credito', 'contrato', 'requisicao', 'empenho',
    'empenho_credito', 'epc_destino', 'entrega', 'guia_fornecimento', 'trem', 'trem_membro', 'bem',
    'movimentacao', 'pedido', 'pedido_item', 'estoque_movimento', 'unidade_consumidora', 'fatura',
    'liquidacao', 'documento', 'comentario']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (app.pode_ler())', t || '_ler', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (app.pode_escrever())', t || '_incluir', t);
    execute format('create policy %I on public.%I for update to authenticated using (app.pode_escrever()) with check (app.pode_escrever())', t || '_alterar', t);
  end loop;
end $$;

-- Membros do TREM podem ser trocados (é uma lista, não um registro com histórico próprio)
create policy trem_membro_remover on public.trem_membro for delete to authenticated using (app.pode_escrever());
create policy empenho_credito_remover on public.empenho_credito for delete to authenticated using (app.pode_escrever());

-- Usuários: cada um vê o próprio cadastro; o admin vê e altera todos
alter table public.usuario enable row level security;
create policy usuario_ler on public.usuario for select to authenticated
  using (id = auth.uid() or app.eh_admin() or app.pode_ler());
create policy usuario_alterar on public.usuario for update to authenticated
  using (app.eh_admin()) with check (app.eh_admin());

-- Catálogo de etapas e configurações: todos leem, só o admin altera
alter table public.etapa enable row level security;
create policy etapa_ler on public.etapa for select to authenticated using (app.pode_ler());
create policy etapa_alterar on public.etapa for update to authenticated using (app.eh_admin()) with check (app.eh_admin());

alter table public.config enable row level security;
create policy config_ler on public.config for select to authenticated using (app.pode_ler());
create policy config_alterar on public.config for update to authenticated using (app.eh_admin()) with check (app.eh_admin());

-- Histórico: todos leem; só os gatilhos e a função registrar_evento escrevem
alter table public.evento enable row level security;
create policy evento_ler on public.evento for select to authenticated using (app.pode_ler());

-- Contador de códigos: só pelas funções
alter table public.contador enable row level security;

-- Ninguém sem login acessa nada
revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from anon;

grant usage on schema app to authenticated;
grant execute on all functions in schema app to authenticated;
