import {
  Archive, ArrowRightLeft, Boxes, Building2, ClipboardCheck, ClipboardList, FileSignature, FileText, Landmark,
  Package, PackageOpen, Receipt, Repeat, Shield, ShoppingCart, Tags, Truck, Users, Wallet, Zap,
} from 'lucide-react'
import type { Campo, Coluna, Modulo, Vinculo } from './tipos'

// ---- referências usadas em vários formulários ----
const REF = {
  fornecedor: { tabela: 'fornecedor', rotulo: 'nome', filtro: { ativo: true } },
  secao: { tabela: 'secao', rotulo: 'sigla' },
  empenho: { tabela: 'empenho', rotulo: 'codigo', extra: 'ug' },
  empenhoEpc: { tabela: 'empenho', rotulo: 'codigo', extra: 'ug', filtro: { epc: true } },
  credito: { tabela: 'credito', rotulo: 'codigo' },
  contrato: { tabela: 'contrato', rotulo: 'codigo' },
  requisicao: { tabela: 'requisicao', rotulo: 'codigo' },
  entrega: { tabela: 'entrega', rotulo: 'codigo' },
  guia: { tabela: 'guia_fornecimento', rotulo: 'codigo' },
  bem: { tabela: 'bem', rotulo: 'codigo' },
  fatura: { tabela: 'fatura', rotulo: 'codigo' },
  uc: { tabela: 'unidade_consumidora', rotulo: 'descricao' },
}

const obs: Campo = { campo: 'observacao', titulo: 'Observação', tipo: 'textarea' }

// ---- Empenhos (usado também em Restos a pagar) ----
const colunasEmpenho: Coluna[] = [
  { campo: 'emitido_em', titulo: 'Data de Emissão', tipo: 'data', largura: 96 },
  { campo: 'ug', titulo: 'UG', filtro: 'lista', largura: 72 },
  { campo: 'codigo', titulo: 'Nº do Empenho', largura: 120 },
  { campo: 'nd', titulo: 'ND', filtro: 'lista', largura: 72 },
  { campo: 'fornecedor', titulo: 'Fornecedor', largura: 240 },
  { campo: 'secao', titulo: 'Setor Responsável', filtro: 'lista', largura: 104 },
  { campo: 'corresponsavel', titulo: 'Corresponsável', filtro: 'lista', largura: 104 },
  { campo: 'entrega_status', titulo: 'Entrega', filtro: 'lista', ordenarPor: 'etapa_ordem', largura: 100, dica: 'aguardando' },
  { campo: 'recebimento', titulo: 'Recebimento', filtro: 'lista', largura: 140, dica: 'aguardando', corPor: 'recebimento_cor' },
  { campo: 'financeiro', titulo: 'Financeiro', filtro: 'lista', largura: 104, dica: 'aguardando' },
  { campo: 'enquadramento', titulo: 'Enquadramento', soFicha: true },
  { campo: 'etapa_nome', titulo: 'Etapa (interna)', soFicha: true },
  { campo: 'contrato', titulo: 'Contrato', soFicha: true },
  { campo: 'situacao', titulo: 'Situação', tipo: 'situacao', largura: 96 },
  { campo: 'entrega_prazo', titulo: 'Prazo de Entrega', tipo: 'data', largura: 96, vazioQuando: { campo: 'entrega_status', valores: ['Entregue'] } },
  { campo: 'dias', titulo: 'Dias', tipo: 'dias', largura: 70, dica: 'aguardando', vazioQuando: { campo: 'entrega_status', valores: ['Entregue'] } },
]
const camposEmpenho: Campo[] = [
  { campo: 'codigo', titulo: 'Número da NE', tipo: 'texto', obrigatorio: true, ajuda: 'Como no SIAFI: 2026NE001104' },
  { campo: 'fornecedor_id', titulo: 'Fornecedor', tipo: 'ref', ref: REF.fornecedor },
  { campo: 'descricao', titulo: 'Material/serviço', tipo: 'texto' },
  { campo: 'secao_id', titulo: 'Setor responsável', tipo: 'ref', ref: REF.secao, ajuda: 'Em branco: o sistema lê o setor da requisição escrita na NE' },
  { campo: 'valor', titulo: 'Valor da NE', tipo: 'moeda', obrigatorio: true },
  { campo: 'nd', titulo: 'ND', tipo: 'texto' },
  { campo: 'pi', titulo: 'PI', tipo: 'texto' },
  { campo: 'nup', titulo: 'NUP', tipo: 'texto' },
  { campo: 'emitido_em', titulo: 'Emissão', tipo: 'data' },
  { campo: 'enviado_em', titulo: 'Enviada ao fornecedor em', tipo: 'data' },
  { campo: 'prazo_entrega', titulo: 'Prazo de entrega', tipo: 'data', ajuda: 'Em branco: 30 dias após a emissão da NE. Preencha só se houver outra previsão.' },
  { campo: 'requisicao_id', titulo: 'Requisição', tipo: 'ref', ref: REF.requisicao },
  { campo: 'contrato_id', titulo: 'Contrato', tipo: 'ref', ref: REF.contrato },
  { campo: 'epc', titulo: 'Empenho de proteção de crédito (EPC)', tipo: 'sim_nao' },
  { campo: 'restos_a_pagar', titulo: 'Inscrito em restos a pagar', tipo: 'sim_nao' },
  { campo: 'controle_almox', titulo: 'Acompanhado pelo almox', tipo: 'sim_nao', ajuda: 'Não = empenho de outra seção, só registrado. Material permanente (4490.52) é sempre Sim: o ALMOX é corresponsável (também nos empenhos do PO)' },
  {
    campo: 'tipo_ne', titulo: 'Tipo de NE', tipo: 'opcoes', opcoes: [
      { valor: 'ORDINARIO', rotulo: 'Ordinário' }, { valor: 'ESTIMATIVO', rotulo: 'Estimativo' }, { valor: 'GLOBAL', rotulo: 'Global' },
    ],
  },
  { campo: 'enquadramento', titulo: 'Enquadramento (SIAFI)', tipo: 'texto' },
  { campo: 'nc', titulo: 'Nota de crédito (SIAFI)', tipo: 'texto' },
  { campo: 'siafi_situacao', titulo: 'Situação no SIAFI', tipo: 'texto' },
  { campo: 'siafi_em', titulo: 'Atualizado pelo SIAFI em', tipo: 'data' },
  { campo: 'siafi_a_liquidar', titulo: 'A liquidar (SIAFI)', tipo: 'moeda', ajuda: 'Vem do planilhão do SIAFI (Importar SIAFI)' },
  { campo: 'siafi_em_liquidacao', titulo: 'Em liquidação (SIAFI)', tipo: 'moeda', ajuda: 'Vem do planilhão do SIAFI' },
  { campo: 'siafi_liquidado', titulo: 'Liquidado total (SIAFI)', tipo: 'moeda', ajuda: 'Liquidado a pagar + pago' },
  { campo: 'siafi_pago', titulo: 'Pago (SIAFI)', tipo: 'moeda', ajuda: 'Vem do planilhão do SIAFI' },
  { campo: 'siafi_saldos_em', titulo: 'Saldos do SIAFI em', tipo: 'data' },
  { campo: 'siafi_descricao', titulo: 'Descrição no SIAFI', tipo: 'textarea' },
  { campo: 'ug', titulo: 'UG', tipo: 'texto' },
  obs,
]
const colunasItens: Coluna[] = [
  { campo: 'numero', titulo: 'Nº' }, { campo: 'descricao', titulo: 'Item' }, { campo: 'tipo', titulo: 'Tipo' },
  { campo: 'quantidade', titulo: 'Qtd', tipo: 'numero' }, { campo: 'valor_unitario', titulo: 'V. unit.', tipo: 'moeda' },
  { campo: 'valor_total', titulo: 'V. total', tipo: 'moeda' },
  { campo: 'quantidade_entregue', titulo: 'Recebido', tipo: 'numero', editavel: true },
]
const itensDaNe = (visao: string, campoFk: string): Vinculo => ({
  titulo: 'Itens da NE', modulo: 'empenhos', visao, campoFk, ordem: { campo: 'numero' }, semFicha: true, colunas: colunasItens,
  tabelaEdicao: 'empenho_item',
})

