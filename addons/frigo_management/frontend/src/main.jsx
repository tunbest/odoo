import React, { useCallback, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";

const COLORS = ["#5378f5", "#17a982", "#f0a34a", "#9b7bf4", "#e87591", "#36a6c8"];
const fmt = (value) => new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(Number(value) || 0);
const relationName = (value) => Array.isArray(value) ? value[1] : "—";

function Icon({ name }) {
  const paths = {
    boxes: <><path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 8 9 5 9-5M3 8v9l9 5 9-5V8M12 13v9"/></>,
    users: <><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="10" cy="7" r="4"/><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></>,
    truck: <><path d="M3 6h12v12H3zM15 10h4l3 3v5h-7z"/><circle cx="7.5" cy="19" r="1.5"/><circle cx="18.5" cy="19" r="1.5"/></>,
    wallet: <><rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 9h18M16 15h.01"/><path d="M6 5V3h12"/></>,
    gauge: <><path d="M3 19a9 9 0 1 1 18 0"/><path d="m12 13 4-4M7 19h10"/></>,
    refresh: <><path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.6 9a7 7 0 0 1 11.6-2L20 12M4 12l2.8 5a7 7 0 0 0 11.6-2"/></>,
    arrow: <><path d="M7 17 17 7M7 7h10v10"/></>,
    move: <><path d="M8 7h13m0 0-4-4m4 4-4 4M16 17H3m0 0 4 4m-4-4 4-4"/></>,
    snow: <><path d="M12 2v20M4 7l16 10M4 17 20 7M8 4l4 2 4-2M8 20l4-2 4 2"/></>
  };
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name] || paths.boxes}</svg>;
}

function Donut({ items, total, caption }) {
  const gradient = useMemo(() => {
    if (!total || !items.length) return "#edf0f5 0 100%";
    let cursor = 0;
    return items.map((item, index) => {
      const start = cursor;
      cursor += item.value / total * 100;
      return `${COLORS[index % COLORS.length]} ${start}% ${cursor}%`;
    }).join(", ");
  }, [items, total]);
  return <div className="fr-donut" style={{ background: `conic-gradient(${gradient})` }}>
    <div className="fr-donut__hole"><strong>{fmt(total)}</strong><span>{caption}</span></div>
  </div>;
}

function Distribution({ items, total }) {
  if (!items.length) return <div className="fr-empty-small">Aucune donnée à afficher</div>;
  return <div className="fr-legend">{items.map((item, index) => <div className="fr-legend__row" key={item.label}>
    <i style={{ background: COLORS[index % COLORS.length] }} />
    <span title={item.label}>{item.label}</span><b>{fmt(item.value)}</b><small>{total ? (item.value / total * 100).toFixed(1) : 0}%</small>
  </div>)}</div>;
}

function Metric({ icon, tone, label, value, detail, onClick }) {
  return <button className={`fr-metric fr-metric--${tone}`} onClick={onClick}>
    <span className="fr-metric__top"><span className="fr-metric__icon"><Icon name={icon}/></span><Icon name="arrow"/></span>
    <span className="fr-metric__label">{label}</span><strong className="fr-metric__value">{value}</strong><span className="fr-metric__detail">{detail}</span>
  </button>;
}

function Panel({ eyebrow, title, action, children, className = "" }) {
  return <section className={`fr-panel ${className}`}><header className="fr-panel__head"><div><span>{eyebrow}</span><h2>{title}</h2></div>{action}</header>{children}</section>;
}

