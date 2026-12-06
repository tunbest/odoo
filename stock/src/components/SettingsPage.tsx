import React, { useEffect, useMemo, useState } from 'react';
import { Building2, Check, ChevronDown, CircleDollarSign, Database, FileSignature, Globe, Info, Loader2, Save, ShieldCheck, Snowflake, Upload, Wallet } from 'lucide-react';
import { Settings } from '../types';
import { settingsService } from '../services/settingsService';
import SignaturePad from './SignaturePad';

interface SettingsPageProps {
  settings: Settings;
  onSave: () => void;
  hasEntries?: boolean;
}

const inputClass = 'mt-1.5 block w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/10';
const labelClass = 'block text-sm font-medium text-slate-700';

const SettingsPage: React.FC<SettingsPageProps> = ({ settings, onSave, hasEntries = false }) => {
  const isProduction = import.meta.env.PROD;
  const [currentSettings, setCurrentSettings] = useState<Settings>(settings);
  const [isSaving, setIsSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [dbStatus, setDbStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [isSavingDb, setIsSavingDb] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [dbConfig, setDbConfig] = useState({ DB_HOST: '', DB_PORT: '5432', DB_USER: '', DB_PASSWORD: '', DB_DATABASE: '' });

  useEffect(() => setCurrentSettings(settings), [settings]);

  useEffect(() => {
    if (isProduction) return;
    settingsService.getDbConfig().then(config => {
      if (config) setDbConfig({
        DB_HOST: config.DB_HOST || '', DB_PORT: config.DB_PORT || '5432',
        DB_USER: config.DB_USER || '', DB_PASSWORD: config.DB_PASSWORD || '', DB_DATABASE: config.DB_DATABASE || ''
      });
    }).catch(error => console.error('Failed to load local DB config', error));
  }, [isProduction]);

  const dirty = useMemo(() => JSON.stringify(currentSettings) !== JSON.stringify(settings), [currentSettings, settings]);
  const currency = currentSettings.currencySymbol || 'DT';
  const updateField = (name: keyof Settings, value: string | number) => {
    setCurrentSettings(previous => ({ ...previous, [name]: value }));
    setNotice(null);
  };
  const handleTextChange = (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = event.target;
    const numericFields = ['cautionPerCrate', 'emptyCrateWeight', 'taxRate', 'rentPerCratePerDay', 'totalAvailableCrates', 'rentIncreaseRate', 'increaseStartMonth'];
    updateField(name as keyof Settings, numericFields.includes(name) ? (value === '' ? 0 : Number(value)) : value);
  };
  const handleLogoChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setNotice({ type: 'error', message: 'Utilisez un logo PNG, JPG ou WebP.' });
      return;
    }
    if (file.size > 1_000_000) {
      setNotice({ type: 'error', message: 'Le logo doit peser moins de 1 Mo.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => updateField('companyLogo', String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  const handleSave = async () => {
    if (!currentSettings.companyName?.trim()) {
      setNotice({ type: 'error', message: 'Le nom de l’entreprise est obligatoire.' });
      return;
    }
    if (currentSettings.taxRate < 0 || currentSettings.taxRate > 100) {
      setNotice({ type: 'error', message: 'Le taux de TVA doit être compris entre 0 et 100 %.' });
      return;
    }
    if (Object.entries(currentSettings).some(([key, value]) => typeof value === 'number' && (!Number.isFinite(value) || value < 0))) {
      setNotice({ type: 'error', message: 'Les montants et quantités doivent être des nombres positifs.' });
      return;
    }
    setIsSaving(true);
    setNotice(null);
    try {
      await settingsService.saveSettings(currentSettings);
      onSave();
      setNotice({ type: 'success', message: 'Les paramètres de l’entreprise ont été enregistrés.' });
    } catch (error: any) {
      setNotice({ type: 'error', message: error.message || 'Impossible d’enregistrer les paramètres.' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDbConfigChange = (event: React.ChangeEvent<HTMLInputElement>) =>
    setDbConfig(previous => ({ ...previous, [event.target.name]: event.target.value }));

  const handleSaveDbConfig = async () => {
    setIsSavingDb(true);
    setDbStatus(null);
    try {
      const result = await settingsService.saveDbConfig(dbConfig);
      setDbStatus({ ok: true, message: result.message || 'Configuration enregistrée. Redémarrez le serveur.' });
    } catch (error: any) {
      setDbStatus({ ok: false, message: error.message || 'Impossible d’enregistrer la configuration.' });
    } finally {
      setIsSavingDb(false);
    }
  };

  const handleTestConnection = async () => {
    setIsTesting(true);
    setDbStatus(null);
    try {
      setDbStatus(await settingsService.testDbConnection(dbConfig));
    } catch (error: any) {
      setDbStatus({ ok: false, message: error.message || 'Connexion impossible.' });
    } finally {
      setIsTesting(false);
    }
  };

  const Field: React.FC<{ label: string; children: React.ReactNode; hint?: string }> = ({ label, children, hint }) => (
    <div><label className={labelClass}>{label}</label>{children}{hint && <p className="mt-1.5 text-xs text-slate-400">{hint}</p>}</div>
  );

  const Section: React.FC<{ icon: React.ReactNode; title: string; description: string; children: React.ReactNode }> = ({ icon, title, description, children }) => (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
        <span className="rounded-xl bg-blue-50 p-2.5 text-blue-700">{icon}</span>
        <div><h2 className="font-semibold text-slate-900">{title}</h2><p className="mt-0.5 text-xs text-slate-500">{description}</p></div>
      </div>
      <div className="p-5 sm:p-6">{children}</div>
    </section>
  );

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-24">
      <header className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-950 via-blue-950 to-cyan-900 px-6 py-7 text-white shadow-lg sm:px-8">
        <div className="absolute -right-10 -top-20 h-56 w-56 rounded-full border-[24px] border-white/5" />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold text-cyan-100"><ShieldCheck size={14} /> ESPACE ADMINISTRATEUR</div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Paramètres de Stock</h1>
            <p className="mt-2 max-w-xl text-sm text-blue-100/80">Configurez votre entreprise, vos tarifs de location et les règles de facturation.</p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-white/10 px-4 py-3 backdrop-blur">
            <p className="text-xs text-blue-100/70">État de configuration</p>
            <p className="mt-1 flex items-center gap-2 text-sm font-semibold"><Check size={16} className="text-emerald-300" /> Paramètres disponibles</p>
          </div>
        </div>
      </header>

      {hasEntries && <div className="flex items-start gap-3 rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-sm text-blue-800"><Info size={18} className="mt-0.5 shrink-0" /><p>Votre base contient déjà des opérations. Modifier les tarifs ne réécrit pas les anciennes opérations ; les nouveaux calculs utiliseront les paramètres enregistrés.</p></div>}
      {notice && <div role="status" className={`rounded-xl border px-4 py-3 text-sm font-medium ${notice.type === 'success' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-800'}`}>{notice.message}</div>}

      <Section icon={<Building2 size={20} />} title="Identité de l’entreprise" description="Informations affichées sur les documents, contrats et factures.">
        <div className="grid gap-5 md:grid-cols-2">
          <Field label="Nom de l’entreprise"><input className={inputClass} name="companyName" value={currentSettings.companyName || ''} onChange={handleTextChange} maxLength={255} required placeholder="Nom de votre société" /></Field>
          <Field label="Matricule fiscal"><input className={inputClass} name="fiscalId" value={currentSettings.fiscalId || ''} onChange={handleTextChange} maxLength={255} placeholder="Identifiant fiscal" /></Field>
          <div className="md:col-span-2"><Field label="Adresse"><textarea className={inputClass} name="companyAddress" value={currentSettings.companyAddress || ''} onChange={handleTextChange} rows={2} maxLength={2000} placeholder="Adresse complète" /></Field></div>
          <Field label="Téléphone"><input className={inputClass} name="companyPhone" value={currentSettings.companyPhone || ''} onChange={handleTextChange} maxLength={80} placeholder="+216 ..." /></Field>
          <Field label="E-mail professionnel"><input className={inputClass} type="email" name="companyEmail" value={currentSettings.companyEmail || ''} onChange={handleTextChange} maxLength={254} placeholder="contact@entreprise.com" /></Field>
          <Field label="Site web"><div className="relative"><Globe size={16} className="absolute left-3 top-4 text-slate-400" /><input className={inputClass + ' pl-9'} name="companyWebsite" value={currentSettings.companyWebsite || ''} onChange={handleTextChange} maxLength={255} placeholder="https://..." /></div></Field>
          <Field label="Logo (PNG, JPG ou WebP)" hint="Image de 1 Mo maximum. Elle sera utilisée sur les documents.">
            <label className="mt-1.5 flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-4 text-sm font-medium text-slate-600 hover:border-blue-400 hover:bg-blue-50"><Upload size={17} /> Choisir un logo<input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleLogoChange} className="sr-only" /></label>
            {currentSettings.companyLogo && <div className="mt-3 flex items-center gap-3 rounded-xl border border-slate-100 p-3"><img src={currentSettings.companyLogo} alt="Aperçu du logo" className="h-14 max-w-40 object-contain" /><button type="button" onClick={() => updateField('companyLogo', '')} className="text-xs font-semibold text-rose-600 hover:text-rose-700">Supprimer le logo</button></div>}
          </Field>
          <div className="md:col-span-2"><Field label="Signature de l’entreprise" hint="Signature intégrée aux contrats générés."><div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-3"><SignaturePad onSave={signature => updateField('companySignature', signature)} height="130px" />{currentSettings.companySignature && <div className="mt-3 border-t border-slate-200 pt-3"><p className="mb-2 text-xs text-slate-500">Signature enregistrée</p><img src={currentSettings.companySignature} alt="Signature de l’entreprise" className="h-12 object-contain" /><button type="button" onClick={() => updateField('companySignature', '')} className="mt-2 text-xs font-semibold text-rose-600">Effacer la signature</button></div>}</div></Field></div>
        </div>
      </Section>

      <Section icon={<Snowflake size={20} />} title="Tarification & chambres froides" description="Paramètres appliqués aux ventes, locations et mouvements à venir.">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Devise"><input className={inputClass} name="currencySymbol" value={currency} onChange={handleTextChange} maxLength={10} placeholder="DT, €, TND..." /></Field>
          <Field label="TVA (%)"><input className={inputClass} type="number" min="0" max="100" step="0.1" name="taxRate" value={currentSettings.taxRate ?? 0} onChange={handleTextChange} /></Field>
          <Field label="Loyer de base par caisse"><div className="relative"><input className={inputClass + ' pr-12'} type="number" min="0" step="0.001" name="rentPerCratePerDay" value={currentSettings.rentPerCratePerDay ?? 0} onChange={handleTextChange} /><span className="absolute right-3 top-3.5 text-xs text-slate-400">{currency}</span></div></Field>
          <Field label="Caution par caisse"><div className="relative"><input className={inputClass + ' pr-12'} type="number" min="0" step="0.01" name="cautionPerCrate" value={currentSettings.cautionPerCrate ?? 0} onChange={handleTextChange} /><span className="absolute right-3 top-3.5 text-xs text-slate-400">{currency}</span></div></Field>
          <Field label="Poids caisse vide (kg)"><input className={inputClass} type="number" min="0" step="0.01" name="emptyCrateWeight" value={currentSettings.emptyCrateWeight ?? 0} onChange={handleTextChange} /></Field>
          <Field label="Parc total de caisses"><input className={inputClass} type="number" min="0" step="1" name="totalAvailableCrates" value={currentSettings.totalAvailableCrates ?? 0} onChange={handleTextChange} /></Field>
          <Field label="Hausse mensuelle du loyer"><div className="relative"><input className={inputClass + ' pr-12'} type="number" min="0" step="0.01" name="rentIncreaseRate" value={currentSettings.rentIncreaseRate ?? 0} onChange={handleTextChange} /><span className="absolute right-3 top-3.5 text-xs text-slate-400">{currency}</span></div></Field>
          <Field label="Mois de début de hausse"><select className={inputClass} name="increaseStartMonth" value={currentSettings.increaseStartMonth ?? 0} onChange={event => updateField('increaseStartMonth', Number(event.target.value))}><option value={0}>Janvier</option><option value={1}>Février</option><option value={2}>Mars</option><option value={3}>Avril</option><option value={4}>Mai</option><option value={5}>Juin</option><option value={6}>Juillet</option><option value={7}>Août</option><option value={8}>Septembre</option><option value={9}>Octobre</option><option value={10}>Novembre</option><option value={11}>Décembre</option></select></Field>
          <div className="rounded-xl border border-cyan-100 bg-cyan-50 p-4 sm:col-span-2 lg:col-span-1"><div className="flex items-center gap-2 text-sm font-semibold text-cyan-900"><CircleDollarSign size={17} /> Aperçu du tarif</div><p className="mt-2 text-xs leading-5 text-cyan-800">Loyer de base : <strong>{Number(currentSettings.rentPerCratePerDay || 0).toLocaleString('fr-FR')} {currency}</strong> par caisse. Hausse mensuelle : <strong>{Number(currentSettings.rentIncreaseRate || 0).toLocaleString('fr-FR')} {currency}</strong> à partir du mois choisi.</p></div>
        </div>
      </Section>

      <Section icon={<FileSignature size={20} />} title="Règles de gestion" description="Repères de configuration pour les opérations commerciales.">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-slate-100 bg-slate-50 p-4"><div className="flex items-center gap-2 text-sm font-semibold text-slate-800"><Wallet size={17} className="text-blue-600" /> Caution et retours</div><p className="mt-1 text-xs leading-5 text-slate-500">La caution par caisse sert de référence pour les nouvelles opérations de sortie et de retour de caisses.</p></div>
          <div className="rounded-xl border border-slate-100 bg-slate-50 p-4"><div className="flex items-center gap-2 text-sm font-semibold text-slate-800"><Snowflake size={17} className="text-cyan-600" /> Capacité globale</div><p className="mt-1 text-xs leading-5 text-slate-500">Le parc total de caisses est un paramètre général. La capacité de chaque chambre se règle dans le module Chambres.</p></div>
        </div>
      </Section>

      <details className="group overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 sm:px-6">
          <div className="flex items-center gap-3"><span className="rounded-xl bg-slate-100 p-2.5 text-slate-600"><Database size={20} /></span><div><h2 className="font-semibold text-slate-900">Configuration technique</h2><p className="mt-0.5 text-xs text-slate-500">Connexion PostgreSQL et diagnostic (administrateurs uniquement)</p></div></div>
          <ChevronDown size={18} className="text-slate-400 transition group-open:rotate-180" />
        </summary>
        <div className="border-t border-slate-100 p-5 sm:p-6">
          {isProduction ? <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800"><Info size={18} className="mt-0.5 shrink-0" /><p>La base PostgreSQL de production est gérée par Docker sur le VPS. Pour protéger les données, sa connexion se configure dans les variables d’environnement du serveur, pas depuis le navigateur.</p></div> : <>
            <div className="grid gap-4 sm:grid-cols-2">
              {([{key:'DB_HOST',label:'Hôte'},{key:'DB_PORT',label:'Port'},{key:'DB_USER',label:'Utilisateur'},{key:'DB_DATABASE',label:'Base de données'},{key:'DB_PASSWORD',label:'Mot de passe'}] as const).map(field => <Field key={field.key} label={field.label}><input className={inputClass} type={field.key === 'DB_PASSWORD' ? 'password' : 'text'} name={field.key} value={dbConfig[field.key]} onChange={handleDbConfigChange} autoComplete="off" /></Field>)}
            </div>
            <div className="mt-4 flex flex-wrap gap-2"><button type="button" onClick={handleTestConnection} disabled={isTesting} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">{isTesting ? 'Test en cours…' : 'Tester la connexion'}</button><button type="button" onClick={handleSaveDbConfig} disabled={isSavingDb} className="rounded-xl bg-slate-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-900 disabled:opacity-50">{isSavingDb ? 'Enregistrement…' : 'Enregistrer la configuration'}</button></div>
            {dbStatus && <p role="status" className={`mt-3 rounded-xl p-3 text-sm ${dbStatus.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>{dbStatus.message}</p>}
          </>}
        </div>
      </details>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur sm:sticky sm:bottom-0 sm:rounded-2xl sm:border sm:shadow-lg">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          <p className="hidden text-sm text-slate-500 sm:block">{dirty ? 'Des modifications ne sont pas encore enregistrées.' : 'Vos paramètres sont à jour.'}</p>
          <button type="button" onClick={handleSave} disabled={isSaving || !dirty} className="ml-auto inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 focus:ring-4 focus:ring-blue-500/20 disabled:cursor-not-allowed disabled:bg-slate-300"><Save size={17} />{isSaving ? 'Enregistrement…' : 'Enregistrer les paramètres'}</button>
        </div>
      </div>
    </div>
  );
};

export default SettingsPage;
