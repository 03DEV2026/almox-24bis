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

const como = async (uid, sql, params) => {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`)
  try { return await db.query(sql, params) } finally { await db.exec('reset role;') }
}
const um = async (uid, sql, params) => (await como(uid, sql, params)).rows[0]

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

// 7. Importação do SIAFI: mesma NE em duas UGs; a da planilha (sem UG) acha a sua pelo nome
await como(ADMIN, `insert into public.fornecedor (nome) values ('V ALE')`)
await como(ADMIN, `insert into public.empenho (codigo, valor, fornecedor_id) select '2026NE000777', 500, id from public.fornecedor where nome = 'V ALE'`)
const siafi = [
  { ug: '160105', codigo: '2026NE000777', tipo: 'ORDINARIO', emissao: '2026-08-01', valor: 500, cnpj: '35.108.778/0001-01', favorecido: 'VALE COMERCIO E SERVICOS LTDA', obs: 'MAT PERMANENTE, 2026NC123456, NUP: 64076.006842/2026-11', enquadramento: 'DISCRICIONÁRIA', nd: '449052', situacao: 'CANCELADA' },
  { ug: '167105', codigo: '2026NE000777', tipo: 'ESTIMATIVO', emissao: '2026-03-01', valor: 10, cnpj: '05.121.037/0001-91', favorecido: 'CENTRO DE TRATAMENTO OCULAR', obs: 'SERVICOS MEDICOS', enquadramento: 'SAÚDE', nd: '339039', situacao: 'ATIVA' },
]
const imp = await um(ADMIN, `select public.importar_siafi_ne('${JSON.stringify(siafi).replace(/'/g, "''")}'::jsonb) r`)
assert.equal(imp.r.ug_definida, 1)
assert.equal(imp.r.novos, 1)
const ne777 = (await como(ADMIN, `select ug, etapa, controle_almox, nc, nup, fornecedor, prazo from public.v_empenho where codigo = '2026NE000777' order by ug`)).rows
assert.equal(ne777[0].ug, '160105')
assert.equal(ne777[0].etapa, 'anulada')
assert.equal(ne777[0].nc, '2026NC123456')
assert.equal(ne777[0].nup, '64076.006842/2026-11')
assert.equal(ne777[0].fornecedor, 'VALE COMERCIO E SERVICOS LTDA')
assert.equal(ne777[1].controle_almox, false)
assert.equal(ne777[1].prazo, null)
await assert.rejects(como(LEITOR, `select public.importar_siafi_ne('[]'::jsonb)`), /permiss/)
console.log('ok importação do SIAFI')

// 8. Fornecedor da planilha (CNPJ só com números, nome abreviado) recebe a razão social do SIAFI
await como(ADMIN, `insert into public.fornecedor (cnpj, nome) values ('49287699000101', 'VALE COMERCIO')`)
await como(ADMIN, `insert into public.empenho (codigo, ug, valor, fornecedor_id) select '2026NE001081', '167105', 1191, id from public.fornecedor where cnpj = '49287699000101'`)
const imp2 = await um(ADMIN, `select public.importar_siafi_ne('${JSON.stringify([{ ug: '167105', codigo: '2026NE001081', tipo: 'ORDINARIO', emissao: '2026-11-01', valor: 1191, cnpj: '49.287.699/0001-01', favorecido: 'VALE COMERCIO DE MATERIAIS LTDA', obs: 'MATERIAL', enquadramento: 'DISCRICIONÁRIA', nd: '339030', situacao: 'ATIVA' }])}'::jsonb) r`)
assert.equal(imp2.r.fornecedores_novos, 0)
assert.equal(imp2.r.fornecedores_renomeados, 1)
const ne1081 = await um(ADMIN, `select fornecedor from public.v_empenho where codigo = '2026NE001081'`)
assert.equal(ne1081.fornecedor, 'VALE COMERCIO DE MATERIAIS LTDA')
console.log('ok razão social do SIAFI substitui o nome abreviado')

