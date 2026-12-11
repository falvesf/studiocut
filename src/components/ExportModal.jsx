import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Download,
  Zap,
  CheckCircle2,
  AlertCircle,
  Play,
  Sparkles,
  RefreshCw,
  FolderOpen
} from 'lucide-react';

export default function ExportModal({
  isOpen,
  projectName = '',
  onClose,
  onResetResult = () => {},
  onStartRender,
  isRendering,
  renderProgress,
  renderedResult,
  systemInfo = null,
  audioOnlyProject = false
}) {
  const [resolution, setResolution] = useState('original');
  const [useHardware, setUseHardware] = useState(true);
  const [format, setFormat] = useState('mp4');
  const [exportFilename, setExportFilename] = useState('');
  const [isSavingFile, setIsSavingFile] = useState(false);
  const [autoSavedLabel, setAutoSavedLabel] = useState('');
  const pendingFileHandleRef = useRef(null);
  const lastAutoSavedUrlRef = useRef('');

  const VIDEO_FORMATS = [
    { id: 'mp4', label: 'MP4', desc: 'Universal' },
    { id: 'mkv', label: 'MKV', desc: 'Matroska' },
    { id: 'mov', label: 'MOV', desc: 'QuickTime' },
    { id: 'webm', label: 'WEBM', desc: 'Web VP9' }
  ];
  const AUDIO_FORMATS = [
    { id: 'mp3', label: 'MP3', desc: '320 kbps' },
    { id: 'wav', label: 'WAV', desc: 'Sem perdas' },
    { id: 'ogg', label: 'OGG', desc: 'Vorbis' },
    { id: 'm4a', label: 'M4A', desc: 'AAC' }
  ];
  const isAudioOnly = ['mp3', 'wav', 'ogg', 'm4a'].includes(format);

  useEffect(() => {
    if (isOpen) {
      const defaultName = projectName && projectName !== 'Sem título' ? projectName : '';
      setExportFilename(defaultName);
      setAutoSavedLabel('');
      if (audioOnlyProject && !['mp3', 'wav', 'ogg', 'm4a'].includes(format)) {
        setFormat('mp3');
      }
    } else {
      pendingFileHandleRef.current = null;
      lastAutoSavedUrlRef.current = '';
    }
  }, [isOpen, projectName, audioOnlyProject]);

  const writeResultToHandle = async (fileHandle, url, savedName) => {
    setIsSavingFile(true);
    try {
      const res = await fetch(url);
      const writable = await fileHandle.createWritable();
      if (res.body && res.body.pipeTo) {
        await res.body.pipeTo(writable);
      } else {
        const blob = await res.blob();
        await writable.write(blob);
        await writable.close();
      }
      setAutoSavedLabel(savedName || fileHandle.name || 'Arquivo salvo');
    } finally {
      setIsSavingFile(false);
    }
  };

  useEffect(() => {
    if (!isOpen || !renderedResult?.url) return;
    if (lastAutoSavedUrlRef.current === renderedResult.url) return;
    lastAutoSavedUrlRef.current = renderedResult.url;

    const handle = pendingFileHandleRef.current;
    pendingFileHandleRef.current = null;
    if (handle) {
      writeResultToHandle(handle, renderedResult.url, handle.name).catch(() => {});
    } else if (typeof window.showSaveFilePicker !== 'function') {
      const a = document.createElement('a');
      a.href = renderedResult.url;
      a.download = renderedResult.filename || `StudioCut_Export.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
  }, [isOpen, renderedResult?.url]);

  const handleStartWithSavePrompt = async () => {
    const baseName = exportFilename.trim() || (projectName && projectName !== 'Sem título' ? projectName : 'StudioCut_Export');
    const suggestedName = baseName.toLowerCase().endsWith(`.${format}`) ? baseName : `${baseName}.${format}`;
    const mimeMap = {
      mp4: 'video/mp4',
      mkv: 'video/x-matroska',
      mov: 'video/quicktime',
      webm: 'video/webm',
      mp3: 'audio/mpeg',
      wav: 'audio/wav',
      ogg: 'audio/ogg',
      m4a: 'audio/mp4'
    };

    pendingFileHandleRef.current = null;
    setAutoSavedLabel('');
    let chosenName = exportFilename.trim();

    if (typeof window.showSaveFilePicker === 'function') {
      try {
        const fileHandle = await window.showSaveFilePicker({
          suggestedName,
          types: [{ description: `Arquivo ${format.toUpperCase()}`, accept: { [mimeMap[format] || 'application/octet-stream']: [`.${format}`] } }]
        });
        pendingFileHandleRef.current = fileHandle;
        if (fileHandle?.name) {
          chosenName = fileHandle.name.replace(new RegExp(`\\.${format}$`, 'i'), '');
          setExportFilename(chosenName);
        }
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
    }

    onStartRender({ resolution, useNvenc: useHardware, format, filename: chosenName });
  };

  const handleSaveToDisk = async () => {
    if (!renderedResult?.url) return;
    const suggestedName = renderedResult.filename || `StudioCut_Export.${format}`;
    const ext = (suggestedName.split('.').pop() || format || 'mp4').toLowerCase();
    const mimeMap = {
      mp4: 'video/mp4',
      mkv: 'video/x-matroska',
      mov: 'video/quicktime',
      webm: 'video/webm',
      mp3: 'audio/mpeg',
      wav: 'audio/wav',
      ogg: 'audio/ogg',
      m4a: 'audio/mp4'
    };
    if (typeof window.showSaveFilePicker === 'function') {
      try {
        const fileHandle = await window.showSaveFilePicker({
          suggestedName,
          types: [{ description: `Arquivo ${ext.toUpperCase()}`, accept: { [mimeMap[ext] || 'application/octet-stream']: [`.${ext}`] } }]
        });
        setIsSavingFile(true);
        const res = await fetch(renderedResult.url);
        const writable = await fileHandle.createWritable();
        if (res.body && res.body.pipeTo) {
          await res.body.pipeTo(writable);
        } else {
          const blob = await res.blob();
          await writable.write(blob);
          await writable.close();
        }
        setIsSavingFile(false);
        return;
      } catch (err) {
        setIsSavingFile(false);
        if (err?.name === 'AbortError') return;
      }
    }
    // Fallback for browsers without File System Access API
    const a = document.createElement('a');
    a.href = renderedResult.url;
    a.download = suggestedName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  if (!isOpen) return null;

  const gpuName = systemInfo?.gpuName || 'GPU Acelerada';
  const encoderLabel = systemInfo?.encoderLabel || 'NVENC';
  const isHw = systemInfo?.isHardwareAccelerated !== false;

  const resolutions = [
    { id: 'original', name: 'Original', desc: 'Mantém as dimensões originais' },
    { id: '1080p', name: '1080p Full HD', desc: '1920x1080 (Padrão ouro para web)' },
    { id: '720p', name: '720p HD', desc: '1280x720 (Mais leve para WhatsApp)' },
    { id: '4k', name: '4K Ultra HD', desc: '3840x2160 (Máxima fidelidade)' }
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg bg-[#141824] border border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800/80 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-lg bg-indigo-600/20 text-indigo-400">
              <Download className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">Exportação de Vídeo</h2>
              <p className="text-xs text-slate-400">Sem marca d'água • Aceleração por Hardware</p>
            </div>
          </div>

          {!isRendering && (
            <button
              onClick={onClose}
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Content */}
        <div className="p-5 space-y-4 text-xs">
          {/* While Rendering */}
          {isRendering ? (
            <div className="py-6 flex flex-col items-center justify-center space-y-4 text-center">
              <div className="relative w-20 h-20 flex items-center justify-center">
                <RefreshCw className="w-16 h-16 text-indigo-500 animate-spin opacity-80" />
                <span className="absolute font-mono font-extrabold text-sm text-white">
                  {renderProgress.percent}%
                </span>
              </div>

              <div>
                <h3 className="text-sm font-bold text-white">Renderizando com {gpuName}...</h3>
                <p className="text-slate-400 text-[11px] mt-1">
                  Aplicando filtros, cortes, legendas e codificação acelerada ({encoderLabel}) em alta velocidade.
                </p>
              </div>

              {/* Progress bar */}
              <div className="w-full bg-slate-800 rounded-full h-3 overflow-hidden border border-slate-700/60">
                <div
                  className="bg-gradient-to-r from-indigo-500 via-cyan-400 to-emerald-400 h-full transition-all duration-300"
                  style={{ width: `${renderProgress.percent}%` }}
                />
              </div>
            </div>
          ) : renderedResult ? (
            /* When Finished */
            <div className="space-y-4">
              <div className="p-3 bg-emerald-950/30 border border-emerald-500/40 rounded-xl flex items-center gap-3">
                <CheckCircle2 className="w-6 h-6 text-emerald-400 shrink-0" />
                <div>
                  <h3 className="font-bold text-emerald-300">Vídeo Renderizado com Sucesso!</h3>
                  <p className="text-slate-400 text-[11px]">
                    Seu arquivo foi gerado sem nenhuma marca d'água e em alta resolução.
                  </p>
                </div>
              </div>

              {/* Finished Media Preview */}
              {/\.(mp3|wav|ogg|m4a)$/i.test(renderedResult.filename || '') ? (
                <div className="p-4 bg-slate-900 rounded-xl border border-slate-800 flex flex-col items-center gap-2">
                  <span className="text-[11px] font-semibold text-emerald-300">{renderedResult.filename}</span>
                  <audio src={renderedResult.url} controls className="w-full" />
                </div>
              ) : (
                <div className="aspect-video bg-black rounded-lg overflow-hidden border border-slate-800 shadow">
                  <video
                    src={renderedResult.url}
                    controls
                    className="w-full h-full object-contain"
                  />
                </div>
              )}

              <div className="flex flex-col gap-2 pt-2">
                {autoSavedLabel && (
                  <div className="text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-3 py-1.5 flex items-center gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Salvo automaticamente como <strong>{autoSavedLabel}</strong></span>
                  </div>
                )}
                <div className="flex gap-2">
                <button
                  type="button"
                  disabled={isSavingFile}
                  onClick={handleSaveToDisk}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-indigo-600 hover:from-emerald-500 hover:to-indigo-500 text-white font-bold text-center flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20 cursor-pointer disabled:opacity-60"
                >
                  <FolderOpen className="w-4 h-4" />
                  <span>{isSavingFile ? 'Salvando arquivo...' : (autoSavedLabel ? 'Salvar Cópia em...' : 'Salvar Arquivo em...')}</span>
                </button>

                <button
                  onClick={onResetResult}
                  className="py-2.5 px-3 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/35 text-indigo-300 font-semibold cursor-pointer border border-indigo-500/40 flex items-center gap-1.5"
                  title="Configurar e gerar uma nova exportação"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Nova Exportação</span>
                </button>

                <button
                  onClick={onClose}
                  className="py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold cursor-pointer border border-slate-700"
                >
                  Voltar ao Editor
                </button>
                </div>
              </div>
            </div>
          ) : (
            /* Configure Settings Before Export */
            <div className="space-y-4">
              {/* Custom Output Filename */}
              <div>
                <label className="block font-bold text-slate-300 mb-1.5">
                  Nome do Arquivo de Exportação:
                </label>
                <div className="flex items-center bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 focus-within:border-indigo-500">
                  <input
                    type="text"
                    value={exportFilename}
                    onChange={(e) => setExportFilename(e.target.value)}
                    placeholder="Ex: formatura_pre_ii_parte1"
                    className="flex-1 bg-transparent text-slate-100 placeholder:text-slate-500 outline-none text-xs"
                  />
                  <span className="text-[11px] font-mono text-slate-500 ml-2">.{format}</span>
                </div>
              </div>

              {/* Format Selector (Video & Audio-Only) */}
              <div className="space-y-2">
                <label className="block font-bold text-slate-300">
                  Formato de Saída:
                </label>
                <div className="space-y-1.5">
                  <div className="text-[10px] text-slate-400 font-semibold">Vídeo Completo</div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {VIDEO_FORMATS.map(f => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setFormat(f.id)}
                        className={`py-1.5 px-2 rounded-lg border text-center transition cursor-pointer ${
                          format === f.id
                            ? 'bg-indigo-600/25 border-indigo-500 text-white'
                            : 'bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-700'
                        }`}
                      >
                        <div className="font-bold text-[11px]">{f.label}</div>
                        <div className="text-[9px] text-slate-500">{f.desc}</div>
                      </button>
                    ))}
                  </div>
                  <div className="text-[10px] text-slate-400 font-semibold pt-1">Somente Faixa de Áudio</div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {AUDIO_FORMATS.map(f => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setFormat(f.id)}
                        className={`py-1.5 px-2 rounded-lg border text-center transition cursor-pointer ${
                          format === f.id
                            ? 'bg-emerald-600/25 border-emerald-500 text-emerald-200'
                            : 'bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-700'
                        }`}
                      >
                        <div className="font-bold text-[11px]">{f.label}</div>
                        <div className="text-[9px] text-slate-500">{f.desc}</div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Resolution options */}
              {!isAudioOnly && (
              <div>
                <label className="block font-bold text-slate-300 mb-2">
                  Resolução de Saída:
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {resolutions.map(r => (
                    <div
                      key={r.id}
                      onClick={() => setResolution(r.id)}
                      className={`p-2.5 rounded-lg border transition cursor-pointer ${
                        resolution === r.id
                          ? 'bg-indigo-950/40 border-indigo-500 text-white'
                          : 'bg-slate-900/60 border-slate-800 text-slate-400 hover:border-slate-700'
                      }`}
                    >
                      <div className="font-bold text-slate-200">{r.name}</div>
                      <div className="text-[10px] text-slate-500">{r.desc}</div>
                    </div>
                  ))}
                </div>
              </div>
              )}

              {/* Hardware Acceleration info */}
              {!isAudioOnly && (
              <div className="bg-slate-900/60 p-3 rounded-xl border border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className={`p-1.5 rounded-lg ${isHw ? 'bg-emerald-500/20 text-emerald-400' : 'bg-slate-700/20 text-slate-400'}`}>
                    <Zap className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="font-bold text-slate-200">
                      {isHw ? `Aceleração de Hardware (${encoderLabel})` : 'Renderização por CPU (Multi-Core)'}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {isHw
                        ? `Utiliza o hardware dedicado de ${gpuName} para renderização veloz`
                        : 'Utiliza todos os núcleos do processador para codificação universal'}
                    </div>
                  </div>
                </div>

                <input
                  type="checkbox"
                  checked={useHardware}
                  onChange={(e) => setUseHardware(e.target.checked)}
                  className="rounded bg-slate-800 border-slate-700 text-indigo-600 focus:ring-0 cursor-pointer h-4 w-4"
                />
              </div>
              )}

              <div className="pt-2">
                <button
                  onClick={handleStartWithSavePrompt}
                  className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-indigo-600 via-indigo-500 to-cyan-500 hover:from-indigo-500 hover:to-cyan-400 text-white font-bold text-sm shadow-xl shadow-indigo-600/30 flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-cyan-200" />
                  <span>Iniciar Renderização Gratuita</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

