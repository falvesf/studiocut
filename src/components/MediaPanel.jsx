import React, { useRef, useEffect, useState } from 'react';
import { FolderPlus, Film, Music, Image as ImageIcon, Plus, Trash2, Layers, ShieldCheck, Check, Cpu, Loader2, Globe, Search, Download, Key, Play, Pause, ArrowDownAZ, ArrowUpZA, Clock } from 'lucide-react';
import { uploadMediaWithProgress } from '../utils/uploadHelper.js';
import { useDialog } from './DialogProvider.jsx';
import { formatHMS } from '../utils/timeFormat.js';

export default function MediaPanel({
  mediaList = [],
  setMediaList,
  allLibraryMedia = [],
  setAllLibraryMedia = () => {},
  onAddClipToTimeline,
  onAddBatchToTimeline = null,
  onSetAudioTrack,
  onSetLogoOverlay,
  onSetBackgroundLayer,
  backgroundLayer = null,
  logoOverlay = null,
  audioTrack = null,
  clips = []
}) {
  const fileInputRef = useRef(null);
  const { showConfirm, showAlert } = useDialog();
  const [uploading, setUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState(null);

  // Sub-tab: 'local' (Project Media) | 'shared' (Other Projects) | 'online' (Free Online Stock)
  const [mediaSubTab, setMediaSubTab] = useState('local');
  const [sharedQuery, setSharedQuery] = useState('');
  const [sortMode, setSortMode] = useState('az'); // 'az' | 'za' | 'recent'
  const [selectedMediaIds, setSelectedMediaIds] = useState([]);
  const [lastSelectedMediaId, setLastSelectedMediaId] = useState(null);
  const [stockType, setStockType] = useState('audio'); // 'audio' | 'image' | 'video'
  const [stockQuery, setStockQuery] = useState('motivational');
  const [stockResults, setStockResults] = useState([]);
  const [isSearchingStock, setIsSearchingStock] = useState(false);
  const [importingStockId, setImportingStockId] = useState(null);
  const [previewAudioId, setPreviewAudioId] = useState(null);
  const [previewVideoId, setPreviewVideoId] = useState(null);
  const [previewBuffering, setPreviewBuffering] = useState(false);
  const [previewError, setPreviewError] = useState(null);
  const [showKeyBox, setShowKeyBox] = useState(false);
  const [pixabayKey, setPixabayKey] = useState(() => localStorage.getItem('studiocut_pixabay_key') || '');
  const [sourceFilter, setSourceFilter] = useState('all'); // 'all' | 'pixabay' | 'other'
  const [localPlayingId, setLocalPlayingId] = useState(null);
  const [localProgressMap, setLocalProgressMap] = useState({});
  const localAudioRef = useRef(null);
  const localVideoRefs = useRef({});
  const [stockProgressMap, setStockProgressMap] = useState({});
  const stockAudioRef = useRef(null);
  const stockVideoRefs = useRef({});

  const toggleStockAudio = (item) => {
    const el = stockAudioRef.current;
    if (!el) return;
    if (previewAudioId === item.id) {
      el.pause();
      setPreviewAudioId(null);
      setPreviewBuffering(false);
    } else {
      setPreviewError(null);
      setPreviewBuffering(true);
      setPreviewVideoId(null);
      setPreviewAudioId(item.id);
      el.src = item.url;
      el.play().catch(() => {
        setPreviewBuffering(false);
      });
    }
  };

  const toggleStockVideo = (item) => {
    const vid = stockVideoRefs.current[item.id];
    if (!vid) return;
    if (previewVideoId === item.id) {
      vid.pause();
      setPreviewVideoId(null);
      setPreviewBuffering(false);
    } else {
      if (stockAudioRef.current) stockAudioRef.current.pause();
      setPreviewAudioId(null);
      Object.entries(stockVideoRefs.current).forEach(([k, v]) => {
        if (k !== String(item.id) && v && !v.paused) v.pause();
      });
      setPreviewError(null);
      setPreviewBuffering(true);
      setPreviewVideoId(item.id);
      vid.muted = false;
      vid.volume = 1.0;
      vid.play().catch(() => {
        setPreviewBuffering(false);
      });
    }
  };

  const toggleLocalAudio = (item) => {
    const el = localAudioRef.current;
    if (!el) return;
    if (localPlayingId === item.id) {
      el.pause();
      setLocalPlayingId(null);
    } else {
      el.src = encodeURI(item.url);
      el.play().catch(() => {});
      setLocalPlayingId(item.id);
    }
  };

  const toggleLocalVideo = (item) => {
    if (localAudioRef.current && !localAudioRef.current.paused) {
      localAudioRef.current.pause();
    }
    if (localPlayingId === item.id) {
      const vid = localVideoRefs.current[item.id];
      if (vid && !vid.paused) vid.pause();
      setLocalPlayingId(null);
    } else {
      Object.entries(localVideoRefs.current).forEach(([k, v]) => {
        if (k !== item.id && v && !v.paused) v.pause();
      });
      setLocalPlayingId(item.id);
    }
  };

  const searchStockMedia = async (customQuery = null, customType = null, customSource = null) => {
    const q = (customQuery !== null ? customQuery : stockQuery).trim() || 'nature';
    const t = customType || stockType;
    const src = customSource || sourceFilter;
    setIsSearchingStock(true);
    try {
      const params = new URLSearchParams({ type: t, q, source: src });
      if (pixabayKey.trim()) params.set('pixabayKey', pixabayKey.trim());
      const res = await fetch(`/api/stock/search?${params.toString()}`);
      const data = await res.json();
      if (res.ok && data.success) {
        setStockResults(data.items || []);
      } else {
        showAlert(data.error || 'Erro ao buscar mídias online.');
      }
    } catch (err) {
      showAlert('Erro de conexão ao buscar biblioteca online: ' + err.message);
    } finally {
      setIsSearchingStock(false);
    }
  };

  useEffect(() => {
    if (mediaSubTab === 'online' && stockResults.length === 0) {
      searchStockMedia();
    }
  }, [mediaSubTab]);

  const handleImportStock = async (item) => {
    if (importingStockId) return;
    setImportingStockId(item.id);
    try {
      const res = await fetch('/api/stock/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: item.url,
          title: item.title,
          type: stockType
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showAlert(data.error || 'Falha ao baixar mídia online.');
        return;
      }

      const alreadyInProject = mediaList.some(m => m.url === data.url || m.path === data.path);
      if (!alreadyInProject) {
        const newMedia = {
          id: `media_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: data.originalName || item.title,
          filename: data.filename,
          path: data.path,
          url: data.url,
          type: data.type || stockType,
          duration: data.info?.duration || item.duration || 0,
          width: data.info?.width || item.width || 0,
          height: data.info?.height || item.height || 0
        };
        setMediaList(prev => [newMedia, ...prev]);
        setAllLibraryMedia(prev => prev.some(m => m.url === newMedia.url) ? prev : [newMedia, ...prev]);
      }

      setMediaSubTab('local');
      showAlert({
        title: data.reused ? 'Mídia Reutilizada' : 'Mídia Baixada no Projeto!',
        message: data.reused
          ? `"${item.title}" já existia no cache e foi adicionada ao seu projeto sem duplicar.`
          : `"${item.title}" foi baixada e adicionada ao Banco de Mídias deste projeto!`,
        variant: 'success'
      });
    } catch (err) {
      showAlert('Erro ao importar mídia online: ' + err.message);
    } finally {
      setImportingStockId(null);
    }
  };

  const handleUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0 || uploading) return;
    setUploading(true);

    const reusedNames = [];
    const alreadyInProjectNames = [];

    for (const file of files) {
      try {
        const data = await uploadMediaWithProgress(file, setUploadStatus);
        if (data?.success) {
          const existsInProject = mediaList.some(
            (m) => m.url === data.url || m.path === data.path
          );
          if (existsInProject) {
            alreadyInProjectNames.push(data.originalName || file.name);
          } else {
            const newMedia = {
              id: `media_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              name: data.originalName || file.name,
              filename: data.filename,
              path: data.path,
              url: data.url,
              type: data.type || 'video',
              duration: data.info?.duration || 0,
              width: data.info?.width || 0,
              height: data.info?.height || 0
            };
            setMediaList((prev) => {
              if (prev.some((m) => m.url === newMedia.url || m.path === newMedia.path)) {
                return prev;
              }
              return [newMedia, ...prev];
            });
            if (data.reused) {
              reusedNames.push(data.originalName || file.name);
            }
          }
        }
      } catch (err) {
        console.error('Erro no upload de mídia:', err);
        showAlert('Erro ao importar mídia: ' + err.message);
      }
    }

    setUploadStatus(null);
    setUploading(false);
    if (fileInputRef.current) fileInputRef.current.value = '';

    if (alreadyInProjectNames.length > 0) {
      showAlert({
        title: 'Mídia já presente no projeto',
        message: `O arquivo "${alreadyInProjectNames.join(', ')}" já estava disponível no banco de mídias deste projeto e não foi duplicado.`,
        variant: 'info'
      });
    } else if (reusedNames.length > 0) {
      showAlert({
        title: 'Mídia reutilizada sem duplicidade',
        message: `"${reusedNames.join(', ')}" já existia no servidor e foi vinculado a este projeto instantaneamente, sem recriar o arquivo na pasta uploads.`,
        variant: 'success'
      });
    }
  };

  const handleDeleteMedia = async (item) => {
    const label = item.name || item.filename || 'mídia';
    const confirmed = await showConfirm({
      title: 'Remover Mídia do Projeto',
      message: `Deseja remover "${label}" permanentemente do projeto e do servidor? (Você poderá reimportá-la do zero depois.)`,
      confirmText: 'Remover',
      cancelText: 'Cancelar',
      variant: 'danger'
    });
    if (!confirmed) return;

    const fname = item.filename || (item.url ? decodeURIComponent(String(item.url).split('/media/').pop().split('?')[0]) : '');
    if (fname) {
      try {
        await fetch(`/api/media/${encodeURIComponent(fname)}`, { method: 'DELETE' });
      } catch {}
    }

    setMediaList((prev) =>
      prev.filter((m) => m.id !== item.id && m.url !== item.url)
    );
    setAllLibraryMedia((prev) =>
      prev.filter((m) => m.id !== item.id && m.url !== item.url && (!fname || m.filename !== fname))
    );
  };

  const rawExternalMediaList = mediaList.filter(
    (m) => m && !String(m.url || '').startsWith('/elements/') && !/(?:^|_)(Wallpaper_|Emoji_|Objeto_)/i.test(m.filename || m.name || '')
  );

  const externalMediaList = [...rawExternalMediaList].sort((a, b) => {
    if (sortMode === 'recent') return 0;
    const nameA = (a.name || a.filename || '').toLowerCase();
    const nameB = (b.name || b.filename || '').toLowerCase();
    const cmp = nameA.localeCompare(nameB, 'pt-BR', { numeric: true, sensitivity: 'base' });
    return sortMode === 'za' ? -cmp : cmp;
  });

  const projectMediaKeys = new Set(
    externalMediaList.flatMap(m => [m.url, m.path, m.filename].filter(Boolean))
  );
  const otherProjectsMedia = allLibraryMedia.filter((m) => {
    if (!m || String(m.url || '').startsWith('/elements/') || /(?:^|_)(Wallpaper_|Emoji_|Objeto_)/i.test(m.filename || m.name || '')) {
      return false;
    }
    const keys = [m.url, m.path, m.filename].filter(Boolean);
    if (keys.some(k => projectMediaKeys.has(k))) return false;
    if (sharedQuery.trim()) {
      return (m.name || m.filename || '').toLowerCase().includes(sharedQuery.trim().toLowerCase());
    }
    return true;
  });

  const handleImportFromOtherProject = (item, alsoAddToTimeline = false) => {
    const exists = mediaList.some(m => m.url === item.url || (item.path && m.path === item.path));
    const cloned = exists ? item : { ...item, id: `media_${Date.now()}_${Math.random().toString(36).slice(2, 6)}` };
    if (!exists) {
      setMediaList(prev => [cloned, ...prev]);
    }
    if (alsoAddToTimeline) {
      if (cloned.type === 'audio') {
        onSetAudioTrack(cloned);
      } else {
        onAddClipToTimeline(cloned);
      }
    }
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="font-bold text-slate-200 text-sm flex items-center gap-2 mb-0.5">
            <FolderPlus className="w-4 h-4 text-indigo-400" />
            Banco de Mídias do Projeto
          </h3>
          <p className="text-slate-400 text-[11px]">
            Mídias exclusivas deste projeto (sem duplicar arquivos já importados).
          </p>
        </div>
      </div>

      {/* Sub-tabs: Local Project Media vs Other Projects vs Free Online Library */}
      <div className="grid grid-cols-3 gap-1 p-1 bg-slate-900 rounded-xl border border-slate-800">
        <button
          type="button"
          onClick={() => setMediaSubTab('local')}
          className={`py-1.5 px-1.5 rounded-lg text-[10px] font-bold flex items-center justify-center gap-1 transition cursor-pointer ${
            mediaSubTab === 'local'
              ? 'bg-indigo-600 text-white shadow'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <FolderPlus className="w-3 h-3 shrink-0" />
          <span className="truncate">Projeto ({externalMediaList.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setMediaSubTab('shared')}
          className={`py-1.5 px-1.5 rounded-lg text-[10px] font-bold flex items-center justify-center gap-1 transition cursor-pointer ${
            mediaSubTab === 'shared'
              ? 'bg-amber-600 text-white shadow'
              : 'text-slate-400 hover:text-slate-200'
          }`}
          title="Reaproveitar mídias importadas em outros projetos"
        >
          <Layers className="w-3 h-3 shrink-0" />
          <span className="truncate">Outros ({otherProjectsMedia.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setMediaSubTab('online')}
          className={`py-1.5 px-1.5 rounded-lg text-[10px] font-bold flex items-center justify-center gap-1 transition cursor-pointer ${
            mediaSubTab === 'online'
              ? 'bg-cyan-600 text-white shadow'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Globe className="w-3 h-3 shrink-0" />
          <span className="truncate">Online</span>
        </button>
      </div>

      {mediaSubTab === 'shared' ? (
        <div className="space-y-3">
          <div className="p-2.5 rounded-xl bg-amber-950/25 border border-amber-500/30 space-y-2">
            <p className="text-[10px] text-amber-200 leading-snug">
              Mídias salvas em outros projetos. Clique em <strong>+ Trazer</strong> para adicioná-las ao projeto atual.
            </p>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={sharedQuery}
                onChange={(e) => setSharedQuery(e.target.value)}
                placeholder="Filtrar mídias de outros projetos..."
                className="w-full bg-slate-900 border border-slate-700 rounded-lg pl-8 pr-2.5 py-1.5 text-[11px] text-slate-200 focus:outline-none focus:border-amber-400"
              />
            </div>
          </div>

          {otherProjectsMedia.length === 0 ? (
            <div className="p-6 text-center text-slate-500 border border-slate-800 rounded-xl bg-slate-900/40">
              Nenhuma mídia de outro projeto disponível{sharedQuery ? ' para este filtro' : ''}.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2 max-h-[500px] overflow-y-auto pr-1">
              {otherProjectsMedia.map((item) => (
                <div
                  key={item.id || item.url}
                  className="rounded-xl bg-slate-900 border border-slate-800 hover:border-amber-500/60 overflow-hidden transition flex flex-col"
                >
                  <div className="relative aspect-video bg-slate-950 flex items-center justify-center overflow-hidden">
                    {item.type === 'audio' ? (
                      <Music className="w-6 h-6 text-emerald-400" />
                    ) : item.type === 'video' ? (
                      <img
                        src={`/api/thumb?url=${encodeURIComponent(item.url)}`}
                        alt={item.name}
                        loading="lazy"
                        className="w-full h-full object-cover opacity-85"
                      />
                    ) : (
                      <img src={item.url} alt={item.name} loading="lazy" className="w-full h-full object-cover" />
                    )}
                    <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-slate-950/80 text-slate-200 font-mono text-[8px]">
                      {item.type === 'audio' || item.type === 'video' ? formatHMS(item.duration || 0) : 'IMG'}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteMedia(item);
                      }}
                      className="absolute top-1 right-1 p-1 rounded bg-slate-950/80 hover:bg-rose-600 text-slate-300 hover:text-white transition cursor-pointer"
                      title="Excluir arquivo do servidor"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                  <div className="p-1.5 space-y-1.5">
                    <p className="text-[10px] font-semibold text-slate-200 truncate" title={item.name || item.filename}>
                      {item.name || item.filename}
                    </p>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => handleImportFromOtherProject(item, false)}
                        className="flex-1 py-1 rounded bg-amber-600/80 hover:bg-amber-500 text-white font-bold text-[9px] cursor-pointer transition"
                        title="Trazer para o Banco de Mídias deste projeto"
                      >
                        + Trazer
                      </button>
                      <button
                        type="button"
                        onClick={() => handleImportFromOtherProject(item, true)}
                        className="px-2 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-[9px] cursor-pointer transition"
                        title="Trazer e já inserir na linha do tempo"
                      >
                        Usar
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : mediaSubTab === 'online' ? (
        <div className="space-y-3">
          {/* Stock Type Selector */}
          <div className="grid grid-cols-3 gap-1">
            {[
              { id: 'audio', label: 'Músicas', icon: Music },
              { id: 'image', label: 'Imagens', icon: ImageIcon },
              { id: 'video', label: 'Vídeos', icon: Film }
            ].map((t) => {
              const Icon = t.icon;
              const rawExternalMediaList = mediaList.filter(
    (m) => m && !String(m.url || '').startsWith('/elements/') && !/(?:^|_)(Wallpaper_|Emoji_|Objeto_)/i.test(m.filename || m.name || '')
  );

  const externalMediaList = [...rawExternalMediaList].sort((a, b) => {
    if (sortMode === 'recent') return 0;
    const nameA = (a.name || a.filename || '').toLowerCase();
    const nameB = (b.name || b.filename || '').toLowerCase();
    const cmp = nameA.localeCompare(nameB, 'pt-BR', { numeric: true, sensitivity: 'base' });
    return sortMode === 'za' ? -cmp : cmp;
  });

  const projectMediaKeys = new Set(
    externalMediaList.flatMap(m => [m.url, m.path, m.filename].filter(Boolean))
  );
  const otherProjectsMedia = allLibraryMedia.filter((m) => {
    if (!m || String(m.url || '').startsWith('/elements/') || /(?:^|_)(Wallpaper_|Emoji_|Objeto_)/i.test(m.filename || m.name || '')) {
      return false;
    }
    const keys = [m.url, m.path, m.filename].filter(Boolean);
    if (keys.some(k => projectMediaKeys.has(k))) return false;
    if (sharedQuery.trim()) {
      return (m.name || m.filename || '').toLowerCase().includes(sharedQuery.trim().toLowerCase());
    }
    return true;
  });

  const handleImportFromOtherProject = (item, alsoAddToTimeline = false) => {
    const exists = mediaList.some(m => m.url === item.url || (item.path && m.path === item.path));
    const cloned = exists ? item : { ...item, id: `media_${Date.now()}_${Math.random().toString(36).slice(2, 6)}` };
    if (!exists) {
      setMediaList(prev => [cloned, ...prev]);
    }
    if (alsoAddToTimeline) {
      if (cloned.type === 'audio') {
        onSetAudioTrack(cloned);
      } else {
        onAddClipToTimeline(cloned);
      }
    }
  };

  return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setStockType(t.id);
                    searchStockMedia(stockQuery, t.id);
                  }}
                  className={`py-1.5 px-2 rounded-lg text-[10px] font-bold flex items-center justify-center gap-1 border transition cursor-pointer ${
                    stockType === t.id
                      ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-300'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  {t.label}
                </button>
              );
            })}
          </div>

          {/* Search Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              searchStockMedia();
            }}
            className="flex gap-1.5"
          >
            <input
              type="text"
              value={stockQuery}
              onChange={(e) => setStockQuery(e.target.value)}
              placeholder="Buscar músicas, fundos, vídeos..."
              className="flex-1 bg-slate-900 border border-slate-700 focus:border-cyan-500 rounded-lg px-2.5 py-1.5 text-[11px] text-white outline-none"
            />
            <button
              type="submit"
              disabled={isSearchingStock}
              className="px-2.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <Search className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setShowKeyBox(!showKeyBox)}
              title="Chave opcional Pixabay (Grátis)"
              className={`px-2 py-1.5 rounded-lg border text-slate-300 cursor-pointer ${
                pixabayKey ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300' : 'bg-slate-900 border-slate-700'
              }`}
            >
              <Key className="w-3.5 h-3.5" />
            </button>
          </form>

          {showKeyBox && (
            <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-700 space-y-1.5">
              <p className="text-[10px] text-slate-300">
                Opcional: cole sua chave gratuita do <strong>Pixabay</strong> para ampliar vídeos/fotos em HD (já funciona sem chave via Openverse &amp; Wikimedia!).
              </p>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={pixabayKey}
                  onChange={(e) => {
                    setPixabayKey(e.target.value);
                    localStorage.setItem('studiocut_pixabay_key', e.target.value);
                  }}
                  placeholder="Pixabay API Key (opcional)"
                  className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-[10px] text-white outline-none"
                />
              </div>
            </div>
          )}

          {/* Source Filter (Pixabay vs Non-Pixabay) */}
          {(stockType === 'video' || stockType === 'image') && (
            <div className="flex items-center gap-1">
              {[
                { id: 'all', label: 'Todas as fontes' },
                { id: 'pixabay', label: 'Somente Pixabay' },
                { id: 'other', label: 'Outras fontes (Sem Pixabay)' }
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setSourceFilter(opt.id);
                    searchStockMedia(null, null, opt.id);
                  }}
                  className={`flex-1 py-1 px-1.5 rounded-lg text-[10px] font-semibold border transition cursor-pointer truncate ${
                    sourceFilter === opt.id
                      ? 'bg-cyan-950/60 border-cyan-500/60 text-cyan-200'
                      : 'bg-slate-900/70 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          {/* Quick Topic Chips */}
          <div className="flex flex-wrap gap-1">
            {['motivational', 'lofi', 'nature', 'neon', 'tech', 'abstract'].map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => {
                  setStockQuery(tag);
                  searchStockMedia(tag);
                }}
                className="px-2 py-0.5 rounded bg-slate-800/80 hover:bg-slate-700 text-slate-300 text-[9px] border border-slate-700/60 cursor-pointer"
              >
                {tag}
              </button>
            ))}
          </div>

          {/* Hidden Stock Audio Player */}
          <audio
            ref={stockAudioRef}
            onLoadStart={() => { setPreviewBuffering(true); setPreviewError(null); }}
            onWaiting={() => setPreviewBuffering(true)}
            onCanPlay={() => setPreviewBuffering(false)}
            onPlaying={() => setPreviewBuffering(false)}
            onTimeUpdate={(e) => {
              if (!previewAudioId) return;
              const el = e.currentTarget;
              const pct = el.duration > 0 ? (el.currentTime / el.duration) * 100 : 0;
              setStockProgressMap((prev) => ({ ...prev, [previewAudioId]: pct }));
            }}
            onEnded={() => {
              setPreviewAudioId(null);
              setPreviewBuffering(false);
            }}
            onError={() => {
              setPreviewBuffering(false);
              if (previewAudioId) setPreviewError(previewAudioId);
              setPreviewAudioId(null);
            }}
          />

          {/* Results Grid */}
          <div className="grid grid-cols-2 gap-2 max-h-[420px] overflow-y-auto pr-1">
            {isSearchingStock ? (
              <div className="col-span-2 py-8 text-center text-slate-400 flex flex-col items-center gap-2">
                <Loader2 className="w-5 h-5 animate-spin text-cyan-400" />
                <span>Buscando mídias gratuitas...</span>
              </div>
            ) : stockResults.length === 0 ? (
              <div className="col-span-2 py-6 text-center text-slate-500 border border-dashed border-slate-800 rounded-xl">
                Nenhum resultado encontrado. Tente outra palavra em inglês (ex: <em>happy, forest, synth</em>).
              </div>
            ) : (
              stockResults.map((item) => {
                const isImportingThis = importingStockId === item.id;
                const isPlayingAudio = stockType === 'audio' && previewAudioId === item.id;
                const isPlayingVideo = stockType === 'video' && previewVideoId === item.id;
                const progressPct = stockProgressMap[item.id] || 0;
                const isPixabay = String(item.source || '').toLowerCase().includes('pixabay');

                if (stockType === 'audio') {
                  const rawExternalMediaList = mediaList.filter(
    (m) => m && !String(m.url || '').startsWith('/elements/') && !/(?:^|_)(Wallpaper_|Emoji_|Objeto_)/i.test(m.filename || m.name || '')
  );

  const externalMediaList = [...rawExternalMediaList].sort((a, b) => {
    if (sortMode === 'recent') return 0;
    const nameA = (a.name || a.filename || '').toLowerCase();
    const nameB = (b.name || b.filename || '').toLowerCase();
    const cmp = nameA.localeCompare(nameB, 'pt-BR', { numeric: true, sensitivity: 'base' });
    return sortMode === 'za' ? -cmp : cmp;
  });

  const projectMediaKeys = new Set(
    externalMediaList.flatMap(m => [m.url, m.path, m.filename].filter(Boolean))
  );
  const otherProjectsMedia = allLibraryMedia.filter((m) => {
    if (!m || String(m.url || '').startsWith('/elements/') || /(?:^|_)(Wallpaper_|Emoji_|Objeto_)/i.test(m.filename || m.name || '')) {
      return false;
    }
    const keys = [m.url, m.path, m.filename].filter(Boolean);
    if (keys.some(k => projectMediaKeys.has(k))) return false;
    if (sharedQuery.trim()) {
      return (m.name || m.filename || '').toLowerCase().includes(sharedQuery.trim().toLowerCase());
    }
    return true;
  });

  const handleImportFromOtherProject = (item, alsoAddToTimeline = false) => {
    const exists = mediaList.some(m => m.url === item.url || (item.path && m.path === item.path));
    const cloned = exists ? item : { ...item, id: `media_${Date.now()}_${Math.random().toString(36).slice(2, 6)}` };
    if (!exists) {
      setMediaList(prev => [cloned, ...prev]);
    }
    if (alsoAddToTimeline) {
      if (cloned.type === 'audio') {
        onSetAudioTrack(cloned);
      } else {
        onAddClipToTimeline(cloned);
      }
    }
  };

  return (
                    <div
                      key={item.id}
                      className="col-span-2 relative bg-slate-900/90 border border-slate-800 hover:border-cyan-500/40 rounded-xl p-2 flex flex-col gap-1.5 overflow-hidden transition"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <div className="relative w-10 h-10 rounded-lg overflow-hidden bg-slate-800 shrink-0 flex items-center justify-center">
                            {item.thumbnail ? (
                              <img
                                src={`/api/stock/proxy?url=${encodeURIComponent(item.thumbnail)}`}
                                alt=""
                                onError={(e) => { e.currentTarget.style.display = 'none'; }}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <Music className="w-4 h-4 text-cyan-400" />
                            )}
                            <button
                              type="button"
                              onClick={() => toggleStockAudio(item)}
                              className="absolute inset-0 bg-slate-950/55 hover:bg-slate-950/35 flex items-center justify-center text-white transition cursor-pointer"
                              title={isPlayingAudio ? 'Pausar prévia' : 'Ouvir prévia'}
                            >
                              {isPlayingAudio && previewBuffering ? (
                                <Loader2 className="w-4 h-4 animate-spin text-cyan-300" />
                              ) : isPlayingAudio ? (
                                <Pause className="w-4 h-4 text-emerald-300" />
                              ) : (
                                <Play className="w-4 h-4 ml-0.5 text-emerald-300" />
                              )}
                            </button>
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <p className="font-semibold text-slate-200 truncate text-[11px]" title={item.title}>
                                {item.title}
                              </p>
                              <span
                                className={`px-1 py-0.2 rounded text-[8px] font-bold uppercase shrink-0 border ${
                                  isPixabay
                                    ? 'bg-emerald-950/70 text-emerald-300 border-emerald-500/40'
                                    : 'bg-cyan-950/70 text-cyan-300 border-cyan-500/40'
                                }`}
                              >
                                {item.source || 'Online'}
                              </span>
                            </div>
                            <p className="text-[9px] text-slate-400 truncate">
                              {item.author} {item.duration > 0 ? `• ${formatHMS(item.duration)}` : ''}
                            </p>
                            {previewError === item.id && (
                              <p className="text-[9px] text-rose-400 truncate">
                                Prévia indisponível neste servidor.
                              </p>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={Boolean(importingStockId)}
                          onClick={() => handleImportStock(item)}
                          className="p-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white shadow shrink-0 transition cursor-pointer disabled:opacity-50"
                          title="Baixar e usar no projeto"
                        >
                          {isImportingThis ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Download className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>

                      <div className="w-full h-1 bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-cyan-400 transition-all duration-100"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                    </div>
                  );
                }

                const rawExternalMediaList = mediaList.filter(
    (m) => m && !String(m.url || '').startsWith('/elements/') && !/(?:^|_)(Wallpaper_|Emoji_|Objeto_)/i.test(m.filename || m.name || '')
  );

  const externalMediaList = [...rawExternalMediaList].sort((a, b) => {
    if (sortMode === 'recent') return 0;
    const nameA = (a.name || a.filename || '').toLowerCase();
    const nameB = (b.name || b.filename || '').toLowerCase();
    const cmp = nameA.localeCompare(nameB, 'pt-BR', { numeric: true, sensitivity: 'base' });
    return sortMode === 'za' ? -cmp : cmp;
  });

  const projectMediaKeys = new Set(
    externalMediaList.flatMap(m => [m.url, m.path, m.filename].filter(Boolean))
  );
  const otherProjectsMedia = allLibraryMedia.filter((m) => {
    if (!m || String(m.url || '').startsWith('/elements/') || /(?:^|_)(Wallpaper_|Emoji_|Objeto_)/i.test(m.filename || m.name || '')) {
      return false;
    }
    const keys = [m.url, m.path, m.filename].filter(Boolean);
    if (keys.some(k => projectMediaKeys.has(k))) return false;
    if (sharedQuery.trim()) {
      return (m.name || m.filename || '').toLowerCase().includes(sharedQuery.trim().toLowerCase());
    }
    return true;
  });

  const handleImportFromOtherProject = (item, alsoAddToTimeline = false) => {
    const exists = mediaList.some(m => m.url === item.url || (item.path && m.path === item.path));
    const cloned = exists ? item : { ...item, id: `media_${Date.now()}_${Math.random().toString(36).slice(2, 6)}` };
    if (!exists) {
      setMediaList(prev => [cloned, ...prev]);
    }
    if (alsoAddToTimeline) {
      if (cloned.type === 'audio') {
        onSetAudioTrack(cloned);
      } else {
        onAddClipToTimeline(cloned);
      }
    }
  };

  return (
                  <div
                    key={item.id}
                    className="group relative bg-slate-900/90 border border-slate-800 hover:border-cyan-500/60 rounded-xl overflow-hidden flex flex-col transition"
                  >
                    <div className="relative aspect-video bg-slate-950 overflow-hidden">
                      {stockType === 'video' ? (
                        <video
                          ref={(el) => {
                            if (el) stockVideoRefs.current[item.id] = el;
                            else delete stockVideoRefs.current[item.id];
                          }}
                          src={item.url}
                          poster={item.thumbnail ? `/api/stock/proxy?url=${encodeURIComponent(item.thumbnail)}` : undefined}
                          preload="none"
                          playsInline
                          onWaiting={() => { if (previewVideoId === item.id) setPreviewBuffering(true); }}
                          onCanPlay={() => { if (previewVideoId === item.id) setPreviewBuffering(false); }}
                          onPlaying={() => { if (previewVideoId === item.id) setPreviewBuffering(false); }}
                          onTimeUpdate={(e) => {
                            const el = e.currentTarget;
                            const pct = el.duration > 0 ? (el.currentTime / el.duration) * 100 : 0;
                            setStockProgressMap((prev) => ({ ...prev, [item.id]: pct }));
                          }}
                          onEnded={() => {
                            if (previewVideoId === item.id) setPreviewVideoId(null);
                            setPreviewBuffering(false);
                          }}
                          onError={() => {
                            if (previewVideoId === item.id) {
                              setPreviewBuffering(false);
                              setPreviewError(item.id);
                              setPreviewVideoId(null);
                            }
                          }}
                          className="w-full h-full object-cover"
                        />
                      ) : item.thumbnail ? (
                        <img
                          src={`/api/stock/proxy?url=${encodeURIComponent(item.thumbnail)}`}
                          alt={item.title || ''}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center bg-slate-900">
                          <ImageIcon className="w-6 h-6 text-emerald-400/70" />
                        </div>
                      )}

                      {/* Top-left badge */}
                      <div className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-slate-950/80 text-[8px] font-bold uppercase text-slate-200 backdrop-blur-sm">
                        {stockType === 'video' && item.duration > 0 ? formatHMS(item.duration) : (item.source || 'Online')}
                      </div>

                      {/* Coupled overlay action buttons */}
                      <div className="absolute bottom-2 right-1.5 flex items-center gap-1">
                        {stockType === 'video' && (
                          <button
                            type="button"
                            onClick={() => toggleStockVideo(item)}
                            className="p-1.5 rounded-lg bg-slate-950/85 hover:bg-slate-800 text-white border border-slate-700/70 backdrop-blur-sm shadow cursor-pointer"
                            title={isPlayingVideo ? 'Pausar prévia' : 'Assistir prévia'}
                          >
                            {isPlayingVideo && previewBuffering ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-300" />
                            ) : isPlayingVideo ? (
                              <Pause className="w-3.5 h-3.5 text-cyan-300" />
                            ) : (
                              <Play className="w-3.5 h-3.5 text-cyan-300" />
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={Boolean(importingStockId)}
                          onClick={() => handleImportStock(item)}
                          className="p-1.5 rounded-lg bg-indigo-600/95 hover:bg-indigo-500 text-white shadow cursor-pointer disabled:opacity-50"
                          title="Baixar e usar no projeto"
                        >
                          {isImportingThis ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Download className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>

                      {/* Coupled progress bar for video preview */}
                      {stockType === 'video' && (
                        <div className="absolute bottom-0 left-0 right-0 h-1 bg-slate-900/80">
                          <div
                            className="h-full bg-cyan-400 transition-all duration-100"
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                      )}
                    </div>

                    <div className="px-2 py-1 flex items-center justify-between gap-1 bg-slate-950/70">
                      <span className="text-[10px] font-medium text-slate-300 truncate" title={item.title}>
                        {previewError === item.id ? 'Erro na prévia' : item.title}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Upload button */}
      <div>
        <input
          type="file"
          ref={fileInputRef}
          multiple
          accept="video/*,audio/*,image/*"
          className="hidden"
          onChange={handleUpload}
        />
        <button
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
          className="w-full py-2.5 px-3 rounded-xl border-2 border-dashed border-indigo-500/40 hover:border-indigo-400 bg-indigo-950/20 hover:bg-indigo-950/40 text-indigo-200 font-bold transition flex items-center justify-center gap-2 cursor-pointer shadow-md shadow-indigo-950/30 disabled:opacity-50 disabled:cursor-wait"
        >
          <Plus className="w-4 h-4 text-cyan-300" />
          <span>{uploading ? 'Processando arquivo...' : '+ Importar Vídeo, Áudio ou Imagem'}</span>
        </button>

        {uploadStatus && (
          <div className="mt-2.5 p-3 rounded-xl bg-slate-900/90 border border-indigo-500/30 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold text-indigo-300 truncate">
                {uploadStatus.stage === 'transcoding' ? (
                  <Cpu className="w-3.5 h-3.5 text-cyan-400 animate-pulse shrink-0" />
                ) : (
                  <Loader2 className="w-3.5 h-3.5 text-indigo-400 animate-spin shrink-0" />
                )}
                <span className="truncate">{uploadStatus.fileName}</span>
              </span>
              <span className="text-[11px] font-bold text-cyan-300 tabular-nums">
                {uploadStatus.percent || 0}%
              </span>
            </div>
            <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-indigo-500 to-cyan-400 transition-all duration-300"
                style={{ width: `${Math.max(4, uploadStatus.percent || 0)}%` }}
              />
            </div>
            <p className="text-[10px] text-slate-300 leading-snug">
              {uploadStatus.message}
            </p>
          </div>
        )}
      </div>

      {/* Media cards list */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-1.5 flex-wrap">
          <span className="font-bold text-slate-300 block text-[11px]">
            Arquivos Disponíveis ({externalMediaList.length})
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setSortMode(prev => prev === 'az' ? 'za' : prev === 'za' ? 'recent' : 'az')}
              className="px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[10px] font-bold flex items-center gap-1 cursor-pointer transition"
              title="Alterar ordenação: A-Z / Z-A / Recentes"
            >
              {sortMode === 'az' ? (
                <>
                  <ArrowDownAZ className="w-3 h-3 text-cyan-400" />
                  <span>A-Z</span>
                </>
              ) : sortMode === 'za' ? (
                <>
                  <ArrowUpZA className="w-3 h-3 text-amber-400" />
                  <span>Z-A</span>
                </>
              ) : (
                <>
                  <Clock className="w-3 h-3 text-slate-400" />
                  <span>Recente</span>
                </>
              )}
            </button>
            {onAddBatchToTimeline && externalMediaList.some(m => m.type !== 'audio') && (() => {
              const visualList = externalMediaList.filter(m => m.type !== 'audio');
              const selectedVisuals = visualList.filter(m => selectedMediaIds.includes(m.id));
              const hasSel = selectedVisuals.length > 0;
              return (
                <>
                  {hasSel && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedMediaIds([]);
                        setLastSelectedMediaId(null);
                      }}
                      className="px-1.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-[10px] font-semibold cursor-pointer transition"
                      title="Limpar seleção"
                    >
                      Limpar
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      onAddBatchToTimeline(hasSel ? selectedVisuals : visualList);
                      if (hasSel) {
                        setSelectedMediaIds([]);
                        setLastSelectedMediaId(null);
                      }
                    }}
                    className={`px-2 py-1 rounded-md text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer transition shadow ${
                      hasSel ? 'bg-cyan-600 hover:bg-cyan-500' : 'bg-indigo-600 hover:bg-indigo-500'
                    }`}
                    title={hasSel
                      ? `Inserir apenas as ${selectedVisuals.length} mídias selecionadas na ordem atual`
                      : 'Inserir todos os vídeos/fotos na ordem atual a partir da agulha'}
                  >
                    <Plus className="w-3 h-3" />
                    <span>{hasSel ? `Inserir (${selectedVisuals.length})` : 'Inserir Todos'}</span>
                  </button>
                </>
              );
            })()}
          </div>
        </div>

        {externalMediaList.length === 0 ? (
          <div className="p-6 text-center text-slate-500 border border-slate-800 rounded-xl bg-slate-900/40">
            Nenhuma mídia no projeto. Importe arquivos acima para usar em camadas ou na timeline.
          </div>
        ) : (
          <>
            <audio
              ref={localAudioRef}
              className="hidden"
              onTimeUpdate={(e) => {
                if (!localPlayingId) return;
                const el = e.currentTarget;
                const pct = el.duration > 0 ? (el.currentTime / el.duration) * 100 : 0;
                setLocalProgressMap(prev => ({ ...prev, [localPlayingId]: pct }));
              }}
              onEnded={() => setLocalPlayingId(null)}
            />
            <div className="grid grid-cols-2 gap-2 max-h-[500px] overflow-y-auto pr-1">
              {externalMediaList.map((item) => {
                const isBgActive = backgroundLayer?.path === item.path;
                const isLogoActive = logoOverlay?.enabled && logoOverlay?.path === item.path;
                const isAudioActive = audioTrack?.path === item.path;
                const isPlayingThis = localPlayingId === item.id;
                const progressPct = localProgressMap[item.id] || 0;

                if (item.type === 'audio') {
                  const rawExternalMediaList = mediaList.filter(
    (m) => m && !String(m.url || '').startsWith('/elements/') && !/(?:^|_)(Wallpaper_|Emoji_|Objeto_)/i.test(m.filename || m.name || '')
  );

  const externalMediaList = [...rawExternalMediaList].sort((a, b) => {
    if (sortMode === 'recent') return 0;
    const nameA = (a.name || a.filename || '').toLowerCase();
    const nameB = (b.name || b.filename || '').toLowerCase();
    const cmp = nameA.localeCompare(nameB, 'pt-BR', { numeric: true, sensitivity: 'base' });
    return sortMode === 'za' ? -cmp : cmp;
  });

  const projectMediaKeys = new Set(
    externalMediaList.flatMap(m => [m.url, m.path, m.filename].filter(Boolean))
  );
  const otherProjectsMedia = allLibraryMedia.filter((m) => {
    if (!m || String(m.url || '').startsWith('/elements/') || /(?:^|_)(Wallpaper_|Emoji_|Objeto_)/i.test(m.filename || m.name || '')) {
      return false;
    }
    const keys = [m.url, m.path, m.filename].filter(Boolean);
    if (keys.some(k => projectMediaKeys.has(k))) return false;
    if (sharedQuery.trim()) {
      return (m.name || m.filename || '').toLowerCase().includes(sharedQuery.trim().toLowerCase());
    }
    return true;
  });

  const handleImportFromOtherProject = (item, alsoAddToTimeline = false) => {
    const exists = mediaList.some(m => m.url === item.url || (item.path && m.path === item.path));
    const cloned = exists ? item : { ...item, id: `media_${Date.now()}_${Math.random().toString(36).slice(2, 6)}` };
    if (!exists) {
      setMediaList(prev => [cloned, ...prev]);
    }
    if (alsoAddToTimeline) {
      if (cloned.type === 'audio') {
        onSetAudioTrack(cloned);
      } else {
        onAddClipToTimeline(cloned);
      }
    }
  };

  return (
                    <div
                      key={item.id || item.filename}
                      className="col-span-2 relative bg-slate-900/90 border border-slate-800 hover:border-emerald-500/40 rounded-xl p-2 flex flex-col gap-1.5 overflow-hidden transition"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <button
                            type="button"
                            onClick={() => toggleLocalAudio(item)}
                            className="w-7 h-7 rounded-lg bg-emerald-950/60 hover:bg-emerald-900/70 border border-emerald-500/40 flex items-center justify-center text-emerald-300 shrink-0 cursor-pointer"
                            title={isPlayingThis ? 'Pausar áudio' : 'Ouvir áudio'}
                          >
                            {isPlayingThis ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
                          </button>
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-200 truncate text-[11px]" title={item.name}>
                              {item.name}
                            </p>
                            <p className="text-[9px] text-slate-500 font-mono">
                              {item.duration > 0 ? formatHMS(item.duration) : 'Áudio'}
                              {isAudioActive ? ' • Ativo' : ''}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => onSetAudioTrack(item)}
                            className="p-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white shadow cursor-pointer"
                            title="Inserir na faixa de áudio"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteMedia(item)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-950/30 transition cursor-pointer"
                            title="Remover mídia"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="w-full h-1 bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-emerald-400 transition-all duration-100"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                    </div>
                  );
                }

                const visualList = externalMediaList.filter(m => m.type !== 'audio');
                const isCardSelected = selectedMediaIds.includes(item.id);
                const handleCardClick = (e) => {
                  if (e.target.closest('button')) return;
                  if (e.shiftKey && lastSelectedMediaId) {
                    const idxA = visualList.findIndex(m => m.id === lastSelectedMediaId);
                    const idxB = visualList.findIndex(m => m.id === item.id);
                    if (idxA !== -1 && idxB !== -1) {
                      const [from, to] = idxA <= idxB ? [idxA, idxB] : [idxB, idxA];
                      const rangeIds = visualList.slice(from, to + 1).map(m => m.id);
                      setSelectedMediaIds(prev => Array.from(new Set([...prev, ...rangeIds])));
                      setLastSelectedMediaId(item.id);
                      return;
                    }
                  }
                  if (e.ctrlKey || e.metaKey) {
                    setSelectedMediaIds(prev =>
                      prev.includes(item.id) ? prev.filter(id => id !== item.id) : [...prev, item.id]
                    );
                    setLastSelectedMediaId(item.id);
                    return;
                  }
                  setSelectedMediaIds(prev =>
                    prev.length === 1 && prev[0] === item.id ? [] : [item.id]
                  );
                  setLastSelectedMediaId(item.id);
                };

                return (
                  <div
                    key={item.id || item.filename}
                    onClick={handleCardClick}
                    title="Clique ou use Ctrl / Shift + Clique para selecionar várias mídias"
                    className={`group relative bg-slate-900/90 rounded-xl overflow-hidden flex flex-col transition cursor-pointer ${
                      isCardSelected
                        ? 'border-2 border-cyan-400 ring-2 ring-cyan-400/40 shadow-lg shadow-cyan-500/20'
                        : 'border border-slate-800 hover:border-indigo-500/60'
                    }`}
                  >
                    <div className="relative aspect-video bg-slate-950 overflow-hidden">
                      {item.type === 'video' ? (
                        isPlayingThis ? (
                          <video
                            ref={(el) => {
                              if (el) localVideoRefs.current[item.id] = el;
                              else delete localVideoRefs.current[item.id];
                            }}
                            src={encodeURI(item.url)}
                            autoPlay
                            playsInline
                            onTimeUpdate={(e) => {
                              const v = e.currentTarget;
                              const pct = v.duration > 0 ? (v.currentTime / v.duration) * 100 : 0;
                              setLocalProgressMap(prev => ({ ...prev, [item.id]: pct }));
                            }}
                            onEnded={() => setLocalPlayingId(null)}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <img
                            src={`/api/thumb?url=${encodeURIComponent(item.url)}`}
                            alt={item.name}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                        )
                      ) : (
                        <img
                          src={encodeURI(item.url)}
                          alt={item.name}
                          loading="lazy"
                          className="w-full h-full object-cover"
                          onError={(e) => { e.currentTarget.style.display = 'none'; }}
                        />
                      )}

                      <button
                        type="button"
                        onClick={() => handleDeleteMedia(item)}
                        className="absolute top-1.5 right-1.5 p-1 rounded-md bg-slate-950/80 hover:bg-rose-600 text-slate-300 hover:text-white opacity-0 group-hover:opacity-100 transition cursor-pointer z-10"
                        title="Remover mídia"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>

                      <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-slate-950/80 text-slate-200 font-mono text-[9px] border border-slate-800/80">
                        {item.type === 'video' ? formatHMS(item.duration || 0) : 'IMG'}
                      </span>

                      <div className="absolute bottom-1.5 right-1.5 flex items-center gap-1 z-10">
                        {item.type === 'video' && (
                          <button
                            type="button"
                            onClick={() => toggleLocalVideo(item)}
                            className="p-1.5 rounded-lg bg-slate-950/85 hover:bg-slate-800 text-white border border-slate-700/80 shadow cursor-pointer"
                            title={isPlayingThis ? 'Pausar prévia' : 'Reproduzir prévia'}
                          >
                            {isPlayingThis ? <Pause className="w-3 h-3 text-cyan-400" /> : <Play className="w-3 h-3" />}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onAddClipToTimeline(item)}
                          className="p-1.5 rounded-lg bg-indigo-600/95 hover:bg-indigo-500 text-white border border-indigo-400/50 shadow cursor-pointer"
                          title="Inserir na sequência da faixa principal"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onSetLogoOverlay(item)}
                          className={`p-1.5 rounded-lg border shadow cursor-pointer ${
                            isLogoActive
                              ? 'bg-amber-600 text-white border-amber-400'
                              : 'bg-slate-950/85 hover:bg-slate-800 text-amber-300 border-slate-700/80'
                          }`}
                          title="Inserir na camada superior (Logo/Selo)"
                        >
                          <Layers className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onSetBackgroundLayer(item)}
                          className={`p-1.5 rounded-lg border shadow cursor-pointer ${
                            isBgActive
                              ? 'bg-purple-600 text-white border-purple-400'
                              : 'bg-slate-950/85 hover:bg-slate-800 text-purple-300 border-slate-700/80'
                          }`}
                          title="Usar como Fundo (camada inferior)"
                        >
                          <ShieldCheck className="w-3 h-3" />
                        </button>
                      </div>

                      {item.type === 'video' && isPlayingThis && (
                        <div className="absolute bottom-0 left-0 right-0 h-1 bg-slate-900/80">
                          <div
                            className="h-full bg-cyan-400 transition-all duration-100"
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                      )}
                    </div>

                    <div className="px-2 py-1 flex items-center justify-between gap-1">
                      <p className="text-[10px] font-semibold text-slate-200 truncate" title={item.name}>
                        {item.name}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
        </>
      )}
    </div>
  );
}
