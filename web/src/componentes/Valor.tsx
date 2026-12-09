import type { TipoValor } from '../modulos/tipos'
import { data, moeda, numero, SITUACOES } from '../lib/formato'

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
    case 'data':
      return <>{data(v)}</>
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