// 9. Setor responsável lido do texto da NE; prazo de entrega e dias
const casos = [
  ['PRESTACAO DE SERVICOS MEDICO-HOSPITALARES, REQ Nº 34 - FUSEX/PMGU DE 05 FEV 26', 'PMGU'],
  ['AQUISICAO DE MAT EXPED, CONFORME O NUP, REQ Nº 302 - ALMX DE 22 JUN 26', 'ALMOX'],
  ['GENEROS ALIMENTICIOS PELA REQUISICAO Nº 116-APROV/FISC ADM/CMDO 24º BIS', 'APROV'],
  ['ENERGIA ELETRICA, CONFORME REQUISICAO Nº 59/2025 - FISC CONTR /BTL', 'FISC CONTR'],
  ['PUBLICIDADE LEGAL, CONFORME REQUISICAO Nº 337 - 1° CIA FUZ SL DE 14 JUL', '1ª CIA FUZ SL'],
  ['MAT CONSUMO PARA O HT PELA REQ S/N NUP 64076', 'HT'],
  ['MATERIAL PERMANENTE SEM PISTA NENHUMA', null],
]
for (const [t, esperado] of casos) {
  const r = await um(ADMIN, `select app.setor_do_texto($1) s`, [t])
  assert.equal(r.s, esperado, t)
}
await como(ADMIN, `insert into public.empenho (codigo, ug, valor, siafi_descricao, enviado_em, etapa)
  values ('2026NE009001', '167105', 100, 'REQ Nº 515 - PMT DE 30 SET 26', current_date - 40, 'enviada')`)
const ne9001 = await um(ADMIN, `select secao, entrega_prazo, entrega_dias from public.v_empenho where codigo = '2026NE009001'`)
assert.equal(ne9001.secao, 'PMT')
assert.equal(ne9001.entrega_dias, -10)
// setor já informado não é sobrescrito
await como(ADMIN, `update public.empenho set secao_id = (select id from public.secao where sigla = 'ALMOX' limit 1) where codigo = '2026NE009001'`)
await como(ADMIN, `update public.empenho set observacao = 'REQ Nº 1 - NPOR' where codigo = '2026NE009001'`)
assert.equal((await um(ADMIN, `select secao from public.v_empenho where codigo = '2026NE009001'`)).secao, 'ALMOX')
console.log('ok setor responsável, prazo de entrega e dias')

// 10. Saldos de liquidação (planilhão): só fica em acompanhamento quem tem saldo a liquidar
await como(ADMIN, `insert into public.empenho (codigo, ug, valor, etapa, enviado_em) values
  ('2026NE009101', '160105', 1000, 'enviada', current_date - 60),
  ('2026NE009102', '160105', 500, 'enviada', current_date - 60),
  ('2026NE009103', '160105', 800, 'enviada', current_date - 60),
  ('2026NE009104', '160105', 300, 'anulada', null)`)
const plan = [
  { ug: '160105', codigo: '2026NE009101', a_liquidar: 0, em_liquidacao: 0, liquidado: 0, pago: 600 },
  { ug: '160105', codigo: '2026NE009101', a_liquidar: 0, em_liquidacao: 0, liquidado: 0, pago: 400 }, // 2ª linha (outro ND) soma
  { ug: '160105', codigo: '2026NE009102', a_liquidar: 0, em_liquidacao: 0, liquidado: 500, pago: 0 },
  { ug: '160105', codigo: '2026NE009103', a_liquidar: 300, em_liquidacao: 0, liquidado: 0, pago: 500 },
  { ug: '160105', codigo: '2026NE009104', a_liquidar: 300, em_liquidacao: 0, liquidado: 0, pago: 0 },
  { ug: '160105', codigo: '2026NE009999', a_liquidar: 10, em_liquidacao: 0, liquidado: 0, pago: 0 },
]
const sal = (await um(ADMIN, `select public.importar_siafi_saldos('${JSON.stringify(plan)}'::jsonb) r`)).r
assert.equal(sal.nes, 5)
assert.equal(sal.atualizados, 4)
assert.equal(sal.nao_encontrados, 1)
assert.equal(sal.pendencias, 1)
const st = Object.fromEntries((await como(ADMIN, `select codigo, etapa, acompanhar, situacao, saldo_a_liquidar, liquidado_a_pagar, entrega_dias
  from public.v_empenho where codigo like '2026NE0091%'`)).rows.map(r => [r.codigo, r]))
