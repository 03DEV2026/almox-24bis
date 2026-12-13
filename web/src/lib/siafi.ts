// Leitura do relatório "Nota de Empenho" do SIAFI (.xlsx) e envio em lotes para o banco.
import { readSheet } from 'read-excel-file/browser'

export type LinhaSiafi = {
  ug: string; codigo: string; tipo: string | null; emissao: string | null; valor: number
  cnpj: string | null; favorecido: string | null; obs: string | null; enquadramento: string | null
  nd: string | null; situacao: string | null
}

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

export async function lerRelatorio(arquivo: File): Promise<{ linhas: LinhaSiafi[]; ignoradas: number }> {
  const dados = await readSheet(arquivo)
  // o cabeçalho é a primeira linha que tem a coluna do número da NE
  const iCab = dados.findIndex(r => r.some(c => ['NR', 'NE', 'NOTADEEMPENHO'].includes(chave(c))))
  if (iCab < 0) throw new Error('Não achei o cabeçalho (coluna "NR"). É o relatório "Nota de Empenho" do SIAFI?')
  const mapa = dados[iCab].map(c => COLUNAS[chave(c)])
  if (!mapa.includes('ug')) throw new Error('O relatório precisa ter a coluna "UG".')

  const linhas: LinhaSiafi[] = []
  let ignoradas = 0
  for (const r of dados.slice(iCab + 1)) {
    const d: Record<string, unknown> = {}
    mapa.forEach((campo, i) => { if (campo && d[campo] === undefined) d[campo] = r[i] })
    const codigo = String(d.codigo ?? '').trim().toUpperCase()
    if (!/^\d{4}NE\d{6}$/.test(codigo) || !d.ug) { ignoradas++; continue }
    const texto = (v: unknown) => (v === null || v === undefined || String(v).trim() === '' ? null : String(v).trim())
    linhas.push({
      ug: String(d.ug).replace(/\.0$/, ''), codigo, tipo: texto(d.tipo), emissao: paraData(d.emissao), valor: paraNumero(d.valor),
      cnpj: texto(d.cnpj), favorecido: texto(d.favorecido), obs: texto(d.obs), enquadramento: texto(d.enquadramento),
      nd: texto(d.nd)?.replace(/\.0$/, '') ?? null, situacao: texto(d.situacao),
    })
  }
  return { linhas, ignoradas }
}

// Lotes de até ~400 linhas sem separar um mesmo número de NE (as duas UGs vão juntas)
export function emLotes(linhas: LinhaSiafi[], tamanho = 400): LinhaSiafi[][] {
  const ord = [...linhas].sort((a, b) => a.codigo.localeCompare(b.codigo) || a.ug.localeCompare(b.ug))
  const lotes: LinhaSiafi[][] = []
  let lote: LinhaSiafi[] = []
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
