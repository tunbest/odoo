import React, { useEffect, useMemo, useState } from 'react';
import { Page, PagePermissions, Role, User } from '../types';
import { authService } from '../services/authService';

interface AddUserModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: () => void;
  userToEdit: User | null;
  users: User[];
}

const pageGroups: { title: string; pages: { id: Page; label: string; description: string }[] }[] = [
  { title: 'Stock & inventaire', pages: [
    { id: 'stock', label: 'Gestion du stock', description: 'Entrées, sorties et mouvements' },
    { id: 'products', label: 'Produits', description: 'Catalogue et fiches produits' },
    { id: 'rooms', label: 'Chambres', description: 'Espaces et capacités de stockage' },
    { id: 'locations', label: 'Emplacements', description: 'Suivi des emplacements' },
  ]},
  { title: 'Gestion commerciale', pages: [
    { id: 'clients', label: 'Clients', description: 'Fiches et informations clients' },
    { id: 'contrats', label: 'Contrats', description: 'Contrats et locations' },
  ]},
  { title: 'Finance & suivi', pages: [
    { id: 'factures', label: 'Factures', description: 'Facturation et documents' },
    { id: 'reglements', label: 'Paiements', description: 'Règlements et encaissements' },
    { id: 'reports', label: 'Rapports', description: 'Indicateurs et rapports' },
  ]},
];

const selectablePages = pageGroups.flatMap(group => group.pages.map(page => page.id));
const emptyPermissions: PagePermissions = { dashboard: true };

const presets: { id: string; label: string; description: string; permissions: PagePermissions }[] = [
  { id: 'stock', label: 'Agent de stock', description: 'Stock, produits, chambres et emplacements', permissions: { dashboard: true, stock: true, products: true, rooms: true, locations: true } },
  { id: 'commercial', label: 'Gestion commerciale', description: 'Clients, contrats et suivi du stock', permissions: { dashboard: true, clients: true, contrats: true, stock: true } },
  { id: 'finance', label: 'Comptabilité', description: 'Factures, paiements et rapports', permissions: { dashboard: true, factures: true, reglements: true, reports: true, clients: true } },
  { id: 'custom', label: 'Personnalisé', description: 'Choisir précisément chaque rubrique', permissions: emptyPermissions },
];