assert.equal(st['2026NE009101'].etapa, 'paga')
assert.equal(st['2026NE009101'].acompanhar, false)
assert.equal(st['2026NE009101'].situacao, 'concluido')
assert.equal(st['2026NE009102'].etapa, 'liquidada')
assert.equal(st['2026NE009102'].acompanhar, false)
assert.equal(st['2026NE009102'].situacao, 'sem_prazo')
assert.equal(Number(st['2026NE009102'].liquidado_a_pagar), 500)
assert.equal(st['2026NE009103'].etapa, 'em_liquidacao')
assert.equal(st['2026NE009103'].acompanhar, true)
assert.equal(Number(st['2026NE009103'].saldo_a_liquidar), 300)
assert.equal(st['2026NE009104'].etapa, 'anulada')
assert.equal(st['2026NE009104'].acompanhar, false)
await assert.rejects(como(LEITOR, `select public.importar_siafi_saldos('[]'::jsonb)`), /permiss/)
console.log('ok saldos de liquidação: pagos finalizados, só saldo a liquidar em acompanhamento')

// 11. Itens das NEs: permanente sempre; consumo sem alimentação e saúde; pagos e serviços fora
await como(ADMIN, `insert into public.empenho (codigo, ug, valor, nd, enquadramento, etapa, enviado_em) values
  ('2026NE009201', '167105', 3000, '449052', 'SAÚDE', 'enviada', current_date),
  ('2026NE009202', '167105', 900, '339030', 'SAÚDE', 'enviada', current_date),
  ('2026NE009203', '160105', 500, '339030', 'ALIMENTAÇÃO', 'emitida', null),
  ('2026NE009204', '160105', 700, '339039', 'DISCRICIONÁRIA', 'emitida', null),
  ('2026NE009205', '160105', 400, '449052', 'DISCRICIONÁRIA', 'emitida', null)`)
await como(ADMIN, `update public.empenho set siafi_liquidado = 400, siafi_pago = 400 where codigo = '2026NE009205'`)
const itens = [
  { ug: '167105', codigo: '2026NE009201', numero: 1, item_compra: '00010', descricao: 'MICROCOMPUTADOR, MEMORIA RAM 16 GB', quantidade: 2, valor_unitario: 1500, valor_total: 3000 },
  { ug: '167105', codigo: '2026NE009202', numero: 1, item_compra: '00020', descricao: 'CIMENTO PORTLAND, TIPO CPIV-32', quantidade: 10, valor_unitario: 40, valor_total: 400 },
  { ug: '167105', codigo: '2026NE009202', numero: 2, item_compra: '00021', descricao: 'LIMA USO ODONTOLOGICO, ACO INOX', quantidade: 5, valor_unitario: 60, valor_total: 300 },
  { ug: '167105', codigo: '2026NE009202', numero: 3, item_compra: '00022', descricao: 'LORATADINA, CONCENTRACAO 10MG', quantidade: 100, valor_unitario: 2, valor_total: 200 },
  { ug: '160105', codigo: '2026NE009203', numero: 1, item_compra: '00030', descricao: 'ACHOCOLATADO EM PO', quantidade: 50, valor_unitario: 10, valor_total: 500 },
  { ug: '160105', codigo: '2026NE009204', numero: 1, item_compra: '00040', descricao: 'SERVICO DE MANUTENCAO', quantidade: 1, valor_unitario: 700, valor_total: 700 },
  { ug: '160105', codigo: '2026NE009205', numero: 1, item_compra: '00050', descricao: 'MESA ESCRITORIO', quantidade: 1, valor_unitario: 400, valor_total: 400 },
  { ug: '160105', codigo: '2026NE999999', numero: 1, item_compra: '00060', descricao: 'NE QUE NAO EXISTE', quantidade: 1, valor_unitario: 1, valor_total: 1 },
]
const ri = (await um(ADMIN, `select public.importar_siafi_itens($1::jsonb) r`, [JSON.stringify(itens)])).r
assert.equal(ri.itens_novos, 3)                    // permanente de NE paga também entra (vira bem)
assert.equal(ri.empenhos, 3)
assert.equal(ri.ignorados_saude, 2)
assert.equal(ri.ignorados_alimentacao, 1)
assert.equal(ri.ignorados_servico, 1)
assert.equal(ri.ignorados_pagos_ou_anulados, 0)
assert.equal(ri.ignorados_sem_ne, 1)
const lst = (await como(ADMIN, `select ne, numero, tipo, descricao, quantidade, a_entregar from public.v_empenho_item where ne like '2026NE0092%' order by ne, numero`)).rows
assert.deepEqual(lst.map(r => [r.ne, r.tipo]), [['2026NE009201', 'permanente'], ['2026NE009202', 'consumo'], ['2026NE009205', 'permanente']])
assert.equal(Number(lst[0].a_entregar), 2)
// reimportar com anulação parcial atualiza, sem duplicar
itens[0].quantidade = 1; itens[0].valor_total = 1500
const ri2 = (await um(ADMIN, `select public.importar_siafi_itens($1::jsonb) r`, [JSON.stringify(itens)])).r
assert.equal(ri2.itens_novos, 0)
assert.equal(ri2.itens_atualizados, 3)
assert.equal(Number((await um(ADMIN, `select quantidade from public.v_empenho_item where ne = '2026NE009201'`)).quantidade), 1)
await assert.rejects(como(LEITOR, `select public.importar_siafi_itens('[]'::jsonb)`), /permiss/)
await assert.rejects(como(ADMIN, `delete from public.empenho_item`).then(r => { if (r.affectedRows) throw new Error('apagou') ; throw new Error('sem permissão') }), /permiss/)
console.log('ok itens das NEs: permanente sempre, consumo sem alimentação/saúde, pagos e serviços fora')

