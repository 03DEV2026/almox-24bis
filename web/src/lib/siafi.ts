// Leitura dos relatórios do SIAFI (.xlsx) e envio em lotes para o banco:
//  - "Nota de Empenho": dados da NE (valor, favorecido, ND, situação…)
//  - "planilhão" de saldos: A LIQUIDAR, EM LIQUIDAÇÃO, LIQUIDADO, PAGO por UG/NE/ND
//  - itens das NEs: INCLUSÃO / REFORÇO / ANULAÇÃO por item (o SIAFI exporta em HTML com extensão .xls)
import { readSheet } from 'read-excel-file/browser'

export type LinhaSiafi = {
  ug: string; codigo: string; tipo: string | null; emissao: string | null; valor: number
  cnpj: string | null; favorecido: string | null; obs: string | null; enquadramento: string | null
  nd: string | null; situacao: string | null
}

export type LinhaSaldo = {
  ug: string; codigo: string; a_liquidar: number; em_liquidacao: number; liquidado: number; pago: number
}

export type LinhaItem = {
  ug: string; codigo: string; numero: number; item_compra: string | null; descricao: string
  quantidade: number; valor_unitario: number | null; valor_total: number
}

export type Relatorio =
  | { tipo: 'ne'; linhas: LinhaSiafi[]; ignoradas: number }
  | { tipo: 'saldos'; linhas: LinhaSaldo[]; ignoradas: number }
  | { tipo: 'itens'; linhas: LinhaItem[]; ignoradas: number; operacoes: number }

const chave = (s: unknown) =>
  String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '')

// Cabeçalhos aceitos (sem acento, maiúsculas, só letras/números) → campo
const COLUNAS: Record<string, keyof LinhaSiafi> = {
  UG: 'ug', NR: 'codigo', NE: 'codigo', NOTADEEMPENHO: 'codigo', TIPONE: 'tipo', DATAEMISSAO: 'emissao',
  VALORNE: 'valor', FAV: 'cnpj', FAVORECIDO: 'favorecido', OBS: 'obs', OBSERVACAO: 'obs',
  ENQUADRAMENTO: 'enquadramento', ND: 'nd', NATUREZADEDESPESA: 'nd', SITUACAO: 'situacao',
}

function paraData(v: unknown): string | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10)
  const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(String(v ?? ''))
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null
}

function paraNumero(v: unknown): number {
  if (typeof v === 'number') return v
  const s = String(v ?? '').trim()
  if (!s) return 0
  const n = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s)
  return Number.isFinite(n) ? n : 0
}

// Tabela HTML (o ".xls" do SIAFI/Tesouro Gerencial), com as células mescladas (rowspan) repetidas
async function lerHtml(arquivo: File): Promise<unknown[][]> {
  const doc = new DOMParser().parseFromString(await arquivo.text(), 'text/html')
  const grade: unknown[][] = []
  doc.querySelectorAll('tr').forEach((tr, i) => {
    grade[i] ??= []
    let col = 0
    tr.querySelectorAll('td, th').forEach(celula => {
      while (grade[i][col] !== undefined) col++
      const c = celula as HTMLTableCellElement
      const texto = (c.textContent ?? '').replace(/\s+/g, ' ').trim()
      for (let r = 0; r < Math.max(1, c.rowSpan); r++) {
        grade[i + r] ??= []
        for (let k = 0; k < Math.max(1, c.colSpan); k++) grade[i + r][col + k] = texto
      }
      col += Math.max(1, c.colSpan)
    })
  })
  return grade.filter(Boolean)
}