function FrigoApp({ orm, action }) {
  const [data, setData] = useState({ loading: true, error: "", locations: [], rooms: [], movements: [], pending: 0, emptyOutside: 0, activeClients: 0, currency: "€" });
  const open = useCallback((xmlId) => action.doAction(xmlId), [action]);

  const load = useCallback(async () => {
    setData((old) => ({ ...old, loading: true, error: "" }));
    try {
      const [locations, rooms, movements, invoices, partners, companies] = await Promise.all([
        orm.searchRead("frigo.location", [["state", "=", "open"]], ["partner_id", "room_id", "crate_qty", "entry_date"], { limit: 5000 }),
        orm.searchRead("frigo.room", [["active", "=", true]], ["name", "capacity", "occupied", "available"], { limit: 1000, order: "name" }),
        orm.searchRead("frigo.movement", [], ["name", "date", "partner_id", "movement_type", "crate_qty", "state"], { limit: 8, order: "date desc, id desc" }),
        orm.searchRead("frigo.invoice", [["amount_due", ">", 0]], ["amount_due"], { limit: 5000 }),
        orm.searchRead("res.partner", [], ["frigo_empty_available"], { limit: 5000 }),
        orm.searchRead("res.company", [], ["currency_id"], { limit: 1 })
      ]);
      const currencyId = companies[0]?.currency_id?.[0];
      let currency = "€";
      if (currencyId) {
        const records = await orm.read("res.currency", [currencyId], ["symbol"]);
        currency = records[0]?.symbol || currency;
      }
      setData({
        loading: false, error: "", locations, rooms, movements,
        pending: invoices.reduce((sum, item) => sum + (Number(item.amount_due) || 0), 0),
        emptyOutside: partners.reduce((sum, item) => sum + (Number(item.frigo_empty_available) || 0), 0),
        activeClients: new Set(locations.map(item => item.partner_id?.[0]).filter(Boolean)).size,
        currency
      });
    } catch (error) {
      console.error("Frigo React dashboard failed", error);
      setData((old) => ({ ...old, loading: false, error: "Le chargement des données a échoué. Vérifiez vos droits Odoo puis réessayez." }));
    }
  }, [orm]);

  useEffect(() => { load(); }, [load]);

  const totalCrates = data.locations.reduce((sum, item) => sum + (Number(item.crate_qty) || 0), 0);
  const totalCapacity = data.rooms.reduce((sum, item) => sum + (Number(item.capacity) || 0), 0);
  const occupancy = totalCapacity ? Math.round(totalCrates / totalCapacity * 100) : 0;
  const group = (field) => {
    const grouped = new Map();
    data.locations.forEach((row) => {
      const rel = row[field];
      if (!rel?.[0]) return;
      const item = grouped.get(rel[0]) || { label: rel[1], value: 0 };
      item.value += Number(row.crate_qty) || 0;
      grouped.set(rel[0], item);
    });
    return [...grouped.values()].sort((a, b) => b.value - a.value).slice(0, 6);
  };
  const clients = group("partner_id");
  const rooms = group("room_id");
  const date = (value) => value ? new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(value.replace(" ", "T") + (value.includes("Z") ? "" : "Z"))) : "—";
  const typeLabel = { location_in: "Entrée en stockage", empty_return: "Retour de caisses", sale: "Vente", location_out: "Sortie de stockage", empty_out: "Remise de caisses" };
  const stateLabel = { done: "Validé", draft: "Brouillon", cancel: "Annulé" };

  return <main className="fr-app">
    <div className="fr-topbar"><div><div className="fr-kicker"><span className="fr-live-dot"/> ESPACE DE GESTION</div><h1>Tableau de bord</h1><p>Votre activité frigorifique, en un coup d’œil.</p></div><button className="fr-refresh" onClick={load}><Icon name="refresh"/> Actualiser</button></div>
    {data.error && <div className="fr-error" role="alert">{data.error}<button onClick={load}>Réessayer</button></div>}
    {data.loading ? <div className="fr-loading"><span/>Chargement de votre espace Frigo…</div> : <>
      <div className="fr-metrics">
        <Metric icon="boxes" tone="blue" label="Caisses en stock" value={fmt(totalCrates)} detail="Caisses actuellement stockées" onClick={() => open("frigo_management.action_frigo_locations")}/>
        <Metric icon="users" tone="violet" label="Clients actifs" value={fmt(data.activeClients)} detail="Clients avec du stock" onClick={() => open("frigo_management.action_frigo_locations")}/>
        <Metric icon="truck" tone="orange" label="Caisses chez les clients" value={fmt(data.emptyOutside)} detail="Caisses vides à récupérer" onClick={() => open("frigo_management.action_frigo_movements")}/>
        <Metric icon="wallet" tone="rose" label="À encaisser" value={`${fmt(data.pending)} ${data.currency}`} detail="Solde restant à encaisser" onClick={() => open("frigo_management.action_frigo_invoices")}/>
        <Metric icon="gauge" tone="green" label="Taux d’occupation" value={`${occupancy}%`} detail={`${fmt(totalCrates)} / ${fmt(totalCapacity)} caisses`} onClick={() => open("frigo_management.action_frigo_rooms")}/>
      </div>
      <div className="fr-grid-two">
        <Panel eyebrow="RÉPARTITION DU STOCK" title="Stock par client"><div className="fr-chart"><Donut items={clients} total={totalCrates} caption="CAISSES"/><Distribution items={clients} total={totalCrates}/></div></Panel>
        <Panel eyebrow="CAPACITÉ FRIGORIFIQUE" title="Occupation par chambre"><div className="fr-chart"><Donut items={rooms} total={totalCrates} caption="STOCKÉES"/><Distribution items={rooms} total={totalCrates}/></div></Panel>
      </div>
      <div className="fr-grid-bottom">
        <Panel eyebrow="SUIVI QUOTIDIEN" title="Derniers mouvements" action={<button className="fr-text-action" onClick={() => open("frigo_management.action_frigo_movements")}>Tout voir <Icon name="arrow"/></button>}>
          {data.movements.length ? <div className="fr-table-scroll"><table className="fr-table"><thead><tr><th>Référence</th><th>Date</th><th>Client</th><th>Opération</th><th>Caisses</th><th>État</th></tr></thead><tbody>{data.movements.map((item) => <tr key={item.id} onClick={() => action.doAction({ type: "ir.actions.act_window", name: "Mouvement", res_model: "frigo.movement", res_id: item.id, views: [[false, "form"]], target: "current" })}><td className="fr-ref">{item.name}</td><td>{date(item.date)}</td><td>{relationName(item.partner_id)}</td><td>{typeLabel[item.movement_type] || item.movement_type}</td><td className="fr-qty">{fmt(item.crate_qty)}</td><td><span className={`fr-status fr-status--${item.state}`}>{stateLabel[item.state] || item.state}</span></td></tr>)}</tbody></table></div> : <div className="fr-empty"><Icon name="boxes"/><b>Aucun mouvement pour le moment</b><span>Les opérations récentes apparaîtront ici.</span></div>}
        </Panel>
        <Panel eyebrow="ACCÈS RAPIDE" title="Actions courantes" className="fr-quick-panel">
          <div className="fr-quick-list">
            <button onClick={() => open("frigo_management.action_frigo_movements")}><i><Icon name="move"/></i><span><b>Créer un mouvement</b><small>Entrées, sorties et ventes</small></span><Icon name="arrow"/></button>
            <button onClick={() => open("frigo_management.action_frigo_locations")}><i><Icon name="boxes"/></i><span><b>Consulter le stock</b><small>Lots et emplacements clients</small></span><Icon name="arrow"/></button>
            <button onClick={() => open("frigo_management.action_frigo_contracts")}><i><Icon name="snow"/></i><span><b>Gérer les contrats</b><small>Locations et prêts de caisses</small></span><Icon name="arrow"/></button>
            <button onClick={() => open("frigo_management.action_frigo_payments")}><i><Icon name="wallet"/></i><span><b>Enregistrer un règlement</b><small>Paiements et encaissements</small></span><Icon name="arrow"/></button>
          </div>
        </Panel>
      </div>
    </>}
    <footer className="fr-footer"><span>FRIGO <b>MANAGEMENT</b></span><span>Interface React · Données et sécurité Odoo</span></footer>
  </main>;
}

export function mount(element, services) {
  const root = createRoot(element);
  root.render(<FrigoApp orm={services.orm} action={services.action}/>);
  return () => root.unmount();
}
