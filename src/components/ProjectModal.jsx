import React, { useState, useEffect } from 'react';
import { X, Save, FolderOpen, Trash2, FilePlus2, Clock, Film, CheckCircle2, AlertCircle, Cloud, HardDrive, RefreshCw, LogIn, LogOut, User } from 'lucide-react';
import { useDialog } from './DialogProvider.jsx';

export default function ProjectModal({
  isOpen,
  onClose,
  currentProjectName = 'Sem título',
  currentProjectId = null,
  hasVideo = false,
  onSaveProject,
  onLoadProject,
  onNewProject
}) {
  const { showConfirm } = useDialog();
  const [nameInput, setNameInput] = useState('');
  const [projects, setProjects] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [workspaceInfo, setWorkspaceInfo] = useState(null);
  const [workspaceInput, setWorkspaceInput] = useState('');
  const [migrateExisting, setMigrateExisting] = useState(true);
  const [isApplyingWorkspace, setIsApplyingWorkspace] = useState(false);
  const [showCloudConfig, setShowCloudConfig] = useState(false);
  const [googleStatus, setGoogleStatus] = useState(null);
  const [isLoggingInGoogle, setIsLoggingInGoogle] = useState(false);
  const [isSyncingDrive, setIsSyncingDrive] = useState(false);
  const [showOAuthSetup, setShowOAuthSetup] = useState(false);
  const [oauthClientId, setOauthClientId] = useState('');
  const [oauthClientSecret, setOauthClientSecret] = useState('');

  const fetchGoogleStatus = async () => {
    try {
      const res = await fetch('/api/google-auth/status');
      if (res.ok) {
        const data = await res.json();
        setGoogleStatus(data);
        return data;
      }
    } catch {}
    return null;
  };

  const fetchWorkspace = async () => {
    try {
      const res = await fetch('/api/workspace');
      if (res.ok) {
        const data = await res.json();
        setWorkspaceInfo(data);
        setWorkspaceInput(data.workspaceDir || '');
      }
    } catch {}
  };

  const fetchProjects = async () => {
    setIsLoading(true);
    try {
      const res = await fetch('/api/projects');
      if (res.ok) {
        const data = await res.json();
        setProjects(Array.isArray(data.projects) ? data.projects : []);
      }
    } catch (err) {
      console.error('Erro ao buscar projetos:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setNameInput(currentProjectName && currentProjectName !== 'Sem título' ? currentProjectName : '');
      setFeedback(null);
      fetchProjects();
      fetchWorkspace();
      fetchGoogleStatus();
    }
  }, [isOpen, currentProjectName]);

  useEffect(() => {
    if (!isOpen) return;
    const shouldPoll = isLoggingInGoogle || googleStatus?.syncStatus?.syncing;
    if (!shouldPoll) return;
    const timer = setInterval(async () => {
      const data = await fetchGoogleStatus();
      if (isLoggingInGoogle && data?.loggedIn) {
        setIsLoggingInGoogle(false);
        await fetchWorkspace();
        await fetchProjects();
        setFeedback({ type: 'success', text: `Conectado como ${data.activeAccount?.email}!` });
      }
      if (!data?.syncStatus?.syncing && googleStatus?.syncStatus?.syncing) {
        await fetchProjects();
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [isOpen, isLoggingInGoogle, googleStatus?.syncStatus?.syncing]);

  if (!isOpen) return null;

  const handleSaveSubmit = async (e) => {
    e.preventDefault();
    const trimmed = nameInput.trim();
    if (!trimmed) {
      setFeedback({ type: 'error', text: 'Digite um nome para o projeto.' });
      return;
    }
    setIsSaving(true);
    setFeedback(null);
    try {
      const result = await onSaveProject(trimmed);
      if (result?.ok) {
        setFeedback({ type: 'success', text: `Projeto "${trimmed}" salvo com sucesso!` });
        await fetchProjects();
      } else {
        setFeedback({ type: 'error', text: result?.error || 'Falha ao salvar projeto.' });
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleOpen = async (projId) => {
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projId)}`);
      if (!res.ok) {
        setFeedback({ type: 'error', text: 'Não foi possível abrir o projeto.' });
        return;
      }
      const proj = await res.json();
      onLoadProject(proj);
      onClose();
    } catch (err) {
      setFeedback({ type: 'error', text: 'Erro de rede ao abrir projeto.' });
    }
  };

  const handleDelete = async (projId, projName) => {
    const confirmed = await showConfirm({
      title: 'Excluir Projeto',
      message: `Tem certeza que deseja excluir o projeto "${projName}"?`,
      confirmText: 'Excluir',
      cancelText: 'Cancelar',
      variant: 'danger'
    });
    if (!confirmed) return;
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projId)}`, { method: 'DELETE' });
      if (res.ok) {
        setProjects((prev) => prev.filter((p) => p.id !== projId));
        setFeedback({ type: 'success', text: `Projeto "${projName}" excluído.` });
      }
    } catch (err) {
      setFeedback({ type: 'error', text: 'Erro ao excluir projeto.' });
    }
  };

  const handleCreateNew = async () => {
    if (hasVideo) {
      const confirmed = await showConfirm({
        title: 'Novo Projeto em Branco',
        message: 'Iniciar um novo projeto em branco? Alterações não salvas em um projeto nomeado serão limpas do rascunho.',
        confirmText: 'Iniciar Novo',
        cancelText: 'Cancelar',
        variant: 'warning'
      });
      if (!confirmed) return;
    }
    onNewProject();
    onClose();
  };

  const handleSaveOAuthConfig = async (e) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await fetch('/api/google-auth/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId: oauthClientId, clientSecret: oauthClientSecret })
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || 'Falha ao salvar credenciais OAuth.' });
        return;
      }
      setShowOAuthSetup(false);
      setOauthClientId('');
      setOauthClientSecret('');
      await fetchGoogleStatus();
      setFeedback({ type: 'success', text: 'Credenciais Google OAuth salvas localmente com segurança!' });
    } catch (err) {
      setFeedback({ type: 'error', text: 'Erro ao salvar credenciais: ' + err.message });
    }
  };

  const handleGoogleLogin = async () => {
    setFeedback(null);
    setIsLoggingInGoogle(true);
    try {
      const res = await fetch('/api/google-auth/login', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setIsLoggingInGoogle(false);
        setFeedback({ type: 'error', text: data.error || 'Falha ao iniciar login Google.' });
        return;
      }
      setFeedback({ type: 'success', text: 'Autorize sua conta Google no navegador que acabou de abrir...' });
    } catch (err) {
      setIsLoggingInGoogle(false);
      setFeedback({ type: 'error', text: 'Erro ao iniciar login Google: ' + err.message });
    }
  };

  const handleImportLocalToGoogle = async () => {
    setFeedback(null);
    try {
      const res = await fetch('/api/google-auth/import-local', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || 'Falha ao importar projetos locais.' });
        return;
      }
      await fetchProjects();
      await fetchGoogleStatus();
      setFeedback({
        type: 'success',
        text: data.copiedCount > 0
          ? `${data.copiedCount} arquivo(s) importado(s) para esta conta Google e agendados para sincronização!`
          : 'Nenhum projeto/mídia novo encontrado na pasta local anterior.'
      });
    } catch (err) {
      setFeedback({ type: 'error', text: 'Erro ao importar projetos: ' + err.message });
    }
  };

  const handleGoogleSync = async () => {
    setIsSyncingDrive(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/google-auth/sync', { method: 'POST' });
      const data = await res.json();
      await fetchGoogleStatus();
      await fetchProjects();
      if (res.ok) {
        setFeedback({ type: 'success', text: data.syncStatus?.detail || 'Sincronização com Google Drive concluída!' });
      } else {
        setFeedback({ type: 'error', text: data.error || 'Erro ao sincronizar com Google Drive.' });
      }
    } catch (err) {
      setFeedback({ type: 'error', text: 'Erro ao sincronizar: ' + err.message });
    } finally {
      setIsSyncingDrive(false);
    }
  };

  const handleGoogleSwitch = async (accountId) => {
    setFeedback(null);
    try {
      const res = await fetch('/api/google-auth/switch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId })
      });
      if (res.ok) {
        await fetchGoogleStatus();
        await fetchWorkspace();
        await fetchProjects();
        setFeedback({ type: 'success', text: 'Conta Google alternada e sincronização iniciada!' });
      }
    } catch (err) {
      setFeedback({ type: 'error', text: 'Erro ao trocar conta: ' + err.message });
    }
  };

  const handleGoogleLogout = async () => {
    setFeedback(null);
    try {
      const res = await fetch('/api/google-auth/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ remove: false })
      });
      if (res.ok) {
        await fetchGoogleStatus();
        await fetchWorkspace();
        await fetchProjects();
        setFeedback({ type: 'success', text: 'Conta Google desconectada. Usando pasta local/configurada.' });
      }
    } catch (err) {
      setFeedback({ type: 'error', text: 'Erro ao sair da conta: ' + err.message });
    }
  };

  const handlePickFolder = async () => {
    try {
      const res = await fetch('/api/workspace/pick-folder');
      const data = await res.json();
      if (!data.cancelled && data.path) {
        setWorkspaceInput(data.path);
      }
    } catch {}
  };

  const handleApplyWorkspace = async (targetDir) => {
    const dirToUse = targetDir !== undefined ? targetDir : workspaceInput.trim();
    if (!dirToUse) return;
    setIsApplyingWorkspace(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceDir: dirToUse, migrateExisting })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setFeedback({ type: 'error', text: data.error || 'Falha ao alterar pasta de trabalho.' });
        return;
      }
      await fetchWorkspace();
      await fetchProjects();
      setShowCloudConfig(false);
      setFeedback({
        type: 'success',
        text: `Pasta de trabalho atualizada! ${data.migratedCount > 0 ? `${data.migratedCount} arquivo(s) copiado(s) para a nuvem.` : ''}`
      });
    } catch (err) {
      setFeedback({ type: 'error', text: 'Erro de conexão ao atualizar pasta: ' + err.message });
    } finally {
      setIsApplyingWorkspace(false);
    }
  };

  const formatDate = (iso) => {
    if (!iso) return '';
    try {
      return new Intl.DateTimeFormat('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      }).format(new Date(iso));
    } catch {
      return iso;
    }
  };

  const formatDuration = (sec) => {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-slate-900/90">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
              <FolderOpen className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">Projetos & Salvamento</h2>
              <p className="text-xs text-slate-400">
                Rascunho automático ativo — seu trabalho é salvo continuamente contra quedas ou F5.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            title="Fechar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto space-y-6">
          {feedback && (
            <div
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-medium border ${
                feedback.type === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          {/* Google Account & Google Drive Direct Sync Card */}
          <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-3.5 space-y-2.5">
            {googleStatus?.loggedIn && googleStatus.activeAccount ? (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {googleStatus.activeAccount.picture ? (
                      <img
                        src={googleStatus.activeAccount.picture}
                        alt={googleStatus.activeAccount.name}
                        className="w-8 h-8 rounded-full border border-emerald-500/40 shrink-0"
                      />
                    ) : (
                      <div className="w-8 h-8 rounded-full bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-300 shrink-0">
                        <User className="w-4 h-4" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-white truncate">
                          {googleStatus.activeAccount.name}
                        </span>
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 shrink-0">
                          Google Drive Ativo
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 truncate">
                        {googleStatus.activeAccount.email}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleGoogleSync}
                      disabled={isSyncingDrive || googleStatus.syncStatus?.syncing}
                      className="px-2.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${(isSyncingDrive || googleStatus.syncStatus?.syncing) ? 'animate-spin' : ''}`} />
                      <span>{(isSyncingDrive || googleStatus.syncStatus?.syncing) ? 'Sincronizando...' : 'Sincronizar'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleImportLocalToGoogle}
                      title="Copiar projetos e mídias da pasta local/OneDrive anterior para esta conta Google"
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-indigo-300 text-xs font-medium border border-slate-700 cursor-pointer transition"
                    >
                      Importar Locais
                    </button>
                    <button
                      type="button"
                      onClick={handleGoogleLogin}
                      title="Adicionar ou trocar conta Google"
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium border border-slate-700 flex items-center gap-1 cursor-pointer transition"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      <span>Outra Conta</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleGoogleLogout}
                      title="Sair desta conta Google"
                      className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-950/60 text-slate-400 hover:text-rose-300 border border-slate-700 cursor-pointer transition"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                {googleStatus.syncStatus && (
                  <p className={`text-[11px] ${googleStatus.syncStatus.error ? 'text-rose-400' : 'text-slate-400'}`}>
                    {googleStatus.syncStatus.syncing
                      ? googleStatus.syncStatus.detail
                      : googleStatus.syncStatus.error
                        ? `Erro na sincronização: ${googleStatus.syncStatus.error}`
                        : googleStatus.syncStatus.lastSyncAt
                          ? `${googleStatus.syncStatus.detail} • ${formatDate(googleStatus.syncStatus.lastSyncAt)}`
                          : 'Seus projetos e mídias desta conta são salvos na pasta StudioCut do seu Google Drive.'}
                  </p>
                )}
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400 shrink-0">
                    <Cloud className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-200">
                      Conta Google (Projetos na Nuvem por Usuário)
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Entre com seu Gmail para sincronizar projetos e mídias direto no seu Google Drive.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {googleStatus && !googleStatus.oauthConfigured && (
                    <button
                      type="button"
                      onClick={() => setShowOAuthSetup((v) => !v)}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 text-xs font-medium border border-amber-500/30 cursor-pointer transition"
                    >
                      Configurar OAuth
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={googleStatus && !googleStatus.oauthConfigured ? () => setShowOAuthSetup(true) : handleGoogleLogin}
                    disabled={isLoggingInGoogle}
                    className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>{isLoggingInGoogle ? 'Aguardando navegador...' : 'Entrar com Google'}</span>
                  </button>
                </div>
              </div>
            )}

            {showOAuthSetup && (
              <form onSubmit={handleSaveOAuthConfig} className="pt-2.5 border-t border-slate-800 space-y-2">
                <p className="text-[11px] text-amber-200/90">
                  Informe o <strong>Client ID</strong> e <strong>Client Secret</strong> do Google Cloud (salvos apenas neste computador, fora do GitHub).
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={oauthClientId}
                    onChange={(e) => setOauthClientId(e.target.value)}
                    placeholder="Client ID (...apps.googleusercontent.com)"
                    className="bg-slate-900 border border-slate-700 focus:border-cyan-500 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-200 outline-none"
                  />
                  <input
                    type="password"
                    value={oauthClientSecret}
                    onChange={(e) => setOauthClientSecret(e.target.value)}
                    placeholder="Client Secret (GOCSPX-...)"
                    className="bg-slate-900 border border-slate-700 focus:border-cyan-500 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-200 outline-none"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowOAuthSetup(false)}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                  >
                    Salvar Credenciais
                  </button>
                </div>
              </form>
            )}

            {googleStatus?.accounts?.length > 1 && (
              <div className="pt-2 border-t border-slate-800 flex items-center gap-1.5 flex-wrap">
                <span className="text-[10px] text-slate-500 uppercase font-semibold mr-1">Contas salvas:</span>
                {googleStatus.accounts.map((acc) => {
                  const isActive = googleStatus.activeAccount?.id === acc.id;
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => !isActive && handleGoogleSwitch(acc.id)}
                      className={`px-2 py-0.5 rounded-md text-[11px] border transition ${
                        isActive
                          ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300 font-semibold'
                          : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500 cursor-pointer'
                      }`}
                    >
                      {acc.email}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Cloud / Global Workspace Sync Card */}
          {workspaceInfo && (
            <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {workspaceInfo.isCustom ? (
                    <Cloud className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <HardDrive className="w-4 h-4 text-slate-400 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-slate-200">
                        Pasta de Projetos & Mídias (Nuvem)
                      </span>
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        workspaceInfo.isCustom
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                          : 'bg-slate-800 text-slate-400 border border-slate-700'
                      }`}>
                        {workspaceInfo.isCustom ? 'Sincronização Ativa' : 'Local'}
                      </span>
                    </div>
                    <p className="text-[11px] font-mono text-slate-400 truncate" title={workspaceInfo.workspaceDir}>
                      {workspaceInfo.workspaceDir}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCloudConfig(v => !v)}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 text-xs font-semibold border border-slate-700 shrink-0 cursor-pointer transition"
                >
                  {showCloudConfig ? 'Ocultar' : 'Configurar Nuvem'}
                </button>
              </div>

              {showCloudConfig && (
                <div className="pt-2 border-t border-slate-800 space-y-2.5">
                  <p className="text-[11px] text-slate-400">
                    Escolha uma pasta sincronizada pelo <strong>OneDrive</strong> ou <strong>Google Drive</strong>. Todos os projetos salvos usam caminhos relativos e abrem normalmente em qualquer PC conectado à mesma pasta.
                  </p>

                  {workspaceInfo.suggestions?.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {workspaceInfo.suggestions.map((sug, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setWorkspaceInput(sug.path)}
                          className="px-2 py-1 rounded-lg bg-indigo-950/60 hover:bg-indigo-900/60 border border-indigo-500/30 text-[11px] text-indigo-200 flex items-center gap-1 cursor-pointer transition"
                        >
                          <Cloud className="w-3 h-3 text-cyan-400" />
                          <span>{sug.label}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={workspaceInput}
                      onChange={(e) => setWorkspaceInput(e.target.value)}
                      placeholder="Ex: C:\Users\...\OneDrive\StudioCut_Cloud"
                      className="flex-1 bg-slate-900 border border-slate-700 focus:border-cyan-500 rounded-lg px-3 py-1.5 text-xs font-mono text-slate-200 outline-none"
                    />
                    <button
                      type="button"
                      onClick={handlePickFolder}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium border border-slate-700 cursor-pointer shrink-0"
                    >
                      Procurar...
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={migrateExisting}
                        onChange={(e) => setMigrateExisting(e.target.checked)}
                        className="rounded border-slate-600 bg-slate-900 text-cyan-500"
                      />
                      <span>Copiar projetos e mídias atuais para a nova pasta</span>
                    </label>

                    <div className="flex items-center gap-2">
                      {workspaceInfo.isCustom && (
                        <button
                          type="button"
                          disabled={isApplyingWorkspace}
                          onClick={() => handleApplyWorkspace('default')}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs border border-slate-700 cursor-pointer"
                        >
                          Usar Local
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isApplyingWorkspace || !workspaceInput.trim()}
                        onClick={() => handleApplyWorkspace()}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer transition"
                      >
                        {isApplyingWorkspace ? 'Aplicando...' : 'Aplicar Pasta'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Save current project */}
          <form onSubmit={handleSaveSubmit} className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Salvar Projeto Atual com Nome
              </label>
              <button
                type="button"
                onClick={handleCreateNew}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium border border-slate-700 transition-colors"
              >
                <FilePlus2 className="w-3.5 h-3.5 text-indigo-400" />
                Novo Projeto em Branco
              </button>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="Ex: Reel Produto Calça Tática..."
                className="flex-1 bg-slate-900 border border-slate-700 focus:border-indigo-500 rounded-xl px-3.5 py-2 text-sm text-white placeholder-slate-500 outline-none transition-colors"
              />
              <button
                type="submit"
                disabled={isSaving}
                className="flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-semibold shadow-lg shadow-indigo-500/20 transition-all cursor-pointer"
              >
                <Save className="w-4 h-4" />
                {isSaving ? 'Salvando...' : 'Salvar Projeto'}
              </button>
            </div>
          </form>

          {/* Saved projects list */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Meus Projetos Salvos ({projects.length})
              </h3>
            </div>

            {isLoading ? (
              <div className="text-center py-8 text-sm text-slate-500">Carregando projetos...</div>
            ) : projects.length === 0 ? (
              <div className="text-center py-8 bg-slate-950/40 border border-dashed border-slate-800 rounded-xl">
                <p className="text-sm text-slate-400">Nenhum projeto nomeado salvo ainda.</p>
                <p className="text-xs text-slate-500 mt-1">
                  Dê um nome acima e clique em "Salvar Projeto" para guardar aqui.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {projects.map((proj) => {
                  const isCurrent = currentProjectId && proj.id === currentProjectId;
                  return (
                    <div
                      key={proj.id}
                      className={`flex items-center justify-between p-3.5 rounded-xl border transition-colors ${
                        isCurrent
                          ? 'bg-indigo-500/10 border-indigo-500/40'
                          : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div className="min-w-0 flex-1 pr-4">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-white truncate">{proj.name}</span>
                          {isCurrent && (
                            <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                              Aberto
                            </span>
                          )}
                          <span className="px-1.5 py-0.5 text-[10px] font-medium rounded bg-slate-800 text-slate-300">
                            {proj.targetAspect}
                          </span>
                        </div>
                        <div className="flex items-center gap-4 mt-1 text-xs text-slate-400">
                          <span className="flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {formatDate(proj.updatedAt)}
                          </span>
                          <span className="flex items-center gap-1">
                            <Film className="w-3 h-3" />
                            {proj.clipCount} {proj.clipCount === 1 ? 'trecho' : 'trechos'} • {formatDuration(proj.duration)}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleOpen(proj.id)}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-indigo-600 text-slate-200 hover:text-white text-xs font-semibold border border-slate-700 hover:border-indigo-500 transition-colors cursor-pointer"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                          Abrir
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(proj.id, proj.name)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 border border-transparent hover:border-rose-500/20 transition-colors cursor-pointer"
                          title="Excluir projeto"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