export async function lerRelatorio(arquivo: File): Promise<Relatorio> {
  const inicio = (await arquivo.slice(0, 512).text()).trimStart().toLowerCase()
  const dados = inicio.startsWith('<') ? await lerHtml(arquivo) : await readSheet(arquivo)
  // o cabeçalho é a primeira linha que tem a coluna do número da NE
  const iCab = dados.findIndex(r => r.some(c => ['NR', 'NE', 'NOTADEEMPENHO'].includes(chave(c))))
  if (iCab < 0) throw new Error('Não achei o cabeçalho (coluna "NR" ou "NE"). É um relatório do SIAFI?')
  const cab = dados[iCab].map(chave)
  const texto = (v: unknown) => (v === null || v === undefined || String(v).trim() === '' ? null : String(v).trim())
  const ugDe = (v: unknown) => String(v ?? '').trim().replace(/\.0$/, '')

  // itens das NEs: soma as operações de cada item (inclusão e reforço somam, anulação subtrai)
  if (cab.includes('NRITEM') && cab.includes('OPERACAO')) {
    const i = (nomes: string[]) => cab.findIndex(c => nomes.includes(c))
    const iUg = i(['UG']), iNe = i(['NE']), iNr = i(['NRITEM']), iOp = i(['OPERACAO']), iIt = i(['ITEM'])
    const iQ = i(['QUANTIDADE']), iVu = i(['VUNIT', 'VALORUNITARIO']), iVt = i(['VTOTAL', 'VALORTOTAL'])
    const itens = new Map<string, LinhaItem>()
    let ignoradas = 0, operacoes = 0
    for (const r of dados.slice(iCab + 1)) {
      const codigo = String(r[iNe] ?? '').trim().toUpperCase()
      const numero = Number(String(r[iNr] ?? '').trim())
      const op = chave(r[iOp])
      if (!/^\d{4}NE\d{6}$/.test(codigo) || !r[iUg] || !numero || !op) { ignoradas++; continue }
      operacoes++
      const ug = ugDe(r[iUg])
      const k = `${ug}|${codigo}|${numero}`
      const desc = String(r[iIt] ?? '').trim()
      const m = /^ITEM COMPRA:\s*(\d+)\s*-\s*(.*)$/i.exec(desc)
      const it = itens.get(k) ?? {
        ug, codigo, numero, item_compra: m?.[1] ?? null, descricao: (m?.[2] ?? desc).trim(),
        quantidade: 0, valor_unitario: null, valor_total: 0,
      }
      const sinal = op.startsWith('ANULA') ? -1 : 1
      it.quantidade += sinal * paraNumero(r[iQ])
      it.valor_total += sinal * paraNumero(r[iVt])
      if (op.startsWith('INCLUS') || it.valor_unitario === null) it.valor_unitario = paraNumero(r[iVu])
      itens.set(k, it)
    }
    const linhas = [...itens.values()].map(l => ({
      ...l, quantidade: Math.round(l.quantidade * 10000) / 10000, valor_total: Math.round(l.valor_total * 100) / 100,
    }))
    return { tipo: 'itens', linhas, ignoradas, operacoes }
  }

  // planilhão de saldos
  if (cab.includes('ALIQUIDAR') || cab.includes('PAGO')) {
    const i = (nomes: string[]) => cab.findIndex(c => nomes.includes(c))
    const iUg = i(['UG']), iNe = i(['NE', 'NR', 'NOTADEEMPENHO'])
    const iA = i(['ALIQUIDAR']), iE = i(['EMLIQUIDACAO']), iL = i(['LIQUIDADO', 'LIQUIDADOAPAGAR']), iP = i(['PAGO'])
    if (iUg < 0 || iA < 0 || iP < 0) throw new Error('O planilhão precisa das colunas UG, NE, A_LIQUIDAR e PAGO.')
    const linhas: LinhaSaldo[] = []
    let ignoradas = 0
    for (const r of dados.slice(iCab + 1)) {
      const codigo = String(r[iNe] ?? '').trim().toUpperCase()
      if (!/^\d{4}NE\d{6}$/.test(codigo) || !r[iUg]) { ignoradas++; continue }
      linhas.push({
        ug: ugDe(r[iUg]), codigo, a_liquidar: paraNumero(r[iA]), em_liquidacao: iE >= 0 ? paraNumero(r[iE]) : 0,
        liquidado: iL >= 0 ? paraNumero(r[iL]) : 0, pago: paraNumero(r[iP]),
      })
    }
    return { tipo: 'saldos', linhas, ignoradas }
  }

  const mapa = dados[iCab].map(c => COLUNAS[chave(c)])
  if (!mapa.includes('ug')) throw new Error('O relatório precisa ter a coluna "UG".')
  const linhas: LinhaSiafi[] = []
  let ignoradas = 0
  for (const r of dados.slice(iCab + 1)) {
    const d: Record<string, unknown> = {}
    mapa.forEach((campo, i) => { if (campo && d[campo] === undefined) d[campo] = r[i] })
    const codigo = String(d.codigo ?? '').trim().toUpperCase()
    if (!/^\d{4}NE\d{6}$/.test(codigo) || !d.ug) { ignoradas++; continue }
    linhas.push({
      ug: ugDe(d.ug), codigo, tipo: texto(d.tipo), emissao: paraData(d.emissao), valor: paraNumero(d.valor),
      cnpj: texto(d.cnpj), favorecido: texto(d.favorecido), obs: texto(d.obs), enquadramento: texto(d.enquadramento),
      nd: texto(d.nd)?.replace(/\.0$/, '') ?? null, situacao: texto(d.situacao),
    })
  }
  return { tipo: 'ne', linhas, ignoradas }
}

// Lotes de até ~400 linhas sem separar um mesmo número de NE (as duas UGs e todas as linhas
// da mesma NE vão juntas: no planilhão o banco soma as linhas de cada NE)
export function emLotes<T extends { ug: string; codigo: string }>(linhas: T[], tamanho = 400): T[][] {
  const ord = [...linhas].sort((a, b) => a.codigo.localeCompare(b.codigo) || a.ug.localeCompare(b.ug))
  const lotes: T[][] = []
  let lote: T[] = []
  ord.forEach((l, i) => {
    lote.push(l)
    if (lote.length >= tamanho && ord[i + 1]?.codigo !== l.codigo) {
      lotes.push(lote)
      lote = []
    }
  })
  if (lote.length) lotes.push(lote)
  return lotes
}
