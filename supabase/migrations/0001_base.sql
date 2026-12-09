-- ALMOX 24 BIS – 0001: base do sistema
-- Usuários e papéis, catálogo de etapas, contadores de código, auditoria.
-- Rodar no SQL Editor do Supabase (ou `supabase db push`), na ordem dos arquivos.

create schema if not exists app;

-- ---------------------------------------------------------------------------
-- Usuários do sistema (ligados ao login do Supabase)
-- Papéis: admin (tudo + usuários), almox (lança e move etapas), consulta (só lê)
-- ---------------------------------------------------------------------------
create table public.usuario (
  id          uuid primary key references auth.users (id) on delete cascade,
  nome        text not null,
  posto_grad  text,
  email       text not null unique,
  papel       text not null default 'consulta' check (papel in ('admin', 'almox', 'consulta')),
  ativo       boolean not null default true,
  criado_em   timestamptz not null default now()
);

create or replace function app.papel() returns text
language sql stable security definer set search_path = public as $$
  select papel from public.usuario where id = auth.uid() and ativo
$$;

create or replace function app.pode_ler() returns boolean
language sql stable as $$ select app.papel() is not null $$;

create or replace function app.pode_escrever() returns boolean
language sql stable as $$ select app.papel() in ('admin', 'almox') $$;

create or replace function app.eh_admin() returns boolean
language sql stable as $$ select app.papel() = 'admin' $$;

-- ---------------------------------------------------------------------------
-- Catálogo de etapas: cada módulo tem suas etapas em ordem.
-- A tela usa este catálogo para a linha do tempo e o botão "avançar".
-- ---------------------------------------------------------------------------
create table public.etapa (
  modulo   text not null,
  codigo   text not null,
  nome     text not null,
  ordem    int  not null,
  final    boolean not null default false,   -- etapa que encerra o item
  desvio   boolean not null default false,   -- etapa fora da sequência (em correção, devolvida, cancelada…)
  prazo_dias int,                            -- prazo padrão da etapa (null = sem prazo)
  primary key (modulo, codigo)
);

-- ---------------------------------------------------------------------------
-- Configurações simples (chave → valor)
-- ---------------------------------------------------------------------------
create table public.config (
  chave text primary key,
  valor text not null,
  descricao text
);

-- ---------------------------------------------------------------------------
-- Códigos legíveis: REQ-2026-0001, ENT-2026-0001…
-- ---------------------------------------------------------------------------
create table public.contador (
  prefixo text not null,
  ano     int  not null,
  ultimo  int  not null default 0,
  primary key (prefixo, ano)
);

create or replace function app.proximo_codigo(p_prefixo text, p_digitos int default 4)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_ano int := extract(year from now() at time zone 'America/Fortaleza');
  v_n   int;
begin
  insert into contador (prefixo, ano, ultimo) values (p_prefixo, v_ano, 1)
  on conflict (prefixo, ano) do update set ultimo = contador.ultimo + 1
  returning ultimo into v_n;
  return p_prefixo || '-' || v_ano || '-' || lpad(v_n::text, p_digitos, '0');
end $$;

-- Ajusta o contador quando um código é informado (ex.: importação), para não repetir.
create or replace function app.registrar_codigo(p_codigo text) returns void
language plpgsql security definer set search_path = public as $$
declare
  partes text[] := string_to_array(p_codigo, '-');
begin
  if array_length(partes, 1) = 3 and partes[2] ~ '^\d{4}$' and partes[3] ~ '^\d+$' then
    insert into contador (prefixo, ano, ultimo) values (partes[1], partes[2]::int, partes[3]::int)
    on conflict (prefixo, ano) do update set ultimo = greatest(contador.ultimo, excluded.ultimo);
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Auditoria: toda alteração vira um evento (quem, quando, antes, depois).
-- Ninguém edita ou apaga eventos pela API.
-- ---------------------------------------------------------------------------
create table public.evento (
  id          bigint generated always as identity primary key,
  tabela      text not null,
  registro_id bigint,
  acao        text not null,          -- insert | update | delete | etapa | login | exportacao | arquivo
  etapa_de    text,
  etapa_para  text,
  observacao  text,
  antes       jsonb,
  depois      jsonb,
  usuario_id  uuid default auth.uid(),
  em          timestamptz not null default now()
);
create index evento_registro on public.evento (tabela, registro_id, em desc);

