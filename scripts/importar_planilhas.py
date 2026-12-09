#!/usr/bin/env python3
"""
Importação inicial das planilhas do almox do 24º BIS para o banco do ALMOX 24 BIS.

Lê as planilhas e gera UM arquivo SQL de carga, que se cola no SQL Editor do Supabase
(ou se roda com psql). Nada é enviado para lugar nenhum por este script.

    python3 scripts/importar_planilhas.py \
        --empenhos CONTROLE_DE_EMPENHOS.xlsx \
        --trem TREM.xlsx \
        --energia "FISCAL_DE_CTR_-_ENERGIA.xlsx" \
        --saida carga_inicial.sql

O arquivo gerado contém dados da unidade: NÃO o coloque no GitHub
(a pasta dados/ e os arquivos carga*.sql já estão no .gitignore).

Tudo o que o script não consegue decidir sozinho vira um comentário do tipo
"pendência" no próprio registro, para conferir depois pela tela.
"""
import argparse
import datetime as dt
import re
import sys
from collections import defaultdict

import openpyxl

ANO = 2026


# ----------------------------------------------------------------------------
# utilidades de SQL
# ----------------------------------------------------------------------------
def q(v):
    """Literal SQL."""
    if v is None or (isinstance(v, str) and v.strip() == ''):
        return 'null'
    if isinstance(v, bool):
        return 'true' if v else 'false'
    if isinstance(v, (int, float)):
        return repr(round(v, 2)) if isinstance(v, float) else str(v)
    if isinstance(v, (dt.datetime, dt.date)):
        return "'" + v.strftime('%Y-%m-%d') + "'"
    return "'" + str(v).strip().replace("'", "''") + "'"


def texto(v):
    if v is None:
        return None
    s = str(v).replace('\t', ' ').strip()
    return re.sub(r'\s+', ' ', s) or None


def data(v):
    return v.date() if isinstance(v, dt.datetime) else v if isinstance(v, dt.date) else None


def numero_ne(v):
    """171.0 → 171; '2026NE000964' → 964; '932?' → (932, duvida)."""
    if v is None:
        return None, False
    if isinstance(v, (int, float)):
        return (int(v), False) if v else (None, False)
    s = str(v).strip()
    m = re.search(r'NE0*(\d+)', s)
    if m:
        return int(m.group(1)), False
    nums = re.findall(r'\d+', s)
    if len(nums) == 1:
        return int(nums[0]), '?' in s
    return None, False


def codigo_ne(n):
    return f'{ANO}NE{n:06d}'


def chave_nome(s):
    s = (texto(s) or '').upper()
    s = re.sub(r'[.\-]', ' ', s)
    s = re.sub(r'\b(COM|COMERCIO|COMÉRCIO|LTDA|ME|EIRELI|DIST|DISTRIBUIDORA|SERV|SERVIÇOS)\b', ' ', s)
    return re.sub(r'\s+', ' ', s).strip()


def cor(celula):
    try:
        f = celula.fill
        return f.fgColor.rgb if f is not None and f.fill_type else None
    except Exception:
        return None


