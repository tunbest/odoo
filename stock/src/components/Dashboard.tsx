import React from 'react';
import {
  Activity, ArrowDownToLine, ArrowUpRight, Boxes, CircleDollarSign,
  ClipboardList, Package, Snowflake, TrendingUp, Users, Wallet, Warehouse,
  AlertTriangle, CheckCircle2, Clock3
} from 'lucide-react';
import { Location, Invoice, Movement, MovementType, Settings, Client, Room, Reglement, Contract } from '../types';
import { calculateMonthlyRent } from '../utils/paymentUtils';

interface DashboardProps {
  locations: Location[];
  clients: Client[];
  invoices: Invoice[];
  rooms: Room[];
  settings: Settings;
  movements: Movement[];
  reglements: Reglement[];
  contracts: Contract[];
}

const money = (value: number, currency: string) =>
  `${Math.round(value).toLocaleString('fr-FR')} ${currency || 'DT'}`;

const Dashboard: React.FC<DashboardProps> = ({
  locations, clients, invoices, rooms, settings, movements, reglements, contracts
}) => {
  const activeLocations = locations.filter(item => item.status === 'En cours');

  const metrics = React.useMemo(() => {
    const totalCrates = activeLocations.reduce((sum, item) => sum + (Number(item.nbCaisse) || 0), 0);
    const capacity = rooms.reduce((sum, room) => sum + (Number(room.nbCaisse) || 0), 0);
    const activeClients = new Set(activeLocations.map(item => item.clientId)).size;
    const sales = movements
      .filter(item => item.type === MovementType.Sale)
      .reduce((sum, item) => sum + (Number((item as any).montantTotal) || 0), 0);
    const rental = movements
      .filter(item => item.type === MovementType.LocationOut)
      .reduce((sum, item) => sum + (Number((item as any).montantTotal ?? (item as any).loyer) || 0), 0);
    const outstanding = movements
      .filter(item => [MovementType.Sale, MovementType.LocationOut, MovementType.EmptyCratesOut].includes(item.type as any))
      .reduce((sum, item) => {
        const total = Number((item as any).montantTotal ?? (item as any).loyer ?? 0);
        const paid = reglements.filter(payment => payment.invoiceId === item.id)
          .reduce((amount, payment) => amount + (Number(payment.amount) || 0), 0);
        return sum + Math.max(0, total - paid);
      }, 0);
    const currentRentEstimate = activeLocations.reduce((sum, item) => {
      if (!item.entryDate) return sum;
      const amount = calculateMonthlyRent(
        item.entryDate,
        Number(item.nbCaisse) || 0,
        Number(settings.rentPerCratePerDay) || 0,
        Number(settings.rentIncreaseRate) || 0,
        Number(settings.increaseStartMonth) || 0
      );
      return sum + (Number.isFinite(amount) ? amount : 0);
    }, 0);
    return {
      totalCrates, capacity, occupancy: capacity > 0 ? Math.min(100, Math.round(totalCrates / capacity * 100)) : 0,
      activeClients, sales, rental, outstanding, currentRentEstimate,
      activeContracts: contracts.filter(item => item.status === 'Actif').length
    };
  }, [activeLocations, rooms, movements, reglements, settings, contracts]);

  const roomCards = React.useMemo(() => rooms.map(room => {
    const occupied = activeLocations
      .filter(location => location.roomId === room.id)
      .reduce((sum, location) => sum + (Number(location.nbCaisse) || 0), 0);
    const capacity = Number(room.nbCaisse) || 0;
    const rate = capacity > 0 ? Math.round(occupied / capacity * 100) : 0;
    return { ...room, occupied, capacity, rate, available: Math.max(0, capacity - occupied) };
  }), [rooms, activeLocations]);

  const recentMovements = React.useMemo(() => [...movements]
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .slice(0, 6), [movements]);

  const clientName = (id: string) => {
    const client = clients.find(item => item.id === id);
    return client ? `${client.nom} ${client.prenom}` : 'Client';
  };
  const movementLabel = (type: MovementType) => {
    if (type === MovementType.Sale) return 'Vente';
    if (type === MovementType.LocationIn) return 'Entrée en location';
    if (type === MovementType.LocationOut) return 'Fin de location';
    if (type === MovementType.EmptyCratesReturn) return 'Retour de caisses';
    return 'Sortie de caisses vides';
  };
  const movementTone = (type: MovementType) => type === MovementType.Sale
    ? 'bg-emerald-50 text-emerald-700'
    : type === MovementType.LocationIn ? 'bg-blue-50 text-blue-700'
    : type === MovementType.LocationOut ? 'bg-violet-50 text-violet-700'
    : 'bg-slate-100 text-slate-600';

  const currency = settings.currencySymbol || 'DT';

  const cards = [
    { label: 'Stock en chambres', value: metrics.totalCrates.toLocaleString('fr-FR'), detail: `sur ${metrics.capacity.toLocaleString('fr-FR')} caisses de capacité`, icon: Boxes, tone: 'blue' },
    { label: 'Occupation globale', value: `${metrics.occupancy}%`, detail: 'Capacité actuellement utilisée', icon: Snowflake, tone: 'cyan' },
    { label: 'Clients actifs', value: String(metrics.activeClients), detail: 'Avec du stock en cours', icon: Users, tone: 'violet' },
    { label: 'Contrats actifs', value: String(metrics.activeContracts), detail: 'Locations et prêts en cours', icon: ClipboardList, tone: 'amber' }
  ] as const;

  const toneStyles: Record<string, string> = {
    blue: 'bg-blue-50 text-blue-700', cyan: 'bg-cyan-50 text-cyan-700',
    violet: 'bg-violet-50 text-violet-700', amber: 'bg-amber-50 text-amber-700'
  };

  return (
    <div className="space-y-6 pb-10">
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-950 via-blue-950 to-cyan-900 p-6 sm:p-8 text-white shadow-xl">
        <div className="absolute -right-12 -top-20 h-64 w-64 rounded-full border-[28px] border-white/5" />
        <div className="absolute right-24 -bottom-28 h-64 w-64 rounded-full bg-cyan-400/10 blur-2xl" />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold tracking-wide text-cyan-100">
              <Activity size={14} /> PILOTAGE DE VOTRE ACTIVITÉ
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Bonjour, voici votre activité.</h1>
            <p className="mt-2 max-w-xl text-sm sm:text-base text-blue-100/80">
              Location, ventes et chambres froides réunies dans un seul espace de pilotage.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:min-w-[310px]">
            <div className="rounded-2xl border border-white/10 bg-white/10 p-4 backdrop-blur">
              <p className="text-xs text-blue-100/70">Ventes enregistrées</p>
              <p className="mt-1 text-xl font-bold">{money(metrics.sales, currency)}</p>
              <div className="mt-2 flex items-center gap-1 text-xs text-emerald-300"><TrendingUp size={13} /> Cumul des ventes</div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/10 p-4 backdrop-blur">
              <p className="text-xs text-blue-100/70">Locations facturées</p>
              <p className="mt-1 text-xl font-bold">{money(metrics.rental, currency)}</p>
              <div className="mt-2 flex items-center gap-1 text-xs text-cyan-200"><Warehouse size={13} /> Fin de location</div>
            </div>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map(card => {
          const Icon = card.icon;
          return (
            <article key={card.label} className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-slate-500">{card.label}</p>
                  <p className="mt-2 text-3xl font-bold tracking-tight text-slate-900">{card.value}</p>
                  <p className="mt-1 text-xs text-slate-400">{card.detail}</p>
                </div>
                <span className={`rounded-xl p-3 ${toneStyles[card.tone]}`}><Icon size={21} /></span>
              </div>
            </article>
          );
        })}
      </section>

      <section className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Occupation des chambres froides</h2>
              <p className="mt-1 text-sm text-slate-500">Visualisez la capacité utilisée et l'espace disponible.</p>
            </div>
            <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">{roomCards.length} chambre(s)</span>
          </div>
          {roomCards.length ? (
            <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-2">
              {roomCards.map(room => (
                <div key={room.id} className="rounded-xl border border-slate-100 bg-slate-50/80 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="rounded-xl bg-cyan-100 p-2.5 text-cyan-800"><Snowflake size={19} /></span>
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-800">{room.nom}</p>
                        <p className="text-xs text-slate-500">{room.occupied.toLocaleString('fr-FR')} / {room.capacity.toLocaleString('fr-FR')} caisses</p>
                      </div>
                    </div>
                    <span className={`text-sm font-bold ${room.rate >= 90 ? 'text-rose-600' : room.rate >= 70 ? 'text-amber-600' : 'text-emerald-600'}`}>{room.rate}%</span>
                  </div>
                  <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-slate-200">
                    <div className={`h-full rounded-full transition-all ${room.rate >= 90 ? 'bg-rose-500' : room.rate >= 70 ? 'bg-amber-400' : 'bg-cyan-500'}`} style={{ width: `${room.rate}%` }} />
                  </div>
                  <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                    <span>{room.available.toLocaleString('fr-FR')} caisses disponibles</span>
                    {room.rate >= 90
                      ? <span className="inline-flex items-center gap-1 font-semibold text-rose-600"><AlertTriangle size={12} /> Presque pleine</span>
                      : <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCircle2 size={12} /> Capacité disponible</span>}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="mt-5 rounded-xl border border-dashed border-slate-200 p-8 text-center text-sm text-slate-500">
              Aucune chambre froide enregistrée pour le moment.
            </div>
          )}
        </article>

        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-bold text-slate-900">Suivi financier</h2>
          <p className="mt-1 text-sm text-slate-500">Vue synthétique des encaissements à suivre.</p>
          <div className="mt-5 space-y-4">
            <div className="flex items-center gap-3">
              <span className="rounded-xl bg-emerald-50 p-2.5 text-emerald-700"><CircleDollarSign size={19} /></span>
              <div className="min-w-0 flex-1"><p className="text-xs text-slate-500">Ventes cumulées</p><p className="font-bold text-slate-900">{money(metrics.sales, currency)}</p></div>
            </div>
            <div className="flex items-center gap-3">
              <span className="rounded-xl bg-violet-50 p-2.5 text-violet-700"><Warehouse size={19} /></span>
              <div className="min-w-0 flex-1"><p className="text-xs text-slate-500">Locations facturées</p><p className="font-bold text-slate-900">{money(metrics.rental, currency)}</p></div>
            </div>
            <div className="flex items-center gap-3">
              <span className="rounded-xl bg-amber-50 p-2.5 text-amber-700"><Wallet size={19} /></span>
              <div className="min-w-0 flex-1"><p className="text-xs text-slate-500">Reste à encaisser</p><p className="font-bold text-slate-900">{money(metrics.outstanding, currency)}</p></div>
            </div>
            <div className="rounded-xl bg-blue-50 p-4">
              <p className="text-xs font-medium text-blue-700">Estimation du loyer mensuel en cours</p>
              <p className="mt-1 text-xl font-bold text-blue-950">{money(metrics.currentRentEstimate, currency)}</p>
              <p className="mt-1 text-xs text-blue-700/70">Calcul estimatif à partir des locations actives.</p>
            </div>
          </div>
        </article>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Dernières opérations</h2>
            <p className="mt-1 text-sm text-slate-500">Les mouvements récents de votre activité.</p>
          </div>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">6 dernières</span>
        </div>
        {recentMovements.length ? (
          <div className="mt-4 divide-y divide-slate-100">
            {recentMovements.map(movement => (
              <div key={movement.id} className="flex flex-wrap items-center gap-3 py-3">
                <span className={`rounded-xl p-2.5 ${movement.type === MovementType.Sale ? 'bg-emerald-50 text-emerald-700' : 'bg-blue-50 text-blue-700'}`}>
                  {movement.type === MovementType.Sale ? <ArrowUpRight size={18} /> : <ArrowDownToLine size={18} />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-slate-800">{movementLabel(movement.type)}</p>
                  <p className="text-xs text-slate-500">{clientName(movement.clientId)} · {new Date(movement.date).toLocaleDateString('fr-FR')}</p>
                </div>
                <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${movementTone(movement.type)}`}>{movementLabel(movement.type)}</span>
                <span className="min-w-[100px] text-right text-sm font-bold text-slate-800">
                  {(movement as any).montantTotal || (movement as any).loyer
                    ? money(Number((movement as any).montantTotal ?? (movement as any).loyer), currency)
                    : `${Number(movement.nbCaisse) || 0} caisses`}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div className="mt-4 rounded-xl border border-dashed border-slate-200 p-8 text-center text-sm text-slate-500">
            Aucune opération enregistrée. Les nouvelles entrées, ventes et locations apparaîtront ici.
          </div>
        )}
      </section>
    </div>
  );
};

export default Dashboard;