create or replace function app.auditar() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_antes  jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_depois jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  v_id     bigint := coalesce((v_depois ->> 'id')::bigint, (v_antes ->> 'id')::bigint);
  v_diff_a jsonb;
  v_diff_d jsonb;
begin
  if tg_op = 'UPDATE' then
    -- guarda só os campos que mudaram
    select jsonb_object_agg(k, v_antes -> k), jsonb_object_agg(k, v_depois -> k)
      into v_diff_a, v_diff_d
      from jsonb_object_keys(v_depois) k
     where v_antes -> k is distinct from v_depois -> k
       and k not in ('atualizado_em', 'atualizado_por', 'etapa_desde');
    if v_diff_d is null then return new; end if;
    insert into evento (tabela, registro_id, acao, etapa_de, etapa_para, antes, depois)
    values (tg_table_name, v_id,
            case when v_diff_d ? 'etapa' then 'etapa' else 'update' end,
            v_antes ->> 'etapa', case when v_diff_d ? 'etapa' then v_depois ->> 'etapa' end,
            v_diff_a, v_diff_d);
  elsif tg_op = 'INSERT' then
    insert into evento (tabela, registro_id, acao, etapa_para, depois)
    values (tg_table_name, v_id, 'insert', v_depois ->> 'etapa', v_depois);
  else
    insert into evento (tabela, registro_id, acao, antes)
    values (tg_table_name, v_id, 'delete', v_antes);
  end if;
  return coalesce(new, old);
end $$;

-- Carimbo de atualização e data de entrada na etapa
create or replace function app.carimbar() returns trigger
language plpgsql as $$
begin
  new.atualizado_em := now();
  new.atualizado_por := auth.uid();
  if tg_op = 'INSERT' then
    new.criado_em := coalesce(new.criado_em, now());
    new.criado_por := coalesce(new.criado_por, auth.uid());
    new.etapa_desde := coalesce(new.etapa_desde, now());
  elsif new.etapa is distinct from old.etapa then
    new.etapa_desde := now();
  end if;
  return new;
end $$;

-- Carimbo para cadastros (tabelas sem etapa)
create or replace function app.carimbar_cadastro() returns trigger
language plpgsql as $$
begin
  new.atualizado_em := now();
  new.atualizado_por := auth.uid();
  if tg_op = 'INSERT' then
    new.criado_em := coalesce(new.criado_em, now());
    new.criado_por := coalesce(new.criado_por, auth.uid());
  end if;
  return new;
end $$;

-- Aplica os gatilhos padrão a uma tabela (com ou sem etapa)
create or replace function app.padronizar(p_tabela text, p_com_etapa boolean default true) returns void
language plpgsql as $$
begin
  execute format('create trigger %I before insert or update on public.%I
                  for each row execute function app.%I()', p_tabela || '_carimbo', p_tabela,
                 case when p_com_etapa then 'carimbar' else 'carimbar_cadastro' end);
  execute format('create trigger %I after insert or update or delete on public.%I
                  for each row execute function app.auditar()', p_tabela || '_auditoria', p_tabela);
end $$;

-- Gatilho genérico de código legível (prefixo passado como argumento do gatilho)
create or replace function app.gerar_codigo() returns trigger
language plpgsql as $$
begin
  if new.codigo is null or new.codigo = '' then
    new.codigo := app.proximo_codigo(tg_argv[0]);
  else
    perform app.registrar_codigo(new.codigo);
  end if;
  return new;
end $$;