// 12. Permanente recebido exige TREM; "aguardando entrega" não conta como recebido; prazo do passo pendente
await como(ADMIN, `insert into public.empenho (codigo, ug, valor, nd, etapa, enviado_em, emitido_em) values
  ('2026NE009301', '160105', 1000, '449052', 'enviada', current_date - 40, current_date - 40),
  ('2026NE009302', '160105', 500, '339030', 'emitida', null, current_date - 10)`)
const en9301 = await um(ADMIN, `insert into public.entrega (empenho_id, nf, valor, etapa)
  select id, '777', 1000, 'aguardando_entrega' from public.empenho where codigo = '2026NE009301' returning id`)
let p1 = await um(ADMIN, `select etapa, dias, aguardando from public.v_empenho where codigo = '2026NE009301'`)
assert.equal(p1.etapa, 'enviada')                  // NF registrada, material não recebido
assert.equal(p1.dias, -10)                         // envio há 40 dias + 30 de prazo
assert.equal(p1.aguardando, 'Entrega do fornecedor')
await como(ADMIN, `update public.entrega set etapa = 'aguardando_trem', prazo = current_date + 12 where id = ${en9301.id}`)
p1 = await um(ADMIN, `select etapa, dias, aguardando, etapa_detalhe from public.v_empenho where codigo = '2026NE009301'`)
assert.equal(p1.etapa, 'entregue')
assert.match(p1.aguardando, /^Nomear TREM/)
assert.equal(p1.dias, 12)
assert.equal(p1.etapa_detalhe, 'Entregue · sem TREM')
const t9301 = await um(ADMIN, `insert into public.trem (numero, entrega_id, nomeado_em) values (301, ${en9301.id}, current_date) returning id, codigo, prazo`)
p1 = await um(ADMIN, `select dias, aguardando, etapa_detalhe, prazo_atual, liquidado_com_trem_aberto from public.v_empenho where codigo = '2026NE009301'`)
assert.equal(p1.aguardando, `Concluir ${t9301.codigo}`)
assert.equal(p1.etapa_detalhe, 'Entregue · TREM em exame')
assert.equal(String(p1.prazo_atual), String(t9301.prazo))
await como(ADMIN, `update public.empenho set siafi_liquidado = 1000 where codigo = '2026NE009301'`)
p1 = await um(ADMIN, `select aguardando, liquidado_com_trem_aberto from public.v_empenho where codigo = '2026NE009301'`)
assert.equal(p1.liquidado_com_trem_aberto, true)
assert.match(p1.aguardando, /já liquidado no SIAFI/)
const p2 = await um(ADMIN, `select dias, aguardando from public.v_empenho where codigo = '2026NE009302'`)
assert.equal(p2.dias, -7)                          // emitida há 10 dias, 3 para enviar
assert.equal(p2.aguardando, 'Enviar a NE ao fornecedor')
console.log('ok permanente exige TREM; dias = prazo do passo pendente')