const vinculosEmpenho: Modulo['vinculos'] = [
  itensDaNe('v_empenho_item', 'empenho_id'),
  {
    titulo: 'Entregas (NFs)', modulo: 'entregas', visao: 'v_entrega', campoFk: 'empenho_id', novo: { campoFk: 'empenho_id' },
    colunas: [{ campo: 'codigo', titulo: 'Código' }, { campo: 'nf', titulo: 'NF' }, { campo: 'valor', titulo: 'Valor', tipo: 'moeda' }, { campo: 'etapa_nome', titulo: 'Etapa', tipo: 'etapa' }, { campo: 'situacao', titulo: 'Situação', tipo: 'situacao' }],
  },
  {
    titulo: 'Faturas (contrato)', modulo: 'faturas', visao: 'v_fatura', campoFk: 'empenho_id', ordem: { campo: 'competencia' },
    colunas: [{ campo: 'unidade_consumidora', titulo: 'UC' }, { campo: 'competencia', titulo: 'Mês', tipo: 'mes' },
      { campo: 'numero', titulo: 'Nº' }, { campo: 'valor', titulo: 'Valor', tipo: 'moeda' }, { campo: 'etapa_nome', titulo: 'Etapa', tipo: 'etapa' }],
  },
  {
    titulo: 'Bens permanentes', modulo: 'carga', visao: 'v_bem', campoFk: 'empenho_id',
    colunas: [{ campo: 'codigo', titulo: 'Código' }, { campo: 'bem_nome', titulo: 'Bem' }, { campo: 'quantidade', titulo: 'Qtd', tipo: 'numero' }, { campo: 'trem', titulo: 'TREM' }, { campo: 'destino', titulo: 'Destino' }, { campo: 'etapa_nome', titulo: 'Etapa', tipo: 'etapa' }],
  },
  {
    titulo: 'Plano EPC (reempenho)', modulo: 'epc', visao: 'v_epc', campoFk: 'empenho_origem_id', novo: { campoFk: 'empenho_origem_id' },
    colunas: [{ campo: 'item', titulo: 'Item' }, { campo: 'quantidade', titulo: 'Qtd', tipo: 'numero' }, { campo: 'valor_total', titulo: 'Total', tipo: 'moeda' }, { campo: 'etapa_nome', titulo: 'Etapa', tipo: 'etapa' }],
  },
  {
    titulo: 'Faturas', modulo: 'faturas', visao: 'v_fatura', campoFk: 'empenho_id',
    colunas: [{ campo: 'codigo', titulo: 'Código' }, { campo: 'numero', titulo: 'Nº' }, { campo: 'valor', titulo: 'Valor', tipo: 'moeda' }, { campo: 'etapa_nome', titulo: 'Etapa', tipo: 'etapa' }],
  },
]

