import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Edit3, KeyRound, Plus, Search, ShieldCheck, Trash2, Users, X } from 'lucide-react';
import { User, Page, Role } from '../types';
import { authService } from '../services/authService';
import AddUserModal from './AddUserModal';

const pageLabels: Record<Page, string> = {
  dashboard: 'Tableau de bord', clients: 'Clients', products: 'Produits', rooms: 'Chambres',
  locations: 'Locations', factures: 'Factures', reports: 'Rapports', settings: 'Paramètres',
  users: 'Utilisateurs', stock: 'Stock', contrats: 'Contrats', reglements: 'Paiements'
};

const UsersPage: React.FC = () => {
  const [users, setUsers] = useState<User[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [userToEdit, setUserToEdit] = useState<User | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'admin' | 'user'>('all');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const currentUser = authService.getCurrentUser();

  const fetchData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      setUsers(await authService.getUsers());
    } catch (err: any) {
      setError(err.message || 'Impossible de charger les utilisateurs.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  const stats = useMemo(() => ({
    total: users.length,
    admins: users.filter(user => user.role === Role.admin).length,
    standard: users.filter(user => user.role !== Role.admin).length
  }), [users]);

  const filteredUsers = useMemo(() => users.filter(user => {
    const matchesQuery = user.email.toLowerCase().includes(query.trim().toLowerCase());
    const matchesRole = filter === 'all' || (filter === 'admin' ? user.role === Role.admin : user.role !== Role.admin);
    return matchesQuery && matchesRole;
  }), [users, query, filter]);

  const handleOpenModal = (user: User | null = null) => {
    setUserToEdit(user);
    setIsModalOpen(true);
  };
  const handleCloseModal = () => { setUserToEdit(null); setIsModalOpen(false); };
  const handleSaveUser = async () => {
    handleCloseModal();
    setNotice({ type: 'success', message: 'Le compte utilisateur a été enregistré.' });
    await fetchData();
  };

  const handleDeleteUser = async (user: User) => {
    if (user.id === currentUser?.id) {
      setNotice({ type: 'error', message: 'Vous ne pouvez pas supprimer votre propre compte depuis cette session.' });
      return;
    }
    if (user.role === Role.admin && stats.admins <= 1) {
      setNotice({ type: 'error', message: 'Le dernier administrateur ne peut pas être supprimé.' });
      return;
    }
    const confirmed = window.confirm(`Supprimer le compte ${user.email} ? Cette action est définitive.`);
    if (!confirmed) return;
    setDeletingId(user.id);
    setNotice(null);
    try {
      await authService.deleteUser(user.id);
      setNotice({ type: 'success', message: `Le compte ${user.email} a été supprimé.` });
      await fetchData();
    } catch (err: any) {
      setNotice({ type: 'error', message: err.message || 'La suppression a échoué.' });
    } finally {
      setDeletingId(null);
    }
  };

  if (isLoading) return <div className="flex min-h-[45vh] items-center justify-center"><div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 text-sm text-slate-600 shadow-sm"><span className="h-5 w-5 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />Chargement des comptes…</div></div>;
  if (error) return <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800"><div className="flex items-center gap-2 font-semibold"><AlertTriangle size={18} /> Impossible de charger les utilisateurs</div><p className="mt-1">{error}</p><button type="button" onClick={fetchData} className="mt-3 rounded-lg bg-rose-700 px-3 py-2 font-semibold text-white hover:bg-rose-800">Réessayer</button></div>;

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-8">
      <header className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-950 via-blue-950 to-indigo-900 px-6 py-7 text-white shadow-lg sm:px-8">
        <div className="absolute -right-10 -top-20 h-56 w-56 rounded-full border-[24px] border-white/5" />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div><div className="mb-2 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold text-blue-100"><ShieldCheck size={14} /> CONTRÔLE DES ACCÈS</div><h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Utilisateurs & permissions</h1><p className="mt-2 max-w-xl text-sm text-blue-100/80">Gérez les comptes de votre équipe et attribuez à chacun les accès nécessaires.</p></div>
          <button type="button" onClick={() => handleOpenModal()} className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-3 text-sm font-bold text-blue-900 shadow-sm hover:bg-blue-50"><Plus size={18} /> Ajouter un utilisateur</button>
        </div>
      </header>

      {notice && <div role="status" className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${notice.type === 'success' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-800'}`}><span>{notice.message}</span><button type="button" onClick={() => setNotice(null)} aria-label="Fermer" className="opacity-60 hover:opacity-100"><X size={16} /></button></div>}

      <section className="grid gap-3 sm:grid-cols-3">
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-center justify-between"><span className="text-sm font-medium text-slate-500">Comptes au total</span><Users size={20} className="text-blue-600" /></div><p className="mt-2 text-3xl font-bold tracking-tight text-slate-900">{stats.total}</p><p className="mt-1 text-xs text-slate-400">Comptes enregistrés</p></article>
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-center justify-between"><span className="text-sm font-medium text-slate-500">Administrateurs</span><ShieldCheck size={20} className="text-violet-600" /></div><p className="mt-2 text-3xl font-bold tracking-tight text-slate-900">{stats.admins}</p><p className="mt-1 text-xs text-slate-400">Accès complet à l’application</p></article>
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-center justify-between"><span className="text-sm font-medium text-slate-500">Utilisateurs</span><KeyRound size={20} className="text-cyan-600" /></div><p className="mt-2 text-3xl font-bold tracking-tight text-slate-900">{stats.standard}</p><p className="mt-1 text-xs text-slate-400">Accès selon les permissions</p></article>
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div><h2 className="font-semibold text-slate-900">Annuaire des comptes</h2><p className="mt-1 text-xs text-slate-500">{filteredUsers.length} résultat(s) sur {users.length}</p></div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative"><Search size={16} className="absolute left-3 top-3 text-slate-400" /><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Rechercher un e-mail…" className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-sm outline-none focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/10 sm:w-64" /></div>
            <div className="flex rounded-xl bg-slate-100 p-1">{([{id:'all',label:'Tous'},{id:'admin',label:'Admins'},{id:'user',label:'Utilisateurs'}] as const).map(item => <button key={item.id} type="button" onClick={() => setFilter(item.id)} className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${filter === item.id ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>{item.label}</button>)}</div>
          </div>
        </div>
        {filteredUsers.length ? <div className="divide-y divide-slate-100">
          {filteredUsers.map(user => {
            const isSelf = user.id === currentUser?.id;
            const isLastAdmin = user.role === Role.admin && stats.admins <= 1;
            const accessCount = Object.entries(user.permissions || {}).filter(([key, value]) => key !== 'dashboard' && value === true).length;
            return <article key={user.id} className="flex flex-col gap-3 px-4 py-4 transition hover:bg-slate-50/70 sm:flex-row sm:items-center sm:px-5">
              <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-sm font-bold ${user.role === Role.admin ? 'bg-violet-100 text-violet-700' : 'bg-blue-100 text-blue-700'}`}>{user.email.slice(0, 1).toUpperCase()}</div>
              <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><p className="truncate text-sm font-semibold text-slate-900">{user.email}</p>{isSelf && <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700">Vous</span>}</div><p className="mt-1 text-xs text-slate-500">{user.role === Role.admin ? 'Accès complet à toutes les rubriques' : `${accessCount} rubrique(s) autorisée(s)`}</p></div>
              <span className={`inline-flex w-fit items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ${user.role === Role.admin ? 'bg-violet-50 text-violet-700' : 'bg-cyan-50 text-cyan-800'}`}>{user.role === Role.admin ? <ShieldCheck size={13} /> : <KeyRound size={13} />}{user.role === Role.admin ? 'Administrateur' : 'Utilisateur'}</span>
              <div className="flex items-center gap-2 sm:ml-3"><button type="button" onClick={() => handleOpenModal(user)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700"><Edit3 size={14} /> Modifier</button><button type="button" onClick={() => handleDeleteUser(user)} disabled={Boolean(deletingId) || isSelf || isLastAdmin} title={isSelf ? 'Vous ne pouvez pas supprimer votre compte actif' : isLastAdmin ? 'Le dernier administrateur est protégé' : 'Supprimer ce compte'} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-rose-600 hover:border-rose-200 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-35"><Trash2 size={14} />{deletingId === user.id ? 'Suppression…' : 'Supprimer'}</button></div>
            </article>;
          })}
        </div> : <div className="px-5 py-14 text-center"><div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400"><Search size={21} /></div><p className="mt-3 text-sm font-semibold text-slate-800">Aucun utilisateur trouvé</p><p className="mt-1 text-xs text-slate-500">Modifiez votre recherche ou votre filtre.</p></div>}
        <div className="flex items-start gap-2 border-t border-slate-100 bg-slate-50 px-4 py-3 text-xs leading-5 text-slate-500 sm:px-5"><Check size={15} className="mt-0.5 shrink-0 text-emerald-600" />Les permissions sont également contrôlées par le serveur. Le dernier administrateur et le compte actuellement connecté sont protégés contre la suppression.</div>
      </section>

      {isModalOpen && <AddUserModal isOpen={isModalOpen} onClose={handleCloseModal} onSave={handleSaveUser} userToEdit={userToEdit} users={users} />}
    </div>
  );
};

export default UsersPage;