// 13. Entregas e TREMs mostram os itens da NE
await como(ADMIN, `insert into public.empenho_item (empenho_id, numero, descricao, tipo, quantidade, valor_unitario, valor_total)
  select id, 1, 'MESA ESCRITORIO, MATERIAL MDP', 'permanente', 11, 50, 550 from public.empenho where codigo = '2026NE009301'
  union all
  select id, 2, 'CADEIRA ESCRITORIO - MATERIAL ACO', 'permanente', 3.5, 100, 350 from public.empenho where codigo = '2026NE009301'`)
const ve = await um(ADMIN, `select itens from public.v_entrega where id = ${en9301.id}`)
assert.equal(ve.itens, '11 × MESA ESCRITORIO; 3.5 × CADEIRA ESCRITORIO')
const vt = await um(ADMIN, `select itens from public.v_trem where id = ${t9301.id}`)
assert.equal(vt.itens, ve.itens)
assert.equal((await como(ADMIN, `select * from public.v_trem_item where trem_id = ${t9301.id}`)).rows.length, 2)
assert.equal((await como(ADMIN, `select * from public.v_entrega_item where entrega_id = ${en9301.id}`)).rows.length, 2)
// sem itens na NE: mostra o texto antigo
const ant = await um(ADMIN, `select itens, material from public.v_entrega where itens is not null and empenho_id not in (select empenho_id from public.empenho_item) limit 1`)
if (ant) assert.equal(ant.itens, ant.material)
console.log('ok entregas e TREMs mostram os itens da NE')


// 14. Bens permanentes a partir dos itens das NEs recebidas
// NE paga (9205): bem gerado no depósito, carga do almox
let bens = (await como(ADMIN, `select descricao, quantidade, etapa, detentor, ne from public.v_bem where ne = '2026NE009205'`)).rows
assert.deepEqual(bens.map(b => [b.descricao, b.quantidade, b.etapa, b.detentor]), [['MESA ESCRITORIO', 1, 'deposito', 'Depósito']])
// NE 9201 enviada, sem entrega: o item vira bem "Previsto"
assert.deepEqual((await como(ADMIN, `select descricao, quantidade, etapa from public.v_bem where ne = '2026NE009201'`)).rows
  .map(b => [b.descricao, b.etapa]), [['MICROCOMPUTADOR', 'previsto']])
// bem lançado antes (planilha) com a mesma NF é aproveitado; o resto vira bem novo aguardando TREM
await como(ADMIN, `insert into public.bem (descricao, quantidade, nf, etapa) values ('Computador', 1, '555.0', 'aguardando_trem')`)
await como(ADMIN, `insert into public.entrega (empenho_id, nf, valor, etapa)
  select id, '555', 1500, 'aguardando_trem' from public.empenho where codigo = '2026NE009201'`)
bens = (await como(ADMIN, `select codigo, descricao, quantidade, etapa, nf, item_numero from public.v_bem where ne = '2026NE009201' and not cancelado order by id`)).rows
assert.equal(bens.length, 1)                       // item tem 1 un.: o bem antigo cobre e o previsto é cancelado
assert.equal(bens[0].descricao, 'Computador')
assert.equal(bens[0].nf, '555')
assert.equal(bens[0].item_numero, 1)
// item com mais unidades: completa com bem novo
await como(ADMIN, `update public.empenho_item set quantidade = 3 where empenho_id = (select id from public.empenho where codigo = '2026NE009201')`)
await um(ADMIN, `select app.gerar_bens(id) n from public.empenho where codigo = '2026NE009201'`)
bens = (await como(ADMIN, `select descricao, quantidade, etapa from public.v_bem where ne = '2026NE009201' and not cancelado order by id`)).rows
assert.deepEqual(bens.map(b => [b.descricao, b.quantidade, b.etapa]), [['Computador', 1, 'aguardando_trem'], ['MICROCOMPUTADOR', 2, 'aguardando_trem']])
// bem ⇄ TREM: o TREM da entrega aparece no bem; nome = descrição do item da NE
const tb = await um(ADMIN, `insert into public.trem (numero, entrega_id, nomeado_em)
  select 555, en.id, current_date from public.entrega en join public.empenho e on e.id = en.empenho_id
   where e.codigo = '2026NE009201' returning codigo`)
