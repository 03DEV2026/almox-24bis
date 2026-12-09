-- ALMOX 24 BIS – 0006: ajustes apontados pelo verificador de segurança do Supabase
-- 1. search_path fixo em todas as funções do esquema app
-- 2. funções públicas (RPC) só para quem tem login: tira o EXECUTE padrão de PUBLIC/anon

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as assinatura
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'app'
  loop
    execute format('alter function %s set search_path = public, app', f.assinatura);
  end loop;
end $$;

revoke execute on function public.mudar_etapa(text, bigint, text, text) from public, anon;
revoke execute on function public.cancelar(text, bigint, text) from public, anon;
revoke execute on function public.registrar_evento(text, bigint, text, text) from public, anon;
revoke execute on function public.sugerir_comissao() from public, anon;
grant execute on function public.mudar_etapa(text, bigint, text, text) to authenticated;
grant execute on function public.cancelar(text, bigint, text) to authenticated;
grant execute on function public.registrar_evento(text, bigint, text, text) to authenticated;
grant execute on function public.sugerir_comissao() to authenticated;

-- O contador de códigos é usado só pelas funções internas: nenhuma política é intencional.
comment on table public.contador is 'Uso interno das funções app.proximo_codigo/registrar_codigo; sem acesso pela API.';
