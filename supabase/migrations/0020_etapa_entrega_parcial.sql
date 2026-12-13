-- 0020 – Entrega parcial por item também na etapa da NE
--
-- A NF pode vir com o valor cheio e o material chegar em partes (ex.: cadeiras sim, mesas não).
-- Se a "quantidade recebida" foi informada em algum item e falta algo, a NE fica em
-- "Entrega parcial" (e não "Entregue"). Mudar a quantidade recebida recalcula a NE.

create or replace function app.etapa_empenho(p_id bigint, p_valor numeric, p_siafi_liq numeric, p_siafi_pago numeric,
                                             p_atual text, p_enviado date, p_siafi_em_liq numeric default 0)
returns text language plpgsql stable security definer set search_path = public, app as $$
declare
  v_nf   numeric;
  v_liq  numeric;
  v_pago numeric;
  v_em_liq boolean;
begin
  if p_atual = 'anulada' then return p_atual; end if;
  select coalesce(sum(valor), 0) into v_nf from entrega
   where empenho_id = p_id and not cancelado and etapa <> 'aguardando_entrega';
  select coalesce(sum(l.valor) filter (where l.etapa in ('liquidada', 'paga', 'na_conformidade', 'conforme')), 0),
         coalesce(sum(l.valor) filter (where l.etapa in ('paga', 'na_conformidade', 'conforme') or l.pago_em is not null), 0),
         coalesce(bool_or(l.etapa in ('na_tesouraria', 'devolvida')), false)
    into v_liq, v_pago, v_em_liq
    from liquidacao l join entrega e on e.id = l.entrega_id
   where e.empenho_id = p_id and not l.cancelado;
  v_liq  := greatest(v_liq, coalesce(p_siafi_liq, 0));
  v_pago := greatest(v_pago, coalesce(p_siafi_pago, 0));

  if p_valor > 0 and v_pago >= p_valor then return 'paga'; end if;
  if p_valor > 0 and v_liq >= p_valor then return 'liquidada'; end if;
  if v_em_liq or v_liq > 0 or coalesce(p_siafi_em_liq, 0) > 0 then return 'em_liquidacao'; end if;
  if p_valor > 0 and v_nf >= p_valor then
    -- NF com valor cheio, mas algum item chegou incompleto → ainda é entrega parcial
    if exists (select 1 from empenho_item where empenho_id = p_id and quantidade > 0 and quantidade_entregue is not null)
       and exists (select 1 from empenho_item where empenho_id = p_id and quantidade > 0
                      and coalesce(quantidade_entregue, 0) < quantidade) then
      return 'entrega_parcial';
    end if;
    return 'entregue';
  end if;
  if v_nf > 0 then return 'entrega_parcial'; end if;
  if p_enviado is not null or p_atual = 'enviada' then return 'enviada'; end if;
  return 'emitida';
end $$;

create or replace function app.tocar_empenho_do_item()
returns trigger language plpgsql security definer set search_path = public, app as $$
begin
  update empenho set atualizado_em = now() where id = new.empenho_id;
  return new;
end $$;
drop trigger if exists item_tocar_empenho on public.empenho_item;
create trigger item_tocar_empenho after update of quantidade_entregue on public.empenho_item
  for each row execute function app.tocar_empenho_do_item();

select set_config('app.observacao', 'Recálculo: entrega parcial por item', true);
update public.empenho e set atualizado_em = now()
 where exists (select 1 from public.empenho_item i where i.empenho_id = e.id and i.quantidade_entregue is not null);