const bt = await um(ADMIN, `select trem, bem_nome, item_descricao, detentor from public.v_bem where ne = '2026NE009201' and not cancelado order by id limit 1`)
assert.equal(bt.trem, tb.codigo)
assert.equal(bt.bem_nome, bt.item_descricao)
assert.equal(bt.detentor, 'Depósito')
// previsto ligado ao item: quando a entrega chega, avança em vez de duplicar
await como(ADMIN, `insert into public.empenho (codigo, ug, nd, valor, emitido_em, fornecedor_id)
  select '2026NE009210', ug, '449052', 300, current_date, fornecedor_id from public.empenho where codigo = '2026NE009201'`)
await como(ADMIN, `insert into public.empenho_item (empenho_id, numero, descricao, tipo, quantidade, valor_unitario, valor_total)
  select id, 1, 'VENTILADOR, PAREDE', 'permanente', 3, 100, 300 from public.empenho where codigo = '2026NE009210'`)
assert.deepEqual((await como(ADMIN, `select descricao, quantidade, etapa from public.v_bem where ne = '2026NE009210'`)).rows
  .map(b => [b.descricao, b.quantidade, b.etapa]), [['VENTILADOR', 3, 'previsto']])
await como(ADMIN, `insert into public.entrega (empenho_id, nf, valor, etapa)
  select id, '999', 300, 'aguardando_trem' from public.empenho where codigo = '2026NE009210'`)
bens = (await como(ADMIN, `select descricao, quantidade, etapa, nf from public.v_bem where ne = '2026NE009210' and not cancelado`)).rows
assert.deepEqual(bens.map(b => [b.descricao, b.quantidade, b.etapa, b.nf]), [['VENTILADOR', 3, 'aguardando_trem', '999']])
// NE anulada: previstos dela são cancelados
await como(ADMIN, `insert into public.empenho (codigo, ug, nd, valor, emitido_em, fornecedor_id)
  select '2026NE009211', ug, '449052', 100, current_date, fornecedor_id from public.empenho where codigo = '2026NE009201'`)
await como(ADMIN, `insert into public.empenho_item (empenho_id, numero, descricao, tipo, quantidade, valor_unitario, valor_total)
  select id, 1, 'TRIPE, ALUMINIO', 'permanente', 2, 50, 100 from public.empenho where codigo = '2026NE009211'`)
await como(ADMIN, `update public.empenho set valor = 0 where codigo = '2026NE009211'`)
assert.equal((await um(ADMIN, `select count(*)::int n from public.v_bem where ne = '2026NE009211' and not cancelado`)).n, 0)
// entrega parcial: chegaram as cadeiras, as mesas não
await como(ADMIN, `insert into public.empenho (codigo, ug, nd, valor, emitido_em, fornecedor_id)
  select '2026NE009212', ug, '449052', 500, current_date, fornecedor_id from public.empenho where codigo = '2026NE009201'`)
await como(ADMIN, `insert into public.empenho_item (empenho_id, numero, descricao, tipo, quantidade, valor_unitario, valor_total)
  select id, n, d, 'permanente', q, 50, q * 50 from public.empenho, (values (1, 'MESA ESCRITORIO, MDP', 3), (2, 'CADEIRA ESCRITORIO, GIRATORIA', 2)) v(n, d, q)
   where codigo = '2026NE009212'`)
await como(ADMIN, `update public.empenho_item set quantidade_entregue = case numero when 2 then 2 else 0 end
  where empenho_id = (select id from public.empenho where codigo = '2026NE009212')`)