# ----------------------------------------------------------------------------
# acumuladores
# ----------------------------------------------------------------------------
class Carga:
    def __init__(self):
        self.sql = []
        self.secoes = set()
        self.fornecedores = {}       # chave → {nome, cnpj}
        self.empenhos = {}           # codigo → dict
        self.entregas = []
        self.liquidacoes = []
        self.requisicoes = []
        self.comentarios = []        # (tabela, ref_sql, tipo, texto)
        self.militares = {}          # (categoria, nome) → dict
        self.trens = []
        self.bens = []
        self.epc = []
        self.contratos = []
        self.ucs = []
        self.faturas = []
        self.avisos = []

    # ---- cadastros ----
    def secao(self, sigla):
        s = texto(sigla)
        if not s:
            return None
        s = s.upper()
        self.secoes.add(s)
        return s

    def fornecedor(self, nome, cnpj=None):
        n = texto(nome)
        if not n:
            return None
        k = chave_nome(n)
        atual = self.fornecedores.get(k)
        if atual is None:
            self.fornecedores[k] = {'nome': n.upper(), 'cnpj': cnpj}
        elif cnpj and not atual['cnpj']:
            atual['cnpj'] = cnpj
        return k

    def ref_fornecedor(self, k):
        return 'null' if not k else f"(select id from public.fornecedor where nome = {q(self.fornecedores[k]['nome'])} limit 1)"

    @staticmethod
    def ref_secao(s):
        return 'null' if not s else f"(select id from public.secao where sigla = {q(s)})"

    @staticmethod
    def ref_empenho(codigo):
        return 'null' if not codigo else f"(select id from public.empenho where codigo = {q(codigo)})"

    def pendencia(self, tabela, ref_sql, msg):
        self.comentarios.append((tabela, ref_sql, 'pendencia', msg))

    # ---- empenho ----
    def empenho(self, codigo, **campos):
        e = self.empenhos.get(codigo)
        if e is None:
            e = {'codigo': codigo, 'valor': 0.0, 'obs': [], 'pendencias': [], 'epc': False, 'anulada': False}
            self.empenhos[codigo] = e
        for k, v in campos.items():
            if v is not None and (e.get(k) in (None, '', 0.0) or k in ('emitido_em',)):
                e[k] = v
        return e


