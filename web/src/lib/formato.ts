const moedaFmt = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const numeroFmt = new Intl.NumberFormat('pt-BR')

export const moeda = (v: unknown) => (v === null || v === undefined || v === '' ? '' : moedaFmt.format(Number(v)))
export const numero = (v: unknown) => (v === null || v === undefined || v === '' ? '' : numeroFmt.format(Number(v)))

// Datas do banco chegam como 'AAAA-MM-DD' (date) ou ISO (timestamptz)
export function data(v: unknown): string {
  if (!v) return ''
  const s = String(v)
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s)
  if (!m) return s
  if (s.length > 10) {
    const d = new Date(s)
    return d.toLocaleString('pt-BR', { timeZone: 'America/Fortaleza', dateStyle: 'short', timeStyle: 'short' })
  }
  return `${m[3]}/${m[2]}/${m[1]}`
}

export const hojeISO = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Fortaleza' })

export const SITUACOES: Record<string, { nome: string; classe: string }> = {
  atrasado: { nome: 'Atrasado', classe: 'vermelho' },
  atencao: { nome: 'Atenção', classe: 'amarelo' },
  no_prazo: { nome: 'No prazo', classe: 'azul' },
  sem_prazo: { nome: 'Sem prazo', classe: 'cinza' },
  concluido: { nome: 'Concluído', classe: 'verde' },
  cancelado: { nome: 'Cancelado', classe: 'vermelho-claro' },
}

export function paraCSV(linhas: Record<string, unknown>[], colunas: { campo: string; titulo: string }[]): string {
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v)
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const cab = colunas.map(c => esc(c.titulo)).join(';')
  const corpo = linhas.map(l => colunas.map(c => esc(l[c.campo])).join(';')).join('\n')
  return '﻿' + cab + '\n' + corpo // BOM para o Excel abrir com acentos
}

export function baixar(nome: string, conteudo: string, tipo = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([conteudo], { type: tipo }))
  const a = document.createElement('a')
  a.href = url
  a.download = nome
  a.click()
  URL.revokeObjectURL(url)
}

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
/** "2026-03-01" → "mar/2026" */
export function mes(v: unknown): string {
  const m = /^(\d{4})-(\d{2})/.exec(String(v ?? ''))
  return m ? `${MESES[Number(m[2]) - 1]}/${m[1]}` : ''
}
/** valor curto para células apertadas: 23.391 */
export function moedaCurta(v: unknown): string {
  const n = Number(v)
  if (v === null || v === undefined || Number.isNaN(n)) return ''
  return n.toLocaleString('pt-BR', { maximumFractionDigits: n < 100 ? 2 : 0, minimumFractionDigits: n < 100 ? 2 : 0 })
}
