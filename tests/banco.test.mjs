// Testa as migrações num Postgres embutido (PGlite), sem precisar do Supabase.
// Uso: npm install && npm run test:banco
import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import assert from 'node:assert/strict'

const db = new PGlite()

// Imita o que o Supabase já traz: schema auth, auth.uid() e os papéis do PostgREST
await db.exec(`
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to authenticated;
  grant execute on function auth.uid() to authenticated;
`)

const pasta = new URL('../supabase/migrations/', import.meta.url)
for (const arq of readdirSync(pasta).filter(f => f.endsWith('.sql')).sort()) {
  try {
    await db.exec(readFileSync(new URL(arq, pasta), 'utf8'))
  } catch (e) {
    console.error(`Erro em ${arq}:`, e.message)
    process.exit(1)
  }
  console.log('ok', arq)
}

// O Supabase dá estes privilégios ao papel authenticated; o RLS é que restringe
await db.exec(`
  grant usage on schema public to authenticated;
  grant all on all tables in schema public to authenticated;
  grant all on all sequences in schema public to authenticated;
  grant execute on all functions in schema public to authenticated;
`)

const ADMIN = '11111111-1111-1111-1111-111111111111'
const LEITOR = '22222222-2222-2222-2222-222222222222'
await db.exec(`
  insert into auth.users (id, email) values ('${ADMIN}', 'admin@teste'), ('${LEITOR}', 'leitor@teste');
  update public.usuario set papel = 'admin' where id = '${ADMIN}';
`)

const como = async (uid, sql) => {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`)
  try { return await db.query(sql) } finally { await db.exec('reset role;') }
}
const um = async (uid, sql) => (await como(uid, sql)).rows[0]

// 1. Usuário novo vira "consulta" e não consegue gravar
const u = (await db.query(`select papel from public.usuario where id = '${LEITOR}'`)).rows[0]
assert.equal(u.papel, 'consulta')
await assert.rejects(como(LEITOR, `insert into public.fornecedor (nome) values ('X')`), /row-level security/)
console.log('ok consulta não grava')

// 2. Fluxo completo de um empenho
await como(ADMIN, `insert into public.secao (sigla) values ('ALMOX')`)
await como(ADMIN, `insert into public.fornecedor (cnpj, nome) values ('00000000000100', 'FORNECEDOR TESTE')`)
await como(ADMIN, `insert into public.empenho (codigo, fornecedor_id, secao_id, valor, emitido_em, nd)
                   select '2026NE009999', f.id, s.id, 1000, current_date - 40, '52' from public.fornecedor f, public.secao s`)
let e = await um(ADMIN, `select etapa, prazo from public.empenho where codigo = '2026NE009999'`)
assert.equal(e.etapa, 'emitida')
assert.ok(e.prazo, 'prazo da etapa preenchido')

await como(ADMIN, `update public.empenho set enviado_em = current_date where codigo = '2026NE009999'`)
e = await um(ADMIN, `select etapa from public.empenho where codigo = '2026NE009999'`)
assert.equal(e.etapa, 'enviada')

await como(ADMIN, `insert into public.entrega (empenho_id, nf, valor, etapa)
                   select id, '123', 400, 'entregue' from public.empenho where codigo = '2026NE009999'`)
e = await um(ADMIN, `select etapa, valor_nf, saldo_sem_nf from public.v_empenho where codigo = '2026NE009999'`)
assert.equal(e.etapa, 'entrega_parcial')
assert.equal(Number(e.saldo_sem_nf), 600)

const ent = await um(ADMIN, `insert into public.entrega (empenho_id, nf, valor, etapa)
                   select id, '124', 600, 'entregue' from public.empenho where codigo = '2026NE009999' returning id, codigo`)
assert.match(ent.codigo, /^ENT-\d{4}-0002$/)
e = await um(ADMIN, `select etapa from public.empenho where codigo = '2026NE009999'`)
assert.equal(e.etapa, 'entregue')
console.log('ok etapa do empenho pelas NFs')

// 3. TREM: código pelo número, prazo de 10 dias, rodízio, conclusão avança a entrega
await como(ADMIN, `insert into public.militar (posto_grad, nome_guerra, categoria) values
  ('1º Ten', 'ALFA', 'oficial'), ('Cap', 'BRAVO', 'oficial'),
  ('2º Sgt', 'CHARLIE', 'sargento'), ('3º Sgt', 'DELTA', 'sargento'), ('3º Sgt', 'ECHO', 'sargento')`)
const t = await um(ADMIN, `insert into public.trem (numero, entrega_id, nomeado_em)
                   values (97, ${ent.id}, current_date) returning id, codigo, prazo`)
assert.match(t.codigo, /^TREM-\d{4}-097$/)
await como(ADMIN, `insert into public.trem_membro (trem_id, militar_id, funcao)
                   select ${t.id}, id, case categoria when 'oficial' then 'presidente' else 'membro' end
                     from public.militar where nome_guerra in ('ALFA', 'CHARLIE', 'DELTA')`)
const sug = (await como(ADMIN, `select * from public.sugerir_comissao()`)).rows.map(r => r.nome)
assert.deepEqual(sug, ['Cap BRAVO', '3º Sgt ECHO', '2º Sgt CHARLIE'])
console.log('ok rodízio sugere quem tem menos TREMs')

await como(ADMIN, `select public.mudar_etapa('trem', ${t.id}, 'concluido', 'Material conforme')`)
const en2 = await um(ADMIN, `select etapa from public.entrega where id = ${ent.id}`)
assert.equal(en2.etapa, 'trem_concluido')
const ev = await um(ADMIN, `select observacao, etapa_de, etapa_para from public.evento
                            where tabela = 'trem' and registro_id = ${t.id} and acao = 'etapa' order by id desc limit 1`)
assert.equal(ev.observacao, 'Material conforme')
assert.equal(ev.etapa_para, 'concluido')
console.log('ok TREM concluído avança a entrega e registra a observação')

// 4. Enviar à Tesouraria abre a liquidação; pagar fecha o empenho
await como(ADMIN, `update public.entrega set etapa = 'enviada_tesouraria'
                   where empenho_id = (select id from public.empenho where codigo = '2026NE009999')`)
const liqs = (await como(ADMIN, `select id from public.liquidacao`)).rows
assert.equal(liqs.length, 2)
e = await um(ADMIN, `select etapa from public.empenho where codigo = '2026NE009999'`)
assert.equal(e.etapa, 'em_liquidacao')
await como(ADMIN, `update public.liquidacao set etapa = 'paga', pago_em = current_date`)
e = await um(ADMIN, `select etapa, situacao from public.v_empenho where codigo = '2026NE009999'`)
assert.equal(e.etapa, 'paga')
assert.equal(e.situacao, 'concluido')
console.log('ok liquidação e pagamento')

// 5. Cancelar exige motivo; apagar não é permitido
await assert.rejects(como(ADMIN, `select public.cancelar('entrega', ${ent.id}, '')`), /motivo/)
await como(ADMIN, `select public.cancelar('fornecedor', 1, 'x')`).then(() => assert.fail('não deveria'), () => {})
const del = await como(ADMIN, `delete from public.empenho where codigo = '2026NE009999'`)
assert.equal(del.affectedRows ?? 0, 0)
console.log('ok sem apagar')

// 6. Painel
const hoje = (await como(ADMIN, `select * from public.v_hoje`)).rows
assert.ok(hoje.length > 0)
console.log('ok painel Hoje')

console.log('\nTodos os testes do banco passaram.')