# ----------------------------------------------------------------------------
# CONTROLE DE EMPENHOS
# ----------------------------------------------------------------------------
def importar_empenhos(c: Carga, arquivo, trem_por_nf):
    wb = openpyxl.load_workbook(arquivo, data_only=True)

    # --- TUDO 52: emissão, CNPJ e situação da cobrança ---
    tudo52 = {}
    for r in wb['TUDO 52'].iter_rows(min_row=1, values_only=True):
        n, _ = numero_ne(r[4]) if len(r) > 4 and isinstance(r[4], str) and 'NE' in r[4] else (None, False)
        if not n:
            continue
        forn = texto(r[2]) or ''
        cnpj = None
        m = re.match(r'([\d./-]{14,18})\s*-?\s*(.*)', forn)
        if m:
            cnpj = re.sub(r'\D', '', m.group(1))
            forn = m.group(2)
        tudo52[codigo_ne(n)] = {
            'pi': texto(r[0]), 'nd': texto(r[1]), 'fornecedor': forn, 'cnpj': cnpj, 'emissao': data(r[5]),
            'valor': r[8] if isinstance(r[8], (int, float)) else None, 'item': texto(r[9]),
            'resp': texto(r[10]), 'obs': texto(r[11]),
        }

    # --- Controle GERAL ---
    ws = wb['Controle GERAL']
    vistos = {}  # codigo → chave do fornecedor da 1ª linha (para achar NE repetida em outro fornecedor)
    for r in ws.iter_rows(min_row=3, values_only=True):
        if not r[0]:
            continue
        material, tipo, pi, nd, nup, nc, forn, nf, valor, detentor, status, postagem, _, ne, _, entrega, obs = r[:17]
        secao = c.secao(tipo)
        fk = c.fornecedor(forn)
        valor = float(valor) if isinstance(valor, (int, float)) else 0.0
        nd = str(int(nd)) if isinstance(nd, (int, float)) else texto(nd)
        postagem = data(postagem)
        status = texto(status) or ''
        n, duvida = numero_ne(ne)
        extra = [f'NC {texto(nc)}'] if texto(nc) else []
        if texto(obs) and texto(obs) != 'NORMAL':
            extra.append(f'Obs. da planilha: {texto(obs)}')

        if not n:
            # ainda sem NE → requisição
            etapa = {'Processo de empenho': 'na_salc', 'Aguardando ass.': 'ass_od', 'Em correção': 'em_correcao'}.get(status, 'na_salc')
            c.requisicoes.append({
                'descricao': texto(material), 'secao': secao, 'fornecedor': fk, 'nd': nd, 'pi': texto(pi),
                'valor': valor, 'etapa': etapa, 'desde': postagem,
                'obs': '; '.join(['Importado do Controle de Empenhos', f'situação "{status}" com {texto(detentor)}'] + extra),
            })
            continue

        codigo = codigo_ne(n)
        if codigo in vistos and vistos[codigo] != fk:
            # mesmo nº de NE para outro fornecedor: provável erro de digitação
            k = 2
            while f'{codigo}-CONFERIR-{k}' in c.empenhos:
                k += 1
            pend = f'O nº {codigo} aparece também para outro fornecedor na planilha. Conferir o número correto no SIAFI.'
            codigo = f'{codigo}-CONFERIR-{k}'
        else:
            pend = None
        vistos.setdefault(codigo, fk)

        t52 = tudo52.get(codigo, {})
        e = c.empenho(codigo, fornecedor=fk, descricao=texto(material), secao=secao, nd=nd, pi=texto(pi),
                      nup=texto(nup), emitido_em=t52.get('emissao') or postagem, enviado_em=postagem)
        e['valor'] += valor
        e['obs'] += extra
        if pend:
            e['pendencias'].append(pend)
        if duvida:
            e['pendencias'].append(f'Nº da NE na planilha estava como "{ne}". Conferir.')
        if status == 'Anulado':
            e['anulada'] = True

        # entrega (NF) e liquidação
        nf = texto(nf)
        tem_entrega = nf or (texto(entrega) in ('Entregue', 'Finalizado')) or status in ('Liquidado', 'Em liquidação')
        if not tem_entrega or status == 'Anulado':
            continue
        det = (texto(detentor) or '').upper()
        liq = None
        if status == 'Liquidado':
            etapa_ent = 'enviada_tesouraria'
            liq = 'na_conformidade' if det == 'CONFORMIDADE' else 'liquidada'
        elif status == 'Em liquidação':
            etapa_ent = 'enviada_tesouraria'
            liq = 'na_tesouraria'
        elif texto(entrega) == 'Em transito':
            etapa_ent = 'aguardando_entrega'
        else:
            t = trem_por_nf.get(nf) if nf else None
            etapa_ent = 'aguardando_trem' if t is None or t != 'concluido' else 'trem_concluido'
            if t is None and nf:
                etapa_ent = 'entregue'
        c.entregas.append({'ne': codigo, 'nf': nf, 'valor': valor, 'nup': texto(nup), 'material': texto(material),
                           'etapa': etapa_ent, 'desde': postagem})
        if liq:
            c.liquidacoes.append({'ne': codigo, 'nf': nf, 'valor': valor, 'etapa': liq, 'desde': postagem,
                                  'obs': f'Importado: "{status}" com {texto(detentor)}'})

    # --- TUDO 52: completa os empenhos e registra a cobrança ---
    for codigo, t in tudo52.items():
        fk = c.fornecedor(t['fornecedor'], t['cnpj'])
        secao = c.secao((t['resp'] or '').split('/')[-1]) if t['resp'] else None
        novo = codigo not in c.empenhos
        e = c.empenho(codigo, fornecedor=fk, descricao=t['item'], nd=t['nd'], pi=t['pi'], emitido_em=t['emissao'])
        if novo:
            e['valor'] = float(t['valor'] or 0)
            e['enviado_em'] = t['emissao']
            if secao:
                e['secao'] = secao
        if t['obs']:
            c.comentarios.append(('empenho', c.ref_empenho(codigo), 'cobranca', f"{t['obs']} (aba TUDO 52)"))

    # --- PASSEX ---
    for r in wb['PASSEX'].iter_rows(min_row=2, values_only=True):
        n, _ = numero_ne(r[6]) if len(r) > 6 and r[6] else (None, False)
        if n and codigo_ne(n) in c.empenhos:
            c.comentarios.append(('empenho', c.ref_empenho(codigo_ne(n)), 'observacao',
                                  f'Consta na aba PASSEX: a liquidar {r[9]} – {texto(r[10]) or ""}'))

    # --- ANULADOS ---
    for r in wb['ANULADOS'].iter_rows(min_row=2, values_only=True):
        if not r[0]:
            continue
        material, tipo, pi, nd, nup, nc, forn, _, valor, _, _, postagem, _, ne, _, _, obs = r[:17]
        if isinstance(ne, (int, float)):
            nums = [int(ne)] if ne else []
        else:
            nums = [int(x) for x in re.findall(r'\d+', str(ne))] if ne else []
        if not nums:
            c.avisos.append(f'ANULADOS sem nº de NE (não importado): {texto(material)} – {texto(forn)} – {valor}')
            continue
        for n in nums:
            codigo = codigo_ne(n)
            ativo = codigo in c.empenhos and not c.empenhos[codigo]['anulada']
            fk = c.fornecedor(forn)
            e = c.empenho(codigo, fornecedor=fk, descricao=texto(material), secao=c.secao(tipo), pi=texto(pi),
                          nd=str(int(nd)) if isinstance(nd, (int, float)) else None, nup=texto(nup),
                          emitido_em=data(postagem))
            if ativo:
                e['pendencias'].append('Consta também na aba ANULADOS como "reempenhado". Conferir se a NE foi anulada.')
            else:
                if not e['valor']:
                    e['valor'] = float(valor or 0)
                e['anulada'] = True
                e['obs'].append(f'Anulada na planilha ({texto(obs) or "sem observação"})')

    # --- EPC: plano de reempenho ---
    ws = wb['EPC']
    linhas = list(ws.iter_rows(values_only=True))
    inicio = next((i for i, r in enumerate(linhas) if r[0] == 'MATERIAL'), None)
    prm = codigo_ne(487)
    if inicio is not None:
        for r in linhas[inicio + 1:]:
            item, qtd, unit, fin = texto(r[0]), r[3], r[4], texto(r[6])
            if not item or not isinstance(unit, (int, float)):
                continue
            qtd = float(qtd) if qtd not in (None, '') else 1.0
            origem, obs = None, None
            nums = re.findall(r'NE (\d+)', fin or '')
            if 'NE DO PRM' in (fin or '').upper():
                origem = prm
            elif nums:
                origem = codigo_ne(int(nums[0]))
                if len(nums) > 1 or ' e ' in (fin or ''):
                    obs = f'Recurso de mais de uma NE: {fin}'
            else:
                obs = 'NE de origem não informada na planilha'
            c.epc.append({'origem': origem, 'item': item, 'qtd': qtd, 'unit': float(unit), 'fin': fin, 'obs': obs})
            if origem:
                c.empenho(origem)['epc'] = True
    # NEs de proteção listadas no topo da aba
    for r in linhas[1:inicio or 1]:
        ne = r[9]
        if ne is None:
            continue
        nums = [int(ne)] if isinstance(ne, (int, float)) else [int(x) for x in re.findall(r'\d+', str(ne))]
        if len(nums) > 1:  # "487, 488, …" do PRM: um registro só, com o valor somado
            e = c.empenho(prm, descricao='EPC do PRM (NEs ' + ', '.join(map(str, nums)) + ')', secao=c.secao('PRM'))
            e['valor'] = e['valor'] or float(r[8] or 0)
            e['epc'] = True
            e['pendencias'].append('Este registro representa as NEs ' + ', '.join(map(str, nums)) +
                                   ' do PRM, com o valor somado na planilha. Separar por NE quando houver os valores.')
        elif nums:
            e = c.empenho(codigo_ne(nums[0]))
            e['epc'] = True
            if not e['valor']:
                e['valor'] = float(r[8] or 0)