await como(ADMIN, `insert into public.entrega (empenho_id, valor, etapa) select id, 500, 'aguardando_trem' from public.empenho where codigo = '2026NE009212'`)
const parcial = async () => (await como(ADMIN, `select descricao, quantidade, etapa from public.v_bem where ne = '2026NE009212' and not cancelado order by descricao, etapa, quantidade`)).rows
  .map(b => [b.descricao, b.quantidade, b.etapa])
assert.deepEqual(await parcial(), [['CADEIRA ESCRITORIO', 2, 'aguardando_trem'], ['MESA ESCRITORIO', 3, 'previsto']])
assert.equal((await um(ADMIN, `select etapa from public.empenho where codigo = '2026NE009212'`)).etapa, 'entrega_parcial')
let st3 = await um(ADMIN, `select entrega_status, recebimento, financeiro from public.v_empenho where codigo = '2026NE009212'`)
assert.deepEqual([st3.entrega_status, st3.recebimento, st3.financeiro], ['Parcial', 'Falta TREM', 'A liquidar'])
const t9212 = await um(ADMIN, `insert into public.trem (numero, entrega_id, nomeado_em)
  select 912, en.id, current_date from public.entrega en join public.empenho e on e.id = en.empenho_id where e.codigo = '2026NE009212' returning codigo`)
st3 = await um(ADMIN, `select recebimento, recebimento_cor from public.v_empenho where codigo = '2026NE009212'`)
assert.deepEqual([st3.recebimento, st3.recebimento_cor], [t9212.codigo, 'exame'])
await como(ADMIN, `update public.empenho_item set quantidade_entregue = 1 where numero = 1 and empenho_id = (select id from public.empenho where codigo = '2026NE009212')`)
assert.deepEqual(await parcial(), [['CADEIRA ESCRITORIO', 2, 'aguardando_trem'], ['MESA ESCRITORIO', 1, 'aguardando_trem'], ['MESA ESCRITORIO', 2, 'previsto']])
await como(ADMIN, `update public.empenho_item set quantidade_entregue = 3 where numero = 1 and empenho_id = (select id from public.empenho where codigo = '2026NE009212')`)
assert.equal((await um(ADMIN, `select etapa from public.empenho where codigo = '2026NE009212'`)).etapa, 'entregue')
assert.deepEqual(await parcial(), [['CADEIRA ESCRITORIO', 2, 'aguardando_trem'], ['MESA ESCRITORIO', 1, 'aguardando_trem'], ['MESA ESCRITORIO', 2, 'aguardando_trem']])
// NE de contrato sai do acompanhamento de empenhos e aparece no contrato
await como(ADMIN, `insert into public.contrato (codigo, objeto) values ('CTR-TESTE', 'Energia teste')`)
await como(ADMIN, `update public.empenho set contrato_id = (select id from public.contrato where codigo = 'CTR-TESTE') where codigo = '2026NE009212'`)
assert.equal((await um(ADMIN, `select acompanhar from public.v_empenho where codigo = '2026NE009212'`)).acompanhar, false)
assert.equal((await um(ADMIN, `select nes from public.v_contrato where codigo = 'CTR-TESTE'`)).nes, 1)
// fatura nova do contrato liga sozinha à NE com saldo
await como(ADMIN, `insert into public.empenho (codigo, ug, nd, valor, emitido_em, fornecedor_id, contrato_id, siafi_a_liquidar)
  select '2026NE009220', ug, '339039', 1000, current_date, fornecedor_id, (select id from public.contrato where codigo = 'CTR-TESTE'), 1000
    from public.empenho where codigo = '2026NE009201'`)
