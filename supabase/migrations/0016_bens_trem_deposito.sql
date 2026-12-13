-- 0016 – Bens: nome do item da NE, "Depósito" enquanto não há carga, e ligação com o TREM
--
-- • bem_nome: a descrição do item igual aparece em "Itens da NE" (o nome antigo da planilha fica em descricao);
-- • detentor: só existe depois da carga transferida (DIEx); antes disso o bem está no "Depósito".
--   O almox guarda, mas o bem não é carga do almox;
-- • TREM do bem = TREM (não cancelado) da entrega do bem → bens ⇄ TREMs ⇄ empenhos ligados.

-- o detentor só vem da carga transferida (gatilho da movimentação); bens gerados não recebem detentor
create or replace function app.gerar_bens_sem_detentor()
returns trigger language plpgsql as $$
begin
  if new.etapa <> 'transferida' then new.secao_detentora_id := null; end if;
  return new;
end $$;
drop trigger if exists bem_sem_detentor on public.bem;
create trigger bem_sem_detentor before insert or update of etapa, secao_detentora_id on public.bem
  for each row execute function app.gerar_bens_sem_detentor();

select set_config('app.observacao', 'Bem ainda não transferido: fica no Depósito, sem detentor', true);
update public.bem set secao_detentora_id = null where etapa <> 'transferida' and secao_detentora_id is not null;

create or replace view public.v_bem with (security_invoker = true) as
select b.id, b.codigo, b.item_material_id, b.descricao, b.quantidade, b.patrimonio, b.entrega_id, b.nf,
       b.secao_destino_id, b.secao_detentora_id, b.etapa, b.etapa_desde, b.responsavel, b.prazo, b.observacao,
       b.cancelado, b.motivo_cancelamento, b.criado_em, b.criado_por, b.atualizado_em, b.atualizado_por,
       app.etapa_nome('bem', b.etapa) as etapa_nome,
       app.situacao(b.cancelado, 'bem', b.etapa, b.prazo) as situacao,
       (current_date - b.etapa_desde::date) as dias_na_etapa,
       sd.sigla as destino,
       coalesce(sh.sigla, case when b.etapa <> 'previsto' then 'Depósito' end) as detentor,
       b.empenho_item_id, b.valor_unitario,
       (b.quantidade * coalesce(b.valor_unitario, i.valor_unitario)) as valor_total,
       e.id as empenho_id, e.codigo as ne, e.ug, f.nome as fornecedor,
       i.descricao as item_descricao, i.numero as item_numero,
       coalesce(i.descricao, b.descricao) as bem_nome,
       t.id as trem_id, t.codigo as trem, app.etapa_nome('trem', t.etapa) as trem_etapa
  from public.bem b
  left join public.secao sd on sd.id = b.secao_destino_id
  left join public.secao sh on sh.id = b.secao_detentora_id
  left join public.empenho_item i on i.id = b.empenho_item_id
  left join public.entrega en on en.id = b.entrega_id
  left join public.empenho e on e.id = coalesce(i.empenho_id, en.empenho_id)
  left join public.fornecedor f on f.id = e.fornecedor_id
  left join lateral (select x.id, x.codigo, x.etapa from public.trem x
                      where x.entrega_id = b.entrega_id and not x.cancelado
                      order by x.id desc limit 1) t on true;