# ----------------------------------------------------------------------------
# TREM
# ----------------------------------------------------------------------------
LEGENDA_TREM = {'FFFF0000': 'Não pode', 'FFFFFF00': 'Férias', 'FFFF9900': 'Missão', 'FF00FFFF': 'PMGU'}


def ler_trem_por_nf(arquivo):
    wb = openpyxl.load_workbook(arquivo, data_only=True)
    res = {}
    for r in wb['CONTROLE TREMS'].iter_rows(min_row=2, values_only=True):
        if r[0]:
            res[texto(r[0])] = 'concluido' if texto(r[7]) == 'Entregue' else 'aberto'
    return res


def importar_trem(c: Carga, arquivo):
    wb = openpyxl.load_workbook(arquivo, data_only=True)
    ws = wb['CONTROLE TREMS']

    # rodízio: oficiais (col L) e sargentos (col O), com a cor da legenda
    for row in ws.iter_rows(min_row=2, max_row=ws.max_row):
        for col, cat in ((11, 'oficial'), (14, 'sargento')):
            cel = row[col]
            nome = texto(cel.value)
            if nome and nome.upper() not in ('OFICIAIS', 'SARGENTOS'):
                motivo = LEGENDA_TREM.get(cor(cel))
                c.militares[(cat, nome.upper())] = {'disponivel': motivo is None, 'motivo': motivo}

    numeros = set()
    for r in ws.iter_rows(min_row=2, values_only=True):
        if not (r[0] or r[1]):
            continue
        doc, material, of, s1, s2, ini, lim, status, num, obs = r[:10]
        num = int(num) if isinstance(num, (int, float)) else None
        pend = None
        if num in numeros:
            pend = f'Nº de TREM {num} repetido na planilha; recebeu o próximo número livre.'
            num = None
        if num:
            numeros.add(num)
        membros = []
        for nome, cat, funcao in ((of, 'oficial', 'presidente'), (s1, 'sargento', 'membro'), (s2, 'sargento', 'membro')):
            n = texto(nome)
            if n:
                c.militares.setdefault((cat, n.upper()), {'disponivel': True, 'motivo': None})
                membros.append((cat, n.upper(), funcao))
        c.trens.append({'numero': num, 'doc': texto(doc), 'material': texto(material), 'ini': data(ini), 'lim': data(lim),
                        'etapa': 'concluido' if texto(status) == 'Entregue' else 'em_exame', 'obs': texto(obs),
                        'membros': membros, 'pend': pend})

    # materiais permanentes
    for r in wb['MATERIAIS PERMANTENTES'].iter_rows(min_row=2, values_only=True):
        if not r[1]:
            continue
        nf, mat, qtd, status, destino, obs = (list(r) + [None] * 6)[:6]
        status, destino, obs = texto(status), c.secao(destino), texto(obs)
        if status and 'CARGA' in status.upper():
            etapa = 'diex_fisc_adm' if obs and 'FALTA TRANSFERIR' in obs.upper() else ('designado' if destino and destino != 'ALMOX' else 'deposito')
        elif status and 'TREM' in status.upper():
            etapa = 'aguardando_trem'
        else:
            etapa = 'previsto'
        c.bens.append({'nf': texto(nf), 'desc': texto(mat), 'qtd': int(qtd or 1), 'etapa': etapa, 'destino': destino,
                       'detentor': c.secao('ALMOX') if etapa in ('deposito', 'designado', 'diex_fisc_adm') else None,
                       'obs': obs})


