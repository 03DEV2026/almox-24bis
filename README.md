# ALMOX 24 BIS

Sistema web do almoxarifado do 24º BIS: controla cada compra do crédito ao material na seção,
passando por requisição, empenho, entrega, TREM, carga, estoque e pagamento.

Especificação completa: documento "ALMOX 24 BIS – Especificação do sistema" (Claude Docs).

## Como é montado

| Peça | Onde | O que faz |
| --- | --- | --- |
| `supabase/migrations/` | Supabase (PostgreSQL, São Paulo) | tabelas, etapas, regras automáticas, auditoria e regras de acesso |
| `web/` | Render (site estático) | o site em React; todos os módulos seguem o mesmo molde (`web/src/modulos/config.ts`) |
| `scripts/importar_planilhas.py` | seu computador | gera o SQL da carga inicial a partir das planilhas antigas |
| `.github/workflows/` | GitHub Actions | testes a cada envio; cópia diária do banco |

Tudo roda em planos gratuitos. Nenhum dado da unidade fica no GitHub: planilhas, cargas e cópias
estão no `.gitignore`.

### Módulos e o molde padrão

Cada módulo é uma entrada em `web/src/modulos/config.ts` (colunas, campos do formulário, filtros
rápidos, vínculos com outros módulos). A lista, a ficha (pop-up), o formulário, a linha do tempo
das etapas, os documentos, os comentários e o histórico são os mesmos componentes para todos.
As etapas de cada módulo ficam na tabela `etapa` (migração 0003).

Regras que o banco aplica sozinho:

- **Empenho**: a etapa é calculada pelas NFs, liquidações e SIAFI (emitida, enviada e anulada são manuais).
- **Entrega enviada à Tesouraria** → abre a liquidação.
- **TREM concluído** → a entrega passa a "TREM concluído" e os bens vão para o depósito.
- **Distribuição com carga transferida** → o detentor do bem muda.
- **Prazo** de cada etapa calculado ao entrar nela; **situação** (no prazo, atenção, atrasado) calculada nas visões.
- **Auditoria**: toda alteração vira um evento com quem, quando, antes e depois. Nada é apagado, só cancelado com motivo.

## Colocar no ar (uma vez)

### 1. Supabase (banco e login)

1. Crie uma conta em supabase.com com o e-mail dono do sistema e um projeto na região **South America (São Paulo)**.
2. **Authentication → Sign In / Providers → Email**: desligue *Allow new users to sign up* (acesso só por convite).
3. **SQL Editor**: rode, nesta ordem, o conteúdo de cada arquivo de `supabase/migrations/` (0001 a 0005).
4. **Authentication → Users → Invite user**: convide o seu e-mail. Aceite o convite pelo link do e-mail.
5. No **SQL Editor**, torne-se administrador:
   ```sql
   update public.usuario set papel = 'admin', nome = 'AMARAL', posto_grad = '2º Ten' where email = 'seu-email@gmail.com';
   ```
6. **Authentication → URL Configuration**: em *Site URL*, coloque o endereço do site no Render (passo 2).

### 2. Render (site)

1. render.com → **New → Blueprint** → escolha este repositório (usa o `render.yaml`).
2. Preencha `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` (Supabase → Project Settings → API).
   A chave *anon* é pública por natureza; quem protege os dados são as regras do banco.
3. O endereço sai como `https://almox24-spca.onrender.com` (ou o nome que você der).

### 3. Carga inicial das planilhas

```bash
pip install openpyxl
python3 scripts/importar_planilhas.py \
  --empenhos CONTROLE_DE_EMPENHOS.xlsx --trem TREM.xlsx --energia "FISCAL_DE_CTR_-_ENERGIA.xlsx" \
  --saida dados/carga_inicial.sql
npm install && npm run test:carga -- dados/carga_inicial.sql   # confere antes de aplicar
```

Cole `dados/carga_inicial.sql` no SQL Editor do Supabase e rode **uma vez**. O que o script não
consegue decidir vira **pendência** no próprio registro (filtre os comentários do tipo pendência).

### 4. Cópia diária (GitHub Actions)

Em **Settings → Secrets and variables → Actions** do repositório:

- `SUPABASE_DB_URL`: Supabase → **Connect** → *Session pooler* (com a senha do banco).
- `RCLONE_CONFIG` (opcional): configuração do rclone com um remoto chamado `drive` (Google Drive do almox).
  Sem ele, a cópia fica 7 dias como artefato privado da Action.

A rotina roda todo dia às 03:17 e também mantém o projeto gratuito do Supabase ativo.

## Desenvolver

```bash
npm install && npm run test:banco        # testa as migrações num Postgres embutido (PGlite)
cd web && cp .env.example .env.local     # preencha com os dados do Supabase
npm install && npm run dev               # http://localhost:5173
```

Mudança no banco = **nova** migração numerada (`0006_...sql`); nunca edite uma migração já aplicada.

## Próximos passos (fase 1 → 2)

- Envio de PDFs direto ao Google Drive pela função de arquivos (hoje a ficha guarda o link do PDF).
- Itens do pedido de consumo e movimentos de estoque pela tela.
- Importação periódica do relatório do SIAFI.