await como(ADMIN, `insert into public.fatura (contrato_id, valor) select id, 400 from public.contrato where codigo = 'CTR-TESTE'`)
await como(ADMIN, `insert into public.fatura (contrato_id, valor) select id, 700 from public.contrato where codigo = 'CTR-TESTE'`)
const fts = (await como(ADMIN, `select valor::int v, ne from public.v_fatura where contrato = 'CTR-TESTE' order by valor`)).rows
assert.deepEqual(fts.map(f => [f.v, f.ne]), [[400, '2026NE009220'], [700, null]])
assert.equal((await um(ADMIN, `select contrato from public.v_empenho where codigo = '2026NE009220'`)).contrato, 'CTR-TESTE')
// rodar de novo não duplica
await um(ADMIN, `select app.gerar_bens(id) n from public.empenho where codigo = '2026NE009201'`)
assert.equal((await um(ADMIN, `select count(*)::int n from public.v_bem where ne = '2026NE009201' and not cancelado`)).n, 2)
assert.equal((await um(ADMIN, `select app.bem_combina('Web Cam', 'CAMERA VIDEOCONFERENCIA, CARACTERISTICAS ADICIONAIS WEBCAM USB') ok`)).ok, true)
// sobra única na mesma NF: "Receiver" (planilha) é o único item sem bem da NE 9205 → liga, não duplica
await como(ADMIN, `update public.bem set cancelado = true, motivo_cancelamento = 'teste' where descricao = 'MESA ESCRITORIO'`)
await como(ADMIN, `insert into public.bem (descricao, quantidade, nf, etapa) values ('Receiver para Som', 1, '777.0', 'designado')`)
await como(ADMIN, `insert into public.entrega (empenho_id, nf, valor, etapa)
  select id, '777', 400, 'enviada_tesouraria' from public.empenho where codigo = '2026NE009205'`)
await um(ADMIN, `select app.gerar_bens(id) n from public.empenho where codigo = '2026NE009205'`)
bens = (await como(ADMIN, `select descricao, etapa from public.v_bem where ne = '2026NE009205' and not cancelado`)).rows
assert.deepEqual(bens.map(b => [b.descricao, b.etapa]), [['Receiver para Som', 'designado']])
assert.equal((await um(ADMIN, `select app.bem_combina('Cadeira de Escritório', 'MESA ESCRITORIO, MDP') ok`)).ok, false)
console.log('ok bens gerados dos itens permanentes recebidos, aproveitando os já cadastrados')

// 0025: NE de material permanente tem o almox como corresponsável (sempre acompanhada)
await como(ADMIN, `insert into public.empenho (codigo, ug, valor, nd, controle_almox, etapa) values ('2026NE009250', '167105', 100, '449052', false, 'emitida')`)
let cr = await um(ADMIN, `select controle_almox, corresponsavel from public.v_empenho where codigo = '2026NE009250'`)
assert.equal(cr.controle_almox, true)
assert.equal(cr.corresponsavel, 'ALMOX')
await como(ADMIN, `update public.empenho set controle_almox = false where codigo = '2026NE009250'`)
assert.equal((await um(ADMIN, `select controle_almox from public.empenho where codigo = '2026NE009250'`)).controle_almox, true)
await como(ADMIN, `insert into public.empenho (codigo, ug, valor, nd, controle_almox, etapa) values ('2026NE009251', '167105', 100, '339030', false, 'emitida')`)
cr = await um(ADMIN, `select controle_almox, corresponsavel from public.v_empenho where codigo = '2026NE009251'`)
assert.equal(cr.controle_almox, false)
assert.equal(cr.corresponsavel, null)
await como(ADMIN, `insert into public.secao (sigla) select 'PO' where not exists (select 1 from public.secao where sigla = 'PO')`)
await como(ADMIN, `update public.empenho set secao_id = (select id from public.secao where sigla = 'PO') where codigo = '2026NE009251'`)
cr = await um(ADMIN, `select controle_almox, corresponsavel from public.v_empenho where codigo = '2026NE009251'`)
assert.equal(cr.controle_almox, true)
assert.equal(cr.corresponsavel, 'ALMOX')
await como(ADMIN, `update public.empenho set emitido_em = '2026-11-01', enviado_em = '2026-11-20', etapa = 'enviada' where codigo = '2026NE009251'`)
assert.equal((await um(ADMIN, `select entrega_prazo::text p from public.v_empenho where codigo = '2026NE009251'`)).p, '2026-12-01')
console.log('ok permanente e PO têm o ALMOX como corresponsável; prazo de entrega = emissão + 30')

console.log('\nTodos os testes do banco passaram.')