# ----------------------------------------------------------------------------
# ENERGIA
# ----------------------------------------------------------------------------
MESES = {m: i for i, m in enumerate(['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'], 1)}
COR_FATURA = {'FF92D050': 'paga', 'FFFFFF00': 'na_tesouraria'}


def importar_energia(c: Carga, arquivo):
    wb = openpyxl.load_workbook(arquivo, data_only=True)
    ws = wb.worksheets[0]
    equa = c.fornecedor('EQUATORIAL', '06272793000184')
    cemig = c.fornecedor('CEMIG', '06981176000158')
    c.contratos += [
        {'codigo': 'CTR67/2026', 'objeto': 'Energia elétrica – CEMIG (24º BIS e PMGu)', 'forn': cemig},
        {'codigo': 'EQUATORIAL-ENERGIA', 'objeto': 'Energia elétrica – Equatorial (24º BIS e HT)', 'forn': equa,
         'obs': 'Contrato sem número na planilha: conferir.'},
    ]
    blocos = [(1, 'EQUATORIAL – 24º BIS', 'EQUATORIAL-ENERGIA'), (6, 'CEMIG – 24º BIS', 'CTR67/2026'),
              (11, 'CEMIG – PMGu', 'CTR67/2026'), (16, 'EQUATORIAL – HT', 'EQUATORIAL-ENERGIA')]
    for _, uc, ct in blocos:
        c.ucs.append({'desc': uc, 'contrato': ct})
    for row in ws.iter_rows(min_row=4, max_row=30):
        for col0, uc, ct in blocos:
            numero, ref, valor, venc = (row[col0 - 1 + k].value for k in range(4))
            if not isinstance(valor, (int, float)):
                continue
            m = re.match(r'([A-Z]{3})/(\d{4})', texto(ref) or '')
            comp = dt.date(int(m.group(2)), MESES[m.group(1)], 1) if m else None
            cel_valor = row[col0 + 1]
            etapa = COR_FATURA.get(cor(cel_valor), 'recebida')
            obs = 'A cargo do HT (legenda da planilha)' if cor(cel_valor) == 'FFF6B26B' else None
            c.faturas.append({'contrato': ct, 'uc': uc, 'numero': texto(numero), 'comp': comp, 'valor': float(valor),
                              'venc': data(venc), 'etapa': etapa, 'obs': obs})
        # empenhos de energia (lado direito)
        nup, forn, tipo, nc, ne, original, saldo, sit = (row[20 + k].value for k in range(8))
        n, _ = numero_ne(ne) if isinstance(ne, (int, float, str)) and ne not in ('', None) else (None, False)
        if n and isinstance(original, (int, float)):
            codigo = codigo_ne(n)
            fk = equa if 'EQUA' in (texto(forn) or '').upper() else cemig
            ct = 'EQUATORIAL-ENERGIA' if fk == equa else 'CTR67/2026'
            if codigo in c.empenhos and c.empenhos[codigo].get('fornecedor') not in (None, fk):
                c.avisos.append(f'NE {codigo} de energia já existe para outro fornecedor: mantida a do Controle de Empenhos.')
                continue
            e = c.empenho(codigo, fornecedor=fk, descricao=f'Energia elétrica – {(texto(tipo) or "").lower()}',
                          nup=texto(nup), nd='39', contrato=ct)
            e['valor'] = e['valor'] or float(original)
            e['obs'].append(f'NC {texto(nc)}; saldo atual na planilha: {saldo}; situação: {texto(sit) or "-"}')


