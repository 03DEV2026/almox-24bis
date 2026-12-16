import type { LucideIcon } from 'lucide-react'

// Molde padrão de todos os módulos: a lista, a ficha e o formulário
// são montados a partir desta configuração. Para mudar um módulo, mude a config.

export type TipoValor = 'texto' | 'moeda' | 'data' | 'mes' | 'numero' | 'dias' | 'etapa' | 'situacao' | 'sim_nao'

export type Coluna = {
  campo: string
  titulo: string
  tipo?: TipoValor
  filtro?: 'lista' | 'nenhum' // lista: o filtro do cabeçalho oferece os valores existentes
  ordenarPor?: string // campo usado na ordenação (ex.: etapa_ordem para a coluna Etapa)
  largura?: number // largura inicial em px
  dica?: string // campo cujo valor aparece ao passar o mouse na célula (ex.: próximo passo)
  soFicha?: boolean // só aparece na ficha, não na lista
  soLista?: boolean // só aparece na lista (a ficha mostra de outro jeito)
  corPor?: string // campo que define a cor da célula (falta · exame · ok)
  vazioQuando?: { campo: string; valores: string[] } // célula em branco quando outro campo tem um destes valores
  editavel?: boolean // editável direto na lista de vínculo (ver Vinculo.tabelaEdicao)
}

export type Campo = {
  campo: string
  titulo: string
  tipo: 'texto' | 'textarea' | 'moeda' | 'numero' | 'data' | 'opcoes' | 'ref' | 'sim_nao'
  opcoes?: { valor: string; rotulo: string }[]
  ref?: { tabela: string; rotulo: string; extra?: string; filtro?: Record<string, unknown> } // extra: 2ª coluna no rótulo (ex.: UG)
  obrigatorio?: boolean
  ajuda?: string
}

export type Vinculo = {
  titulo: string
  modulo: string // chave do módulo de destino (para abrir a ficha)
  visao: string
  campoFk: string // coluna na visão que aponta para o registro atual
  colunas: Coluna[]
  novo?: { campoFk: string } // botão "+ novo" já ligado ao registro atual
  ordem?: { campo: string; asc?: boolean } // padrão: mais recentes primeiro
  semFicha?: boolean // linhas não abrem outra ficha (ex.: itens da NE)
  tabelaEdicao?: string // tabela base onde gravar as colunas editáveis (por id)
}

export type FiltroRapido = {
  rotulo: string
  aplicar: Record<string, unknown> // igualdades (campo = valor); valor null → "é nulo"
  situacoes?: string[]
}

export type Modulo = {
  linhaClasse?: { campo: string; classes: Record<string, string> } // classe da linha conforme um campo (ex.: entregue → verde)
  chave: string // rota: /empenhos
  titulo: string
  singular: string
  grupo: string
  icone: LucideIcon // ícone no menu lateral
  sigla?: string // código do documento, mostrado à direita no menu (NE, NF, DIEx…)
  tabela: string // tabela base (gravação)
  visao: string // visão de leitura
  etapas?: string // módulo no catálogo de etapas (geralmente = tabela)
  colunas: Coluna[]
  colunasCompletas?: boolean // a lista usa só estas colunas (sem acrescentar código/etapa/situação/prazo)
  campos: Campo[]
  buscaEm: string[]
  ordem?: { campo: string; asc?: boolean }
  filtroFixo?: Record<string, unknown>
  filtrosRapidos?: FiltroRapido[]
  rapidoPadrao?: number // filtro rápido já ligado ao abrir o módulo
  vinculos?: Vinculo[]
  somenteLeitura?: boolean
  semCodigo?: boolean // cadastros não têm código legível
  codigoDigitado?: boolean // NE e NC: o código é o número do SIAFI, digitado
  descricao?: string // frase curta no topo da lista
}