export const MODULOS: Modulo[] = [
  // =================== ORÇAMENTO ===================
  {
    chave: 'creditos', icone: Wallet, titulo: 'Notas de crédito', singular: 'Nota de crédito', grupo: 'Orçamento', sigla: 'NC',
    tabela: 'credito', visao: 'v_credito', codigoDigitado: true,
    descricao: 'Notas de crédito recebidas, quanto já foi empenhado e o saldo.',
    colunas: [
      { campo: 'orgao', titulo: 'Órgão' }, { campo: 'nd', titulo: 'ND' }, { campo: 'pi', titulo: 'PI' },
      { campo: 'valor_recebido', titulo: 'Recebido', tipo: 'moeda' }, { campo: 'empenhado', titulo: 'Empenhado', tipo: 'moeda' },
      { campo: 'saldo', titulo: 'Saldo', tipo: 'moeda' },
    ],
    campos: [
      { campo: 'codigo', titulo: 'Número da NC', tipo: 'texto', obrigatorio: true, ajuda: 'Como no SIAFI: 2026NC022872' },
      { campo: 'orgao', titulo: 'Órgão', tipo: 'texto' }, { campo: 'nd', titulo: 'ND', tipo: 'texto' }, { campo: 'pi', titulo: 'PI', tipo: 'texto' },
      { campo: 'finalidade', titulo: 'Finalidade', tipo: 'texto' },
      { campo: 'valor_recebido', titulo: 'Valor recebido', tipo: 'moeda' }, { campo: 'valor_anulado', titulo: 'Valor anulado/recolhido', tipo: 'moeda' },
      { campo: 'recebido_em', titulo: 'Recebida em', tipo: 'data' }, obs,
    ],
    buscaEm: ['codigo', 'orgao', 'pi', 'finalidade'],
  },
  {
    chave: 'empenhos', icone: FileText, titulo: 'Empenhos', singular: 'Empenho', grupo: 'Orçamento', sigla: 'NE',
    tabela: 'empenho', visao: 'v_empenho', codigoDigitado: true,
    linhaClasse: { campo: 'entrega_status', classes: { Entregue: 'linha-entregue' } },
    descricao: 'Em acompanhamento: só empenhos com saldo a liquidar no SIAFI. Dias = prazo do passo pendente (passe o mouse para ver qual). Permanente recebido exige TREM.',
    colunas: colunasEmpenho, colunasCompletas: true, campos: camposEmpenho, vinculos: vinculosEmpenho,
    buscaEm: ['codigo', 'ug', 'fornecedor', 'secao', 'nd', 'enquadramento', 'descricao', 'pi', 'nup', 'nc', 'siafi_descricao'],
    ordem: { campo: 'emitido_em', asc: false },
    filtrosRapidos: [
      { rotulo: 'Em acompanhamento', aplicar: { controle_almox: true, acompanhar: true } },
      { rotulo: 'Outras seções', aplicar: { controle_almox: false } },
      { rotulo: 'Não enviadas', aplicar: { etapa: 'emitida', controle_almox: true, acompanhar: true } },
      { rotulo: 'Sem entrega', aplicar: { etapa: 'enviada', controle_almox: true } },
      { rotulo: 'Entrega parcial', aplicar: { etapa: 'entrega_parcial', controle_almox: true } },
      { rotulo: 'Em liquidação', aplicar: { etapa: 'em_liquidacao', controle_almox: true } },
      { rotulo: 'Aguardando pagamento', aplicar: { etapa: 'liquidada', controle_almox: true } },
      { rotulo: 'Finalizados (pagos)', aplicar: { etapa: 'paga', controle_almox: true } },
      { rotulo: 'Todos do almox', aplicar: { controle_almox: true } },
      { rotulo: 'EPC', aplicar: { epc: true } },
      { rotulo: 'Canceladas no SIAFI', aplicar: { siafi_situacao: 'CANCELADA' } },
    ],
    rapidoPadrao: 0,
  },
  {
    chave: 'epc', icone: Repeat, titulo: 'Plano EPC', singular: 'Item do plano EPC', grupo: 'Orçamento', sigla: 'EPC',
    tabela: 'epc_destino', visao: 'v_epc', etapas: 'epc_destino',
    descricao: 'Empenhos de proteção de crédito: de qual NE sai o recurso e em que item será reempenhado.',
    colunas: [
      { campo: 'ne_origem', titulo: 'NE de origem' }, { campo: 'ne_origem_fornecedor', titulo: 'Fornecedor' },
      { campo: 'item', titulo: 'Item' }, { campo: 'quantidade', titulo: 'Qtd', tipo: 'numero' },
      { campo: 'valor_total', titulo: 'Total', tipo: 'moeda' }, { campo: 'finalidade', titulo: 'Finalidade' },
      { campo: 'ne_nova', titulo: 'NE nova' },
    ],
    campos: [
      { campo: 'empenho_origem_id', titulo: 'NE de origem (EPC)', tipo: 'ref', ref: REF.empenhoEpc, obrigatorio: true },
      { campo: 'item', titulo: 'Item a reempenhar', tipo: 'texto', obrigatorio: true },
      { campo: 'quantidade', titulo: 'Quantidade', tipo: 'numero' },
      { campo: 'valor_unitario', titulo: 'Valor unitário', tipo: 'moeda' },
      { campo: 'finalidade', titulo: 'Finalidade/destino', tipo: 'texto' },
      { campo: 'empenho_novo_id', titulo: 'NE nova (após reempenho)', tipo: 'ref', ref: REF.empenho }, obs,
    ],
    buscaEm: ['ne_origem', 'item', 'finalidade', 'ne_origem_fornecedor'],
  },
  {
    chave: 'restos', icone: Archive, titulo: 'Restos a pagar', singular: 'Empenho em RP', grupo: 'Orçamento', sigla: 'RP',
    tabela: 'empenho', visao: 'v_empenho', etapas: 'empenho', codigoDigitado: true,
    filtroFixo: { restos_a_pagar: true },
    descricao: 'Empenhos inscritos em restos a pagar (marcados na NE).',
    colunas: colunasEmpenho, colunasCompletas: true, campos: camposEmpenho, vinculos: vinculosEmpenho,
    buscaEm: ['codigo', 'fornecedor', 'descricao'],
  },

  // =================== AQUISIÇÃO ===================
  {
    chave: 'requisicoes', icone: ClipboardList, titulo: 'Requisições', singular: 'Requisição', grupo: 'Aquisição', sigla: 'REQ',
    tabela: 'requisicao', visao: 'v_requisicao',
    descricao: 'Da requisição até o empenho: assinaturas do Fisc Adm e do OD, SALC e correções.',
    colunas: [
      { campo: 'descricao', titulo: 'Descrição' }, { campo: 'secao', titulo: 'Seção/SU' },
      { campo: 'fornecedor', titulo: 'Fornecedor' }, { campo: 'valor_estimado', titulo: 'Valor', tipo: 'moeda' },
      { campo: 'ass_fisc_adm_em', titulo: 'Ass. Fisc Adm', tipo: 'data' }, { campo: 'ass_od_em', titulo: 'Ass. OD', tipo: 'data' },
    ],
    campos: [
      { campo: 'descricao', titulo: 'Descrição', tipo: 'texto', obrigatorio: true },
      { campo: 'secao_id', titulo: 'Para (seção/SU)', tipo: 'ref', ref: REF.secao },
      {
        campo: 'metodo_compra', titulo: 'Método de compra', tipo: 'opcoes', opcoes: [
          { valor: 'licitacao_propria', rotulo: 'Licitação própria' }, { valor: 'participante', rotulo: 'Participante' },
          { valor: 'carona', rotulo: 'Carona' }, { valor: 'dispensa', rotulo: 'Dispensa' }, { valor: 'outro', rotulo: 'Outro' },
        ],
      },
      { campo: 'pregao', titulo: 'Pregão/ata', tipo: 'texto' },
      { campo: 'nd', titulo: 'ND', tipo: 'texto' }, { campo: 'pi', titulo: 'PI', tipo: 'texto' },
      { campo: 'credito_id', titulo: 'Nota de crédito', tipo: 'ref', ref: REF.credito },
      { campo: 'fornecedor_id', titulo: 'Fornecedor', tipo: 'ref', ref: REF.fornecedor },
      { campo: 'valor_estimado', titulo: 'Valor estimado', tipo: 'moeda' },
      { campo: 'ass_fisc_adm_em', titulo: 'Assinada pelo Fisc Adm em', tipo: 'data' },
      { campo: 'ass_od_em', titulo: 'Assinada pelo OD em', tipo: 'data' },
      { campo: 'salc_em', titulo: 'Entregue na SALC em', tipo: 'data' }, obs,
    ],
    vinculos: [{
      titulo: 'Empenhos', modulo: 'empenhos', visao: 'v_empenho', campoFk: 'requisicao_id',
      colunas: [{ campo: 'codigo', titulo: 'NE' }, { campo: 'valor', titulo: 'Valor', tipo: 'moeda' }, { campo: 'etapa_nome', titulo: 'Etapa', tipo: 'etapa' }],
    }],
    buscaEm: ['codigo', 'descricao', 'pregao', 'fornecedor'],
    filtrosRapidos: [
      { rotulo: 'Assinatura do Fisc Adm', aplicar: { etapa: 'ass_fisc_adm' } },
      { rotulo: 'Assinatura do OD', aplicar: { etapa: 'ass_od' } },
      { rotulo: 'Na SALC', aplicar: { etapa: 'na_salc' } },
      { rotulo: 'Em correção', aplicar: { etapa: 'em_correcao' } },
    ],
  },

  // =================== RECEBIMENTO ===================
  {
    chave: 'entregas', icone: Truck, titulo: 'Entregas', singular: 'Entrega', grupo: 'Recebimento', sigla: 'NF',
    tabela: 'entrega', visao: 'v_entrega',
    descricao: 'Cada NF recebida: conferência, Siscofis, espelho ao Fisc Adm, TREM, assinatura do OD e Tesouraria.',
    colunas: [
      { campo: 'ne', titulo: 'NE' }, { campo: 'fornecedor', titulo: 'Fornecedor' }, { campo: 'nf', titulo: 'NF' },
      { campo: 'valor', titulo: 'Valor', tipo: 'moeda' }, { campo: 'trem', titulo: 'TREM' },
    ],
    campos: [
      { campo: 'empenho_id', titulo: 'Empenho (NE)', tipo: 'ref', ref: REF.empenho, obrigatorio: true },
      { campo: 'nf', titulo: 'Nº da NF', tipo: 'texto' }, { campo: 'nf_em', titulo: 'Data da NF', tipo: 'data' },
      { campo: 'valor', titulo: 'Valor da NF', tipo: 'moeda', obrigatorio: true },
      { campo: 'material', titulo: 'Material', tipo: 'texto' }, { campo: 'nup', titulo: 'NUP', tipo: 'texto' },
      { campo: 'conferido_em', titulo: 'Conferida em', tipo: 'data' },
      { campo: 'siscofis_em', titulo: 'Cadastrada no Siscofis em', tipo: 'data' },
      { campo: 'espelho_fisc_adm_em', titulo: 'Espelho ao Fisc Adm em', tipo: 'data' },
      { campo: 'nf_assinada_od_em', titulo: 'NF assinada pelo OD em', tipo: 'data' },
      { campo: 'tesouraria_em', titulo: 'Enviada à Tesouraria em', tipo: 'data' }, obs,
    ],
    vinculos: [
      itensDaNe('v_entrega_item', 'entrega_id'),
      {
        titulo: 'TREM', modulo: 'trem', visao: 'v_trem', campoFk: 'entrega_id', novo: { campoFk: 'entrega_id' },
        colunas: [{ campo: 'codigo', titulo: 'TREM' }, { campo: 'presidente', titulo: 'Presidente' }, { campo: 'prazo', titulo: 'Prazo', tipo: 'data' }, { campo: 'etapa_nome', titulo: 'Etapa', tipo: 'etapa' }],
      },
      {
        titulo: 'Bens permanentes', modulo: 'carga', visao: 'v_bem', campoFk: 'entrega_id', novo: { campoFk: 'entrega_id' },
        colunas: [{ campo: 'codigo', titulo: 'Código' }, { campo: 'bem_nome', titulo: 'Bem' }, { campo: 'quantidade', titulo: 'Qtd', tipo: 'numero' }, { campo: 'etapa_nome', titulo: 'Etapa', tipo: 'etapa' }],
      },
      {
        titulo: 'Liquidação', modulo: 'liquidacao', visao: 'v_liquidacao', campoFk: 'entrega_id',
        colunas: [{ campo: 'codigo', titulo: 'Código' }, { campo: 'valor', titulo: 'Valor', tipo: 'moeda' }, { campo: 'etapa_nome', titulo: 'Etapa', tipo: 'etapa' }],
      },
    ],
    buscaEm: ['codigo', 'ne', 'nf', 'fornecedor', 'itens', 'nup'],
    filtrosRapidos: [
      { rotulo: 'Aguardando TREM', aplicar: { etapa: 'aguardando_trem' } },
      { rotulo: 'Para assinatura do OD', aplicar: { etapa: 'trem_concluido' } },
      { rotulo: 'Para a Tesouraria', aplicar: { etapa: 'nf_assinada_od' } },
      { rotulo: 'Com pendência', aplicar: { etapa: 'com_pendencia' } },
    ],
  },
  {
    chave: 'trem', icone: ClipboardCheck, titulo: 'TREMs', singular: 'TREM', grupo: 'Recebimento', sigla: 'TREM',
    tabela: 'trem', visao: 'v_trem',
    descricao: 'Termos de Recebimento e Exame de Material: comissão (1 oficial e 2 sargentos), prazo e rodízio.',
    colunas: [
      { campo: 'documento', titulo: 'NF/guia' },
      { campo: 'presidente', titulo: 'Presidente' }, { campo: 'membros', titulo: 'Membros' },
      { campo: 'nomeado_em', titulo: 'Nomeado em', tipo: 'data' },
    ],
    campos: [
      { campo: 'numero', titulo: 'Nº do TREM', tipo: 'numero', ajuda: 'Vazio = próximo número' },
      { campo: 'entrega_id', titulo: 'Entrega (NF)', tipo: 'ref', ref: REF.entrega },
      { campo: 'guia_id', titulo: 'Guia de fornecimento', tipo: 'ref', ref: REF.guia },
      { campo: 'documento', titulo: 'NF/guia (texto)', tipo: 'texto' },
      { campo: 'material', titulo: 'Material (texto livre)', tipo: 'texto', ajuda: 'Os itens vêm da NE da entrega; use só para guia ou material sem NE' },
      { campo: 'nomeado_em', titulo: 'Nomeado em', tipo: 'data', obrigatorio: true },
      { campo: 'concluido_em', titulo: 'Concluído em', tipo: 'data' },
      {
        campo: 'resultado', titulo: 'Resultado', tipo: 'opcoes', opcoes: [
          { valor: 'aprovado', rotulo: 'Aprovado' }, { valor: 'aprovado_com_ressalva', rotulo: 'Aprovado com ressalva' },
          { valor: 'reprovado', rotulo: 'Reprovado' },
        ],
      }, obs,
    ],
    vinculos: [itensDaNe('v_trem_item', 'trem_id'), {
      titulo: 'Bens permanentes', modulo: 'carga', visao: 'v_bem', campoFk: 'trem_id',
      colunas: [{ campo: 'codigo', titulo: 'Código' }, { campo: 'bem_nome', titulo: 'Bem' }, { campo: 'quantidade', titulo: 'Qtd', tipo: 'numero' }, { campo: 'destino', titulo: 'Destino' }, { campo: 'etapa_nome', titulo: 'Etapa', tipo: 'etapa' }],
    }],
    buscaEm: ['codigo', 'documento', 'ne', 'itens', 'presidente', 'membros'],
    ordem: { campo: 'numero', asc: false },
    filtrosRapidos: [{ rotulo: 'Abertos', aplicar: {}, situacoes: ['no_prazo', 'atencao', 'atrasado', 'sem_prazo'] }],
  },
  {
    chave: 'guias', icone: PackageOpen, titulo: 'Guias de fornecimento', singular: 'Guia de fornecimento', grupo: 'Recebimento', sigla: 'GF',
    tabela: 'guia_fornecimento', visao: 'v_guia', etapas: 'guia_fornecimento',
    descricao: 'Material entregue pelo órgão provedor, com guia de fornecimento.',
    colunas: [
      { campo: 'numero', titulo: 'Nº da guia' }, { campo: 'orgao_provedor', titulo: 'Órgão provedor' },
      { campo: 'material', titulo: 'Material' }, { campo: 'recebida_em', titulo: 'Recebida em', tipo: 'data' },
    ],
    campos: [
      { campo: 'numero', titulo: 'Nº da guia', tipo: 'texto' }, { campo: 'orgao_provedor', titulo: 'Órgão provedor', tipo: 'texto' },
      { campo: 'material', titulo: 'Material', tipo: 'texto', obrigatorio: true },
      { campo: 'recebida_em', titulo: 'Recebida em', tipo: 'data' }, obs,
    ],
    vinculos: [{
      titulo: 'TREM', modulo: 'trem', visao: 'v_trem', campoFk: 'guia_id', novo: { campoFk: 'guia_id' },
      colunas: [{ campo: 'codigo', titulo: 'TREM' }, { campo: 'presidente', titulo: 'Presidente' }, { campo: 'etapa_nome', titulo: 'Etapa', tipo: 'etapa' }],
    }],
    buscaEm: ['codigo', 'numero', 'material', 'orgao_provedor'],
  },

  // =================== MATERIAL ===================
  {
    chave: 'carga', icone: Boxes, titulo: 'Bens permanentes', singular: 'Bem permanente', grupo: 'Material', sigla: 'BEM',
    tabela: 'bem', visao: 'v_bem', etapas: 'bem',
    descricao: 'Bens permanentes do depósito até a carga transferida para a seção ou SU. '
      + 'Cada item permanente de NE recebida vira bem sozinho (aproveitando o que já estava cadastrado com a mesma NF).',
    colunas: [
      { campo: 'bem_nome', titulo: 'Bem' }, { campo: 'quantidade', titulo: 'Qtd', tipo: 'numero', largura: 60 },
      { campo: 'valor_total', titulo: 'Valor', tipo: 'moeda', largura: 110 },
      { campo: 'ne', titulo: 'NE', largura: 120 }, { campo: 'ug', titulo: 'UG', filtro: 'lista', largura: 72 },
      { campo: 'nf', titulo: 'NF', largura: 80 },
      { campo: 'trem', titulo: 'TREM', largura: 120, dica: 'trem_etapa' },
      { campo: 'destino', titulo: 'Destino', filtro: 'lista', largura: 96 },
      { campo: 'detentor', titulo: 'Detentor', filtro: 'lista', largura: 96 },
      { campo: 'trem_etapa', titulo: 'Etapa do TREM', soFicha: true },
      { campo: 'fornecedor', titulo: 'Fornecedor', soFicha: true },
      { campo: 'descricao', titulo: 'Nome na planilha / cadastro', soFicha: true },
      { campo: 'valor_unitario', titulo: 'Valor unitário', tipo: 'moeda', soFicha: true },
    ],
    campos: [
      { campo: 'descricao', titulo: 'Nome do bem (se não vier de item da NE)', tipo: 'texto', obrigatorio: true },
      { campo: 'quantidade', titulo: 'Quantidade', tipo: 'numero' },
      { campo: 'patrimonio', titulo: 'Nº de patrimônio (Siscofis)', tipo: 'texto' },
      { campo: 'entrega_id', titulo: 'Entrega (NF)', tipo: 'ref', ref: REF.entrega },
      { campo: 'nf', titulo: 'NF (texto)', tipo: 'texto' },
      { campo: 'valor_unitario', titulo: 'Valor unitário', tipo: 'moeda' },
      { campo: 'secao_destino_id', titulo: 'Destino designado', tipo: 'ref', ref: REF.secao },
      { campo: 'secao_detentora_id', titulo: 'Detentor atual', tipo: 'ref', ref: REF.secao }, obs,
    ],
    vinculos: [{
      titulo: 'Distribuição (DIEx)', modulo: 'distribuicao', visao: 'v_movimentacao', campoFk: 'bem_id', novo: { campoFk: 'bem_id' },
      colunas: [{ campo: 'codigo', titulo: 'Código' }, { campo: 'destino', titulo: 'Destino' }, { campo: 'diex', titulo: 'DIEx' }, { campo: 'etapa_nome', titulo: 'Etapa', tipo: 'etapa' }],
    }],
    buscaEm: ['codigo', 'bem_nome', 'descricao', 'nf', 'ne', 'trem', 'destino', 'patrimonio'],
    filtrosRapidos: [
      { rotulo: 'Sem NE vinculada', aplicar: { empenho_item_id: null } },
      { rotulo: 'Aguardando TREM', aplicar: { etapa: 'aguardando_trem' } },
      { rotulo: 'No depósito', aplicar: { etapa: 'deposito' } },
      { rotulo: 'Falta transferir a carga', aplicar: { etapa: 'diex_fisc_adm' } },
      { rotulo: 'Previstos', aplicar: { etapa: 'previsto' } },
    ],
  },
  {
    chave: 'distribuicao', icone: ArrowRightLeft, titulo: 'Distribuições', singular: 'Distribuição', grupo: 'Material', sigla: 'DIEx',
    tabela: 'movimentacao', visao: 'v_movimentacao', etapas: 'movimentacao',
    descricao: 'Entrega de bens às seções e SU. Ao chegar em "carga transferida", o detentor do bem muda sozinho.',
    colunas: [
      { campo: 'bem', titulo: 'Bem' }, { campo: 'bem_descricao', titulo: 'Descrição' },
      { campo: 'origem', titulo: 'De' }, { campo: 'destino', titulo: 'Para' }, { campo: 'diex', titulo: 'DIEx' },
    ],
    campos: [
      { campo: 'bem_id', titulo: 'Bem', tipo: 'ref', ref: REF.bem, obrigatorio: true },
      { campo: 'secao_origem_id', titulo: 'De (seção)', tipo: 'ref', ref: REF.secao },
      { campo: 'secao_destino_id', titulo: 'Para (seção/SU)', tipo: 'ref', ref: REF.secao, obrigatorio: true },
      { campo: 'diex', titulo: 'Nº do DIEx', tipo: 'texto' }, { campo: 'entregue_em', titulo: 'Entregue em', tipo: 'data' },
      { campo: 'recebedor', titulo: 'Recebido por', tipo: 'texto' }, obs,
    ],
    buscaEm: ['codigo', 'bem', 'bem_descricao', 'diex', 'destino'],
  },
  {
    chave: 'pedidos', icone: ShoppingCart, titulo: 'Pedidos', singular: 'Pedido', grupo: 'Material', sigla: 'PED',
    tabela: 'pedido', visao: 'v_pedido',
    descricao: 'Pedidos de material de consumo das seções e SU, lançados pelo almox.',
    colunas: [
      { campo: 'secao', titulo: 'Seção/SU' }, { campo: 'solicitante', titulo: 'Solicitante' },
      { campo: 'pedido_em', titulo: 'Pedido em', tipo: 'data' }, { campo: 'itens', titulo: 'Itens', tipo: 'numero' },
    ],
    campos: [
      { campo: 'secao_id', titulo: 'Seção/SU', tipo: 'ref', ref: REF.secao, obrigatorio: true },
      { campo: 'solicitante', titulo: 'Solicitante', tipo: 'texto' }, { campo: 'pedido_em', titulo: 'Pedido em', tipo: 'data' },
      { campo: 'autorizado_em', titulo: 'Autorizado em', tipo: 'data' }, { campo: 'entregue_em', titulo: 'Entregue em', tipo: 'data' }, obs,
    ],
    buscaEm: ['codigo', 'secao', 'solicitante'],
  },
  {
    chave: 'estoque', icone: Package, titulo: 'Estoque', singular: 'Item em estoque', grupo: 'Material',
    tabela: 'item_material', visao: 'v_estoque', somenteLeitura: true, semCodigo: true,
    descricao: 'Saldo de cada material de consumo, calculado pelas entradas e saídas.',
    colunas: [
      { campo: 'nome', titulo: 'Material' }, { campo: 'unidade', titulo: 'Un.' },
      { campo: 'saldo', titulo: 'Saldo', tipo: 'numero' }, { campo: 'ultimo_movimento', titulo: 'Último movimento', tipo: 'data' },
    ],
    campos: [], buscaEm: ['nome', 'codigo_siscofis'], ordem: { campo: 'nome', asc: true },
  },

  // =================== PAGAMENTO ===================
  {
    chave: 'liquidacao', icone: Landmark, titulo: 'Liquidações', singular: 'Liquidação', grupo: 'Pagamento', sigla: 'LIQ',
    tabela: 'liquidacao', visao: 'v_liquidacao',
    descricao: 'Abertas sozinhas quando a entrega vai para a Tesouraria. Acompanhe até a Conformidade.',
    colunas: [
      { campo: 'origem', titulo: 'Origem' }, { campo: 'documento', titulo: 'NF/fatura' }, { campo: 'ne', titulo: 'NE' },
      { campo: 'fornecedor', titulo: 'Fornecedor' }, { campo: 'valor', titulo: 'Valor', tipo: 'moeda' },
      { campo: 'enviado_em', titulo: 'Enviada em', tipo: 'data' }, { campo: 'devolucoes', titulo: 'Devoluções', tipo: 'numero' },
    ],
    campos: [
      { campo: 'entrega_id', titulo: 'Entrega (NF)', tipo: 'ref', ref: REF.entrega },
      { campo: 'fatura_id', titulo: 'Fatura', tipo: 'ref', ref: REF.fatura },
      { campo: 'valor', titulo: 'Valor', tipo: 'moeda', obrigatorio: true },
      { campo: 'enviado_em', titulo: 'Enviada à Tesouraria em', tipo: 'data' },
      { campo: 'liquidado_em', titulo: 'Liquidada em', tipo: 'data' }, { campo: 'pago_em', titulo: 'Paga em', tipo: 'data' },
      { campo: 'conformidade_em', titulo: 'Conformidade em', tipo: 'data' },
      { campo: 'devolucoes', titulo: 'Devoluções', tipo: 'numero' }, obs,
    ],
    buscaEm: ['codigo', 'documento', 'ne', 'fornecedor'],
    filtrosRapidos: [
      { rotulo: 'Na Tesouraria', aplicar: { etapa: 'na_tesouraria' } },
      { rotulo: 'Devolvidas', aplicar: { etapa: 'devolvida' } },
      { rotulo: 'Na Conformidade', aplicar: { etapa: 'na_conformidade' } },
    ],
  },

  // =================== CONTRATOS ===================
  {
    chave: 'contratos', icone: FileSignature, titulo: 'Contratos', singular: 'Contrato', grupo: 'Contratos', sigla: 'CTR',
    tabela: 'contrato', visao: 'v_contrato', codigoDigitado: true,
    descricao: 'Contratos (energia CEMIG/Equatorial e outros): NEs, saldo a liquidar, faturas mensais e vigência. '
      + 'NE ligada a contrato é acompanhada aqui, fora da lista de empenhos.',
    colunasCompletas: true,
    colunas: [
      { campo: 'codigo', titulo: 'Contrato', largura: 130, soLista: true },
      { campo: 'fornecedor', titulo: 'Fornecedor', largura: 220 }, { campo: 'objeto', titulo: 'Objeto' },
      { campo: 'nes', titulo: 'NEs', tipo: 'numero', largura: 56, soLista: true },
      { campo: 'empenhado', titulo: 'Empenhado', tipo: 'moeda', largura: 120, soLista: true },
      { campo: 'pago', titulo: 'Pago', tipo: 'moeda', largura: 120, soLista: true },
      { campo: 'a_liquidar', titulo: 'A liquidar', tipo: 'moeda', largura: 120, soLista: true },
      { campo: 'faturas_abertas', titulo: 'Faturas em aberto', tipo: 'numero', largura: 90, soLista: true },
      { campo: 'vigencia_fim', titulo: 'Fim da vigência', tipo: 'data', largura: 100 },
    ],
    campos: [
      { campo: 'codigo', titulo: 'Número do contrato', tipo: 'texto', obrigatorio: true, ajuda: 'Ex.: CTR67/2026' },
      { campo: 'objeto', titulo: 'Objeto', tipo: 'texto', obrigatorio: true },
      { campo: 'fornecedor_id', titulo: 'Fornecedor', tipo: 'ref', ref: REF.fornecedor },
      { campo: 'vigencia_inicio', titulo: 'Início da vigência', tipo: 'data' }, { campo: 'vigencia_fim', titulo: 'Fim da vigência', tipo: 'data' },
      { campo: 'valor_total', titulo: 'Valor total', tipo: 'moeda' }, { campo: 'fiscal', titulo: 'Fiscal', tipo: 'texto' }, obs,
    ],
    vinculos: [
      {
        titulo: 'Empenhos', modulo: 'empenhos', visao: 'v_empenho', campoFk: 'contrato_id', ordem: { campo: 'codigo' },
        colunas: [{ campo: 'codigo', titulo: 'NE' }, { campo: 'nd', titulo: 'ND' }, { campo: 'valor', titulo: 'Valor', tipo: 'moeda' },
          { campo: 'siafi_pago', titulo: 'Pago', tipo: 'moeda' }, { campo: 'saldo_a_liquidar', titulo: 'A liquidar', tipo: 'moeda' },
          { campo: 'financeiro', titulo: 'Financeiro' }],
      },
    ],
    buscaEm: ['codigo', 'objeto', 'fornecedor', 'fiscal'],
  },
  {
    chave: 'faturas', icone: Receipt, titulo: 'Faturas', singular: 'Fatura', grupo: 'Pagamento', sigla: 'FAT',
    tabela: 'fatura', visao: 'v_fatura',
    descricao: 'Faturas mensais (energia e outros contratos): ateste, NUP, Tesouraria e pagamento.',
    colunas: [
      { campo: 'contrato', titulo: 'Contrato', filtro: 'lista' }, { campo: 'unidade_consumidora', titulo: 'UC', filtro: 'lista' }, { campo: 'numero', titulo: 'Nº' },
      { campo: 'competencia', titulo: 'Competência', tipo: 'mes' }, { campo: 'valor', titulo: 'Valor', tipo: 'moeda' },
      { campo: 'vencimento', titulo: 'Vencimento', tipo: 'data' }, { campo: 'ne', titulo: 'NE', filtro: 'lista' },
    ],
    campos: [
      { campo: 'contrato_id', titulo: 'Contrato', tipo: 'ref', ref: REF.contrato },
      { campo: 'unidade_consumidora_id', titulo: 'Unidade consumidora', tipo: 'ref', ref: REF.uc },
      { campo: 'empenho_id', titulo: 'Empenho (NE)', tipo: 'ref', ref: REF.empenho },
      { campo: 'numero', titulo: 'Nº da fatura', tipo: 'texto' },
      { campo: 'competencia', titulo: 'Competência (1º dia do mês)', tipo: 'data' },
      { campo: 'valor', titulo: 'Valor', tipo: 'moeda', obrigatorio: true }, { campo: 'vencimento', titulo: 'Vencimento', tipo: 'data' },
      { campo: 'atestada_em', titulo: 'Atestada em', tipo: 'data' }, { campo: 'nup', titulo: 'NUP', tipo: 'texto' }, obs,
    ],
    vinculos: [{
      titulo: 'Liquidação', modulo: 'liquidacao', visao: 'v_liquidacao', campoFk: 'fatura_id', novo: { campoFk: 'fatura_id' },
      colunas: [{ campo: 'codigo', titulo: 'Código' }, { campo: 'valor', titulo: 'Valor', tipo: 'moeda' }, { campo: 'etapa_nome', titulo: 'Etapa', tipo: 'etapa' }],
    }],
    buscaEm: ['codigo', 'numero', 'contrato', 'unidade_consumidora', 'nup', 'ne'],
    ordem: { campo: 'competencia', asc: false },
  },

  // =================== CADASTROS ===================
  {
    chave: 'fornecedores', icone: Building2, titulo: 'Fornecedores', singular: 'Fornecedor', grupo: 'Cadastros',
    tabela: 'fornecedor', visao: 'fornecedor', semCodigo: true,
    colunas: [{ campo: 'nome', titulo: 'Nome' }, { campo: 'cnpj', titulo: 'CNPJ' }, { campo: 'contato', titulo: 'Contato' }, { campo: 'telefone', titulo: 'Telefone' }, { campo: 'email', titulo: 'E-mail' }],
    campos: [
      { campo: 'nome', titulo: 'Nome', tipo: 'texto', obrigatorio: true }, { campo: 'cnpj', titulo: 'CNPJ', tipo: 'texto' },
      { campo: 'contato', titulo: 'Contato', tipo: 'texto' }, { campo: 'telefone', titulo: 'Telefone/WhatsApp', tipo: 'texto' },
      { campo: 'email', titulo: 'E-mail', tipo: 'texto' }, obs, { campo: 'ativo', titulo: 'Ativo', tipo: 'sim_nao' },
    ],
    vinculos: [{
      titulo: 'Empenhos', modulo: 'empenhos', visao: 'v_empenho', campoFk: 'fornecedor_id',
      colunas: [{ campo: 'codigo', titulo: 'NE' }, { campo: 'descricao', titulo: 'Material' }, { campo: 'valor', titulo: 'Valor', tipo: 'moeda' }, { campo: 'etapa_nome', titulo: 'Etapa', tipo: 'etapa' }, { campo: 'situacao', titulo: 'Situação', tipo: 'situacao' }],
    }],
    buscaEm: ['nome', 'cnpj', 'contato'], ordem: { campo: 'nome', asc: true },
  },
  {
    chave: 'secoes', icone: Users, titulo: 'Seções e SU', singular: 'Seção/SU', grupo: 'Cadastros',
    tabela: 'secao', visao: 'secao', semCodigo: true,
    colunas: [{ campo: 'sigla', titulo: 'Sigla' }, { campo: 'nome', titulo: 'Nome' }],
    campos: [{ campo: 'sigla', titulo: 'Sigla', tipo: 'texto', obrigatorio: true }, { campo: 'nome', titulo: 'Nome', tipo: 'texto' }, { campo: 'ativo', titulo: 'Ativa', tipo: 'sim_nao' }],
    vinculos: [{
      titulo: 'Bens sob carga', modulo: 'carga', visao: 'v_bem', campoFk: 'secao_detentora_id',
      colunas: [{ campo: 'codigo', titulo: 'Código' }, { campo: 'bem_nome', titulo: 'Bem' }, { campo: 'quantidade', titulo: 'Qtd', tipo: 'numero' }],
    }],
    buscaEm: ['sigla', 'nome'], ordem: { campo: 'sigla', asc: true },
  },
  {
    chave: 'militares', icone: Shield, titulo: 'Militares', singular: 'Militar', grupo: 'Cadastros',
    tabela: 'militar', visao: 'v_rodizio_trem', semCodigo: true,
    descricao: 'Oficiais e sargentos do rodízio do TREM, com quantos TREMs cada um já fez.',
    colunas: [
      { campo: 'nome', titulo: 'Militar' }, { campo: 'categoria', titulo: 'Categoria' },
      { campo: 'disponivel', titulo: 'Disponível', tipo: 'sim_nao' }, { campo: 'motivo_indisponivel', titulo: 'Motivo' },
      { campo: 'trens', titulo: 'TREMs', tipo: 'numero' }, { campo: 'trens_abertos', titulo: 'Abertos', tipo: 'numero' },
      { campo: 'ultimo_trem', titulo: 'Último TREM', tipo: 'data' },
    ],
    campos: [
      { campo: 'posto_grad', titulo: 'Posto/graduação', tipo: 'texto' },
      { campo: 'nome_guerra', titulo: 'Nome de guerra', tipo: 'texto', obrigatorio: true },
      { campo: 'categoria', titulo: 'Categoria', tipo: 'opcoes', obrigatorio: true, opcoes: [{ valor: 'oficial', rotulo: 'Oficial' }, { valor: 'sargento', rotulo: 'Sargento' }, { valor: 'outro', rotulo: 'Outro' }] },
      { campo: 'disponivel', titulo: 'Disponível para TREM', tipo: 'sim_nao' },
      { campo: 'motivo_indisponivel', titulo: 'Motivo da indisponibilidade', tipo: 'opcoes', opcoes: [{ valor: 'Férias', rotulo: 'Férias' }, { valor: 'Missão', rotulo: 'Missão' }, { valor: 'PMGU', rotulo: 'PMGU' }, { valor: 'Não pode', rotulo: 'Não pode' }, { valor: 'Outro', rotulo: 'Outro' }] },
      { campo: 'ativo', titulo: 'Ativo', tipo: 'sim_nao' },
    ],
    buscaEm: ['nome', 'categoria'], ordem: { campo: 'nome', asc: true },
    filtrosRapidos: [{ rotulo: 'Oficiais', aplicar: { categoria: 'oficial' } }, { rotulo: 'Sargentos', aplicar: { categoria: 'sargento' } }, { rotulo: 'Indisponíveis', aplicar: { disponivel: false } }],
  },
  {
    chave: 'itens', icone: Tags, titulo: 'Itens de material', singular: 'Item de material', grupo: 'Cadastros',
    tabela: 'item_material', visao: 'item_material', semCodigo: true,
    colunas: [{ campo: 'nome', titulo: 'Material' }, { campo: 'unidade', titulo: 'Un.' }, { campo: 'tipo', titulo: 'Tipo' }, { campo: 'codigo_siscofis', titulo: 'Cód. Siscofis' }],
    campos: [
      { campo: 'nome', titulo: 'Material', tipo: 'texto', obrigatorio: true }, { campo: 'unidade', titulo: 'Unidade', tipo: 'texto' },
      { campo: 'tipo', titulo: 'Tipo', tipo: 'opcoes', obrigatorio: true, opcoes: [{ valor: 'permanente', rotulo: 'Permanente' }, { valor: 'consumo', rotulo: 'Consumo' }] },
      { campo: 'codigo_siscofis', titulo: 'Código no Siscofis', tipo: 'texto' }, { campo: 'ativo', titulo: 'Ativo', tipo: 'sim_nao' },
    ],
    buscaEm: ['nome', 'codigo_siscofis'], ordem: { campo: 'nome', asc: true },
  },
  {
    chave: 'unidades', icone: Zap, titulo: 'Unidades consumidoras', singular: 'Unidade consumidora', grupo: 'Contratos', sigla: 'UC',
    tabela: 'unidade_consumidora', visao: 'unidade_consumidora', semCodigo: true,
    colunas: [{ campo: 'descricao', titulo: 'Descrição' }, { campo: 'numero', titulo: 'Nº da UC' }],
    campos: [
      { campo: 'descricao', titulo: 'Descrição', tipo: 'texto', obrigatorio: true }, { campo: 'numero', titulo: 'Nº da UC', tipo: 'texto' },
      { campo: 'contrato_id', titulo: 'Contrato', tipo: 'ref', ref: REF.contrato }, { campo: 'ativo', titulo: 'Ativa', tipo: 'sim_nao' },
    ],
    vinculos: [{
      titulo: 'Faturas', modulo: 'faturas', visao: 'v_fatura', campoFk: 'unidade_consumidora_id', novo: { campoFk: 'unidade_consumidora_id' },
      colunas: [{ campo: 'competencia', titulo: 'Competência', tipo: 'data' }, { campo: 'valor', titulo: 'Valor', tipo: 'moeda' }, { campo: 'vencimento', titulo: 'Vencimento', tipo: 'data' }, { campo: 'etapa_nome', titulo: 'Etapa', tipo: 'etapa' }],
    }],
    buscaEm: ['descricao', 'numero'], ordem: { campo: 'descricao', asc: true },
  },
]

export const GRUPOS = ['Orçamento', 'Aquisição', 'Recebimento', 'Material', 'Pagamento', 'Contratos', 'Cadastros']

export const moduloPorChave = (chave: string) => MODULOS.find(m => m.chave === chave)
export const etapasDoModulo = (m: Modulo) => (m.semCodigo || m.somenteLeitura ? undefined : m.etapas ?? m.tabela)