# ----------------------------------------------------------------------------
# GERAÇÃO DO SQL
# ----------------------------------------------------------------------------
def gerar(c: Carga):
    s = c.sql
    s.append('-- Carga inicial do ALMOX 24 BIS (gerada por scripts/importar_planilhas.py)')
    s.append('-- Rode uma única vez, num banco recém-criado, depois das migrações.')
    s.append('begin;')
    s.append("select set_config('app.observacao', 'Importação inicial das planilhas', true);")

    s.append('\n-- seções')
    for sigla in sorted(c.secoes):
        s.append(f'insert into public.secao (sigla) values ({q(sigla)}) on conflict (sigla) do nothing;')

    s.append('\n-- fornecedores')
    for f in sorted(c.fornecedores.values(), key=lambda x: x['nome']):
        s.append(f"insert into public.fornecedor (nome, cnpj) values ({q(f['nome'])}, {q(f['cnpj'])}) on conflict (cnpj) do nothing;")

    s.append('\n-- contratos e unidades consumidoras')
    for ct in c.contratos:
        s.append(f"insert into public.contrato (codigo, objeto, fornecedor_id, observacao) values ({q(ct['codigo'])}, {q(ct['objeto'])}, "
                 f"{c.ref_fornecedor(ct['forn'])}, {q(ct.get('obs'))});")
    for u in c.ucs:
        s.append(f"insert into public.unidade_consumidora (descricao, contrato_id) values ({q(u['desc'])}, "
                 f"(select id from public.contrato where codigo = {q(u['contrato'])}));")

    s.append('\n-- militares do rodízio do TREM')
    for (cat, nome), m in sorted(c.militares.items()):
        s.append(f"insert into public.militar (nome_guerra, categoria, disponivel, motivo_indisponivel) values "
                 f"({q(nome)}, {q(cat)}, {q(m['disponivel'])}, {q(m['motivo'])});")

    s.append('\n-- requisições (linhas ainda sem NE)')
    for r in c.requisicoes:
        s.append(f"insert into public.requisicao (descricao, secao_id, fornecedor_id, nd, pi, valor_estimado, etapa, etapa_desde, observacao) values "
                 f"({q(r['descricao'])}, {c.ref_secao(r['secao'])}, {c.ref_fornecedor(r['fornecedor'])}, {q(r['nd'])}, {q(r['pi'])}, "
                 f"{q(r['valor'])}, {q(r['etapa'])}, {q(r['desde'])}, {q(r['obs'])});")

    s.append('\n-- empenhos')
    for e in sorted(c.empenhos.values(), key=lambda x: x['codigo']):
        etapa = 'anulada' if e['anulada'] else ('enviada' if e.get('enviado_em') else 'emitida')
        obs = '\n'.join(dict.fromkeys(e['obs'])) or None
        contrato = f"(select id from public.contrato where codigo = {q(e['contrato'])})" if e.get('contrato') else 'null'
        s.append(
            'insert into public.empenho (codigo, fornecedor_id, descricao, secao_id, nd, pi, nup, valor, emitido_em, enviado_em, '
            f"epc, contrato_id, etapa, observacao) values ({q(e['codigo'])}, {c.ref_fornecedor(e.get('fornecedor'))}, {q(e.get('descricao'))}, "
            f"{c.ref_secao(e.get('secao'))}, {q(e.get('nd'))}, {q(e.get('pi'))}, {q(e.get('nup'))}, {q(round(e['valor'], 2))}, "
            f"{q(e.get('emitido_em'))}, {q(e.get('enviado_em'))}, {q(e['epc'])}, {contrato}, {q(etapa)}, {q(obs)});")
        for p in dict.fromkeys(e['pendencias']):
            c.pendencia('empenho', c.ref_empenho(e['codigo']), p)

    s.append('\n-- entregas (NFs) e liquidações')
    for en in c.entregas:
        s.append(f"insert into public.entrega (empenho_id, nf, valor, nup, material, etapa, etapa_desde) values "
                 f"({c.ref_empenho(en['ne'])}, {q(en['nf'])}, {q(en['valor'])}, {q(en['nup'])}, {q(en['material'])}, "
                 f"{q(en['etapa'])}, {q(en['desde'])});")
    for li in c.liquidacoes:
        ref_ent = (f"(select id from public.entrega where empenho_id = {c.ref_empenho(li['ne'])} and "
                   f"{'nf = ' + q(li['nf']) if li['nf'] else 'nf is null'} order by id desc limit 1)")
        s.append(f"insert into public.liquidacao (entrega_id, valor, etapa, enviado_em, etapa_desde, observacao) values "
                 f"({ref_ent}, {q(li['valor'])}, {q(li['etapa'])}, {q(li['desde'])}, {q(li['desde'])}, {q(li['obs'])});")

    s.append('\n-- TREM')
    for t in c.trens:
        ref_ent = f"(select id from public.entrega where nf = {q(t['doc'])} order by id desc limit 1)" if t['doc'] else 'null'
        s.append(f"insert into public.trem (numero, entrega_id, documento, material, nomeado_em, prazo, etapa, etapa_desde, observacao) values "
                 f"({q(t['numero'])}, {ref_ent}, {q(t['doc'])}, {q(t['material'])}, {q(t['ini'])}, {q(t['lim'])}, {q(t['etapa'])}, "
                 f"{q(t['ini'])}, {q(t['obs'])});")
        ref_t = f"(select max(id) from public.trem)"
        for cat, nome, funcao in t['membros']:
            s.append(f"insert into public.trem_membro (trem_id, militar_id, funcao) values ({ref_t}, "
                     f"(select id from public.militar where categoria = {q(cat)} and nome_guerra = {q(nome)}), {q(funcao)}) on conflict do nothing;")
        if t['pend']:
            s.append(f"insert into public.comentario (tabela, registro_id, tipo, texto) values ('trem', {ref_t}, 'pendencia', {q(t['pend'])});")

    s.append('\n-- bens permanentes')
    for b in c.bens:
        ref_ent = f"(select id from public.entrega where nf = {q(b['nf'])} order by id desc limit 1)" if b['nf'] else 'null'
        s.append(f"insert into public.bem (descricao, quantidade, nf, entrega_id, secao_destino_id, secao_detentora_id, etapa, observacao) values "
                 f"({q(b['desc'])}, {q(b['qtd'])}, {q(b['nf'])}, {ref_ent}, {c.ref_secao(b['destino'])}, {c.ref_secao(b['detentor'])}, "
                 f"{q(b['etapa'])}, {q(b['obs'])});")

    s.append('\n-- plano EPC')
    for d in c.epc:
        s.append(f"insert into public.epc_destino (empenho_origem_id, item, quantidade, valor_unitario, finalidade, observacao) values "
                 f"({c.ref_empenho(d['origem'])}, {q(d['item'])}, {q(d['qtd'])}, {q(d['unit'])}, {q(d['fin'])}, {q(d['obs'])});")

    s.append('\n-- faturas de energia')
    for f in c.faturas:
        s.append(f"insert into public.fatura (contrato_id, unidade_consumidora_id, numero, competencia, valor, vencimento, etapa, observacao) values "
                 f"((select id from public.contrato where codigo = {q(f['contrato'])}), "
                 f"(select id from public.unidade_consumidora where descricao = {q(f['uc'])}), {q(f['numero'])}, {q(f['comp'])}, "
                 f"{q(f['valor'])}, {q(f['venc'])}, {q(f['etapa'])}, {q(f['obs'])});")

    s.append('\n-- comentários, cobranças e pendências para conferir')
    for tabela, ref, tipo, txt in c.comentarios:
        s.append(f"insert into public.comentario (tabela, registro_id, tipo, texto) select {q(tabela)}, {ref}, {q(tipo)}, {q(txt)} "
                 f"where {ref} is not null;")

    s.append('\n-- ajuste final: "dias na etapa" e prazos contados das datas da planilha, não de hoje')
    s.append("""update public.empenho e set etapa_desde = coalesce(x.desde, e.emitido_em, e.etapa_desde),
       prazo = coalesce(x.desde, e.emitido_em) + (select prazo_dias from public.etapa where modulo = 'empenho' and codigo = e.etapa)
  from (select e2.id, max(en.etapa_desde)::date as desde from public.empenho e2
          left join public.entrega en on en.empenho_id = e2.id group by e2.id) x
 where x.id = e.id;""")
    s.append('commit;')
    return '\n'.join(s) + '\n'


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--empenhos', required=True)
    ap.add_argument('--trem')
    ap.add_argument('--energia')
    ap.add_argument('--saida', default='carga_inicial.sql')
    a = ap.parse_args()

    c = Carga()
    trem_por_nf = ler_trem_por_nf(a.trem) if a.trem else {}
    importar_empenhos(c, a.empenhos, trem_por_nf)
    if a.trem:
        importar_trem(c, a.trem)
    if a.energia:
        importar_energia(c, a.energia)
    sql = gerar(c)
    with open(a.saida, 'w', encoding='utf-8') as f:
        f.write(sql)

    pend = sum(1 for x in c.comentarios if x[2] == 'pendencia') + sum(1 for t in c.trens if t['pend'])
    print(f'Arquivo gerado: {a.saida}')
    print(f'  seções {len(c.secoes)} · fornecedores {len(c.fornecedores)} · empenhos {len(c.empenhos)} · '
          f'requisições {len(c.requisicoes)} · entregas {len(c.entregas)} · liquidações {len(c.liquidacoes)}')
    print(f'  TREMs {len(c.trens)} · militares {len(c.militares)} · bens {len(c.bens)} · itens EPC {len(c.epc)} · '
          f'contratos {len(c.contratos)} · faturas {len(c.faturas)}')
    print(f'  pendências para conferir na tela: {pend}')
    for av in c.avisos:
        print('  aviso:', av)


if __name__ == '__main__':
    sys.exit(main())
