# ALMOX 24 BIS – notas para quem mexe no código

- Idioma: tudo em português (código de domínio, telas, mensagens, commits).
- Banco: Supabase/PostgreSQL. Cada mudança é uma NOVA migração em `supabase/migrations/` (número sequencial).
  Rode `npm run test:banco` depois de qualquer mudança no banco; acrescente casos em `tests/banco.test.mjs`.
- Toda tabela de módulo tem as colunas padrão (codigo, etapa, etapa_desde, responsavel, prazo, observacao,
  cancelado, motivo_cancelamento, criado_*/atualizado_*) e recebe `app.padronizar()`. Cadastros usam `padronizar(t, false)`.
- Leitura pelas visões `v_*` (com `security_invoker = true`); gravação na tabela base. Sem DELETE: cancelar.
- Site: novos módulos entram em `web/src/modulos/config.ts`; evitar telas próprias fora do molde padrão.
- Dados da unidade (planilhas, cargas, cópias) nunca entram no repositório.
- Antes de enviar: `npm run test:banco` na raiz e `npm run build` em `web/`.
