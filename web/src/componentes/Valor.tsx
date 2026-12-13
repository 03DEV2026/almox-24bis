import type { TipoValor } from '../modulos/tipos'
import { data, mes, moeda, numero, SITUACOES } from '../lib/formato'

export function Situacao({ valor }: { valor?: string | null }) {
  if (!valor) return null
  const s = SITUACOES[valor] ?? { nome: valor, classe: 'cinza' }
  return <span className={`selo ${s.classe}`}>{s.nome}</span>
}

export function EtapaSelo({ nome }: { nome?: string | null }) {
  if (!nome) return null
  return <span className="selo etapa">{nome}</span>
}

export function Valor({ tipo, v }: { tipo?: TipoValor; v: unknown }) {
  switch (tipo) {
    case 'moeda':
      return <span className="num">{moeda(v)}</span>
    case 'numero':
      return <span className="num">{numero(v)}</span>
    case 'dias': {
      if (v === null || v === undefined || v === '') return null
      const n = Number(v)
      return <span className={`num dias ${n < 0 ? 'atrasado' : n <= 3 ? 'perto' : 'folga'}`} title={n < 0 ? `${-n} dia(s) de atraso` : `${n} dia(s) para o prazo`}>{numero(n)}</span>
    }
    case 'data':
      return <>{data(v)}</>
    case 'mes':
      return <>{mes(v)}</>
    case 'situacao':
      return <Situacao valor={v as string} />
    case 'etapa':
      return <EtapaSelo nome={v as string} />
    case 'sim_nao':
      return <>{v === true ? 'Sim' : v === false ? 'Não' : ''}</>
    default:
      return <>{v === null || v === undefined ? '' : String(v)}</>
  }
}
