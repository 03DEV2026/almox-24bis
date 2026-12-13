// Confere a importação do SIAFI sobre a base: migrações + carga inicial + relatório (JSON) em lotes por NE
// Uso: node tests/siafi.test.mjs carga_inicial.sql siafi_ne.json
import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
const [carga, siafi] = process.argv.slice(2)
const db = new PGlite()
await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin; create schema auth;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb);
  create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;`)
const pasta = new URL('../supabase/migrations/', import.meta.url)
for (const f of readdirSync(pasta).filter(f => f.endsWith('.sql')).sort()) await db.exec(readFileSync(new URL(f, pasta), 'utf8'))
if (carga) await db.exec(readFileSync(carga, 'utf8'))
const linhas = JSON.parse(readFileSync(siafi, 'utf8'))
// mesmo agrupamento do site: lotes de até 400 linhas sem separar um número de NE
linhas.sort((a, b) => a.codigo.localeCompare(b.codigo))
const lotes = []; let lote = []
for (let i = 0; i < linhas.length; i++) {
  lote.push(linhas[i])
  if (lote.length >= 400 && linhas[i + 1]?.codigo !== linhas[i].codigo) { lotes.push(lote); lote = [] }
}
if (lote.length) lotes.push(lote)
const total = {}
const t0 = Date.now()
for (const l of lotes) {
  const r = (await db.query('select public.importar_siafi_ne($1::jsonb) r', [JSON.stringify(l)])).rows[0].r
  for (const [k, v] of Object.entries(r)) total[k] = (total[k] ?? 0) + v
}
console.log('lotes', lotes.length, 'tempo', Date.now() - t0, 'ms', total)
const q = async s => (await db.query(s)).rows
console.log(await q(`select ug, controle_almox, etapa, count(*)::int n from public.empenho group by 1,2,3 order by 1,2,4 desc`))
console.log('fora do SIAFI', await q(`select codigo, fornecedor, valor, etapa_nome from public.v_empenho_fora_siafi order by codigo`))
console.log(await q(`select codigo, ug, fornecedor, valor, etapa, siafi_situacao from public.v_empenho where codigo in ('2026NE001104','2026NE000308','2026NE000414','2026NE001054','2026NE001192','2026NE000248') order by codigo, ug`))
console.log(await q(`select texto from public.comentario where texto like 'No SIAFI%' limit 30`))
console.log(await q(`select * from public.v_hoje where modulo = 'empenho'`))
// segunda importação igual não pode criar nada novo
const r2 = (await db.query('select public.importar_siafi_ne($1::jsonb) r', [JSON.stringify(lotes[0])])).rows[0].r
console.log('reimportação do 1º lote', r2)