const AddUserModal: React.FC<AddUserModalProps> = ({ isOpen, onClose, onSave, userToEdit, users }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState<Role>(Role.user);
  const [permissions, setPermissions] = useState<PagePermissions>(emptyPermissions);
  const [preset, setPreset] = useState('stock');
  const [error, setError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const isEditing = Boolean(userToEdit);

  useEffect(() => {
    if (!isOpen) return;
    setEmail(userToEdit?.email || '');
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setRole(userToEdit?.role || Role.user);
    const nextPermissions = userToEdit?.permissions || presets[0].permissions;
    setPermissions({ dashboard: true, ...nextPermissions });
    setPreset(userToEdit?.role === Role.admin ? 'custom' : 'custom');
    setError('');
    setIsSaving(false);
  }, [userToEdit, isOpen]);

  const enabledCount = useMemo(
    () => selectablePages.filter(page => permissions[page] === true).length,
    [permissions]
  );

  const passwordStrength = password.length >= 16 ? 'Très bon' : password.length >= 12 ? 'Correct' : 'Trop court';
  const passwordValid = isEditing ? !password || password.length >= 12 : password.length >= 12;

  const applyPreset = (presetId: string) => {
    setPreset(presetId);
    if (presetId !== 'custom') {
      const selected = presets.find(item => item.id === presetId);
      if (selected) setPermissions({ dashboard: true, ...selected.permissions });
    }
  };

  const togglePermission = (page: Page, enabled: boolean) => {
    setPreset('custom');
    setPermissions(previous => ({ ...previous, dashboard: true, [page]: enabled }));
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    const normalizedEmail = email.trim().toLowerCase();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setError('Saisissez une adresse e-mail valide.');
      return;
    }
    if (!passwordValid) {
      setError('Le mot de passe doit contenir au moins 12 caractères.');
      return;
    }
    if (!isEditing && password !== confirmPassword) {
      setError('Les deux mots de passe ne correspondent pas.');
      return;
    }
    if (password && password !== confirmPassword) {
      setError('Les deux mots de passe ne correspondent pas.');
      return;
    }

    if (isEditing && userToEdit?.role === Role.admin && role !== Role.admin) {
      const adminCount = users.filter(user => user.role === Role.admin).length;
      if (adminCount <= 1) {
        setError('Vous ne pouvez pas retirer le rôle du dernier administrateur.');
        return;
      }
    }

    setIsSaving(true);
    try {
      const payload = {
        email: normalizedEmail,
        role,
        permissions: role === Role.admin ? {} : { ...permissions, dashboard: true },
        ...(password ? { password } : {}),
      };
      if (isEditing && userToEdit) {
        await authService.updateUser({ ...userToEdit, ...payload });
      } else {
        await authService.addUser({ ...payload, password });
      }
      onSave();
    } catch (requestError: any) {
      setError(requestError?.message || "Impossible d'enregistrer l'utilisateur. Réessayez.");
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm sm:p-6" role="dialog" aria-modal="true" aria-labelledby="user-modal-title">
      <div className="flex max-h-[94vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-start justify-between border-b border-slate-100 px-5 py-5 sm:px-7">
          <div>
            <div className="mb-1 text-xs font-semibold uppercase tracking-[0.16em] text-blue-600">Administration · Comptes</div>
            <h2 id="user-modal-title" className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              {isEditing ? "Modifier l'utilisateur" : 'Ajouter un utilisateur'}
            </h2>
            <p className="mt-1 text-sm text-slate-500">Identité, rôle et accès aux rubriques de Stock.</p>
          </div>
          <button type="button" onClick={onClose} disabled={isSaving} aria-label="Fermer" className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2"><path d="m18 6-12 12M6 6l12 12" /></svg>
          </button>
        </div>

        <form id="user-form" onSubmit={handleSubmit} className="min-h-0 flex-1 overflow-y-auto">
          <div className="space-y-7 px-5 py-6 sm:px-7">
            <section>
              <div className="mb-4 flex items-center gap-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-sm font-bold text-blue-700">01</span>
                <div><h3 className="font-semibold text-slate-900">Informations du compte</h3><p className="text-xs text-slate-500">Adresse utilisée pour se connecter</p></div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label htmlFor="user-email" className="mb-1.5 block text-sm font-medium text-slate-700">Adresse e-mail</label>
                  <input id="user-email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={event => setEmail(event.target.value)} placeholder="nom@entreprise.com" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/10" />
                </div>
                <div>
                  <label htmlFor="user-password" className="mb-1.5 block text-sm font-medium text-slate-700">{isEditing ? 'Nouveau mot de passe' : 'Mot de passe temporaire'}</label>
                  <div className="relative">
                    <input id="user-password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" required={!isEditing} minLength={12} maxLength={256} value={password} onChange={event => setPassword(event.target.value)} placeholder={isEditing ? 'Laisser vide pour conserver' : '12 caractères minimum'} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 pr-16 text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/10" />
                    <button type="button" onClick={() => setShowPassword(value => !value)} className="absolute inset-y-0 right-3 text-xs font-semibold text-blue-700">{showPassword ? 'Masquer' : 'Afficher'}</button>
                  </div>
                  <p className={`mt-1.5 text-xs ${password && !passwordValid ? 'text-red-600' : 'text-slate-500'}`}>{password ? `Sécurité : ${passwordStrength}` : '12 caractères minimum, avec lettres et chiffres recommandés.'}</p>
                </div>
                <div>
                  <label htmlFor="user-password-confirm" className="mb-1.5 block text-sm font-medium text-slate-700">Confirmer le mot de passe</label>
                  <input id="user-password-confirm" type={showPassword ? 'text' : 'password'} autoComplete="new-password" required={!isEditing || Boolean(password)} value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} placeholder="Répéter le mot de passe" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/10" />
                  {confirmPassword && password !== confirmPassword && <p className="mt-1.5 text-xs text-red-600">Les mots de passe ne correspondent pas.</p>}
                </div>
              </div>
            </section>

            <section className="border-t border-slate-100 pt-6">
              <div className="mb-4 flex items-center gap-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-50 text-sm font-bold text-violet-700">02</span>
                <div><h3 className="font-semibold text-slate-900">Rôle et niveau d'accès</h3><p className="text-xs text-slate-500">Définissez ce que cette personne peut consulter et gérer</p></div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className={`flex cursor-pointer gap-3 rounded-xl border p-4 transition ${role === Role.user ? 'border-blue-500 bg-blue-50/60 ring-2 ring-blue-500/10' : 'border-slate-200 hover:border-slate-300'}`}>
                  <input type="radio" name="user-role" value={Role.user} checked={role === Role.user} onChange={() => setRole(Role.user)} className="mt-1 accent-blue-600" />
                  <span><span className="block text-sm font-semibold text-slate-900">Utilisateur</span><span className="mt-1 block text-xs leading-5 text-slate-500">Accès limité aux rubriques sélectionnées ci-dessous.</span></span>
                </label>
                <label className={`flex cursor-pointer gap-3 rounded-xl border p-4 transition ${role === Role.admin ? 'border-violet-500 bg-violet-50/60 ring-2 ring-violet-500/10' : 'border-slate-200 hover:border-slate-300'}`}>
                  <input type="radio" name="user-role" value={Role.admin} checked={role === Role.admin} onChange={() => setRole(Role.admin)} className="mt-1 accent-violet-600" />
                  <span><span className="block text-sm font-semibold text-slate-900">Administrateur</span><span className="mt-1 block text-xs leading-5 text-slate-500">Accès complet, gestion des comptes et des paramètres.</span></span>
                </label>
              </div>
            </section>

            {role === Role.user && (
              <section className="border-t border-slate-100 pt-6">
                <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-sm font-bold text-emerald-700">03</span>
                    <div><h3 className="font-semibold text-slate-900">Permissions par rubrique</h3><p className="text-xs text-slate-500">Le tableau de bord reste accessible à tous.</p></div>
                  </div>
                  <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">{enabledCount} accès activé{enabledCount > 1 ? 's' : ''}</span>
                </div>

                <div className="mb-4 grid gap-2 sm:grid-cols-2">
                  {presets.map(item => (
                    <button key={item.id} type="button" onClick={() => applyPreset(item.id)} className={`rounded-xl border p-3 text-left transition ${preset === item.id ? 'border-blue-500 bg-blue-50 ring-2 ring-blue-500/10' : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50'}`}>
                      <span className="block text-sm font-semibold text-slate-800">{item.label}</span>
                      <span className="mt-1 block text-xs leading-4 text-slate-500">{item.description}</span>
                    </button>
                  ))}
                </div>

                <div className="space-y-4">
                  {pageGroups.map(group => (
                    <div key={group.title} className="overflow-hidden rounded-xl border border-slate-200">
                      <div className="border-b border-slate-100 bg-slate-50 px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-slate-600">{group.title}</div>
                      <div className="grid gap-1 p-2 sm:grid-cols-2">
                        {group.pages.map(page => (
                          <label key={page.id} className="flex cursor-pointer items-start gap-3 rounded-lg px-3 py-3 hover:bg-slate-50">
                            <input type="checkbox" checked={permissions[page.id] === true} onChange={event => togglePermission(page.id, event.target.checked)} className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-blue-600" />
                            <span className="min-w-0"><span className="block text-sm font-medium text-slate-800">{page.label}</span><span className="mt-0.5 block text-xs text-slate-500">{page.description}</span></span>
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {role === Role.admin && (
              <div className="rounded-xl border border-violet-100 bg-violet-50 px-4 py-3 text-sm text-violet-900">
                <strong>Accès administrateur complet.</strong> Ce compte pourra gérer les utilisateurs, les paramètres et toutes les données de l'application.
              </div>
            )}

            {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
          </div>
        </form>

        <div className="flex flex-col-reverse gap-2 border-t border-slate-100 bg-slate-50 px-5 py-4 sm:flex-row sm:justify-end sm:px-7">
          <button type="button" onClick={onClose} disabled={isSaving} className="rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50">Annuler</button>
          <button type="submit" form="user-form" disabled={isSaving || !email.trim() || !passwordValid || (!isEditing && password !== confirmPassword) || (Boolean(password) && password !== confirmPassword)} className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50">
            {isSaving && <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />}
            {isSaving ? 'Enregistrement...' : isEditing ? 'Enregistrer les modifications' : "Créer l'utilisateur"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default AddUserModal;
