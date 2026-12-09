// Confere se um arquivo de carga (gerado pelo importador) roda nas migrações.
// Uso: node tests/carga.test.mjs caminho/carga_inicial.sql
import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'

const arquivo = process.argv[2]
if (!arquivo) { console.error('Informe o arquivo .sql da carga'); process.exit(1) }
const db = new PGlite()
await db.exec(`create role anon nologin; create role authenticated nologin; create schema auth;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb);
  create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;`)
const pasta = new URL('../supabase/migrations/', import.meta.url)
for (const f of readdirSync(pasta).filter(f => f.endsWith('.sql')).sort()) await db.exec(readFileSync(new URL(f, pasta), 'utf8'))
try {
  await db.exec(readFileSync(arquivo, 'utf8'))
} catch (e) { console.error('Erro na carga:', e.message); process.exit(1) }
const r = async sql => (await db.query(sql)).rows
console.log(await r(`select etapa, count(*)::int n, sum(valor)::numeric(14,2) valor from public.empenho group by etapa order by n desc`))
console.log(await r(`select etapa, count(*)::int n from public.entrega group by etapa order by n desc`))
console.log(await r(`select etapa, count(*)::int n from public.trem group by etapa`))
console.log(await r(`select * from public.v_hoje order by modulo`))
console.log(await r(`select ne_origem, item, valor_total from public.v_epc limit 3`))
console.log(await r(`select * from public.v_epc_saldo`))
console.log(await r(`select nome, trens from public.v_rodizio_trem order by trens desc limit 3`))
console.log(await r(`select count(*)::int pendencias from public.comentario where tipo = 'pendencia'`))
console.log('Carga aplicada sem erros.')
