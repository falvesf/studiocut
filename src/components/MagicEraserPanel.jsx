import React, { useState } from 'react';
import {
  Eraser,
  Square,
  Circle,
  RectangleHorizontal,
  Trash2,
  Eye,
  Sparkles,
  RotateCcw,
  Clock,
  CheckCircle2,
  X
} from 'lucide-react';
import { useDialog } from './DialogProvider.jsx';

export default function MagicEraserPanel({
  clips = [],
  selectedClipId = null,
  onUpdateClip = () => {},
  selectedRegionId = null,
  setSelectedRegionId = () => {},
  currentTime = 0
}) {
  const { showAlert } = useDialog();
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [isBaking, setIsBaking] = useState(false);
  const [bakeProgress, setBakeProgress] = useState(null);

  const selectedClip = clips.find(c => c.id === selectedClipId) || clips[0];

  if (!selectedClip) {
    return (
      <div className="p-4 text-center text-slate-400 text-xs">
        Adicione ou selecione um clipe na timeline para remover textos ou objetos.
      </div>
    );
  }

  const regions = Array.isArray(selectedClip.eraseRegions) ? selectedClip.eraseRegions : [];
  const activeRegion = regions.find(r => r.id === selectedRegionId) || regions[0] || null;
  const clipDuration = Math.max(0.1, (selectedClip.end || 0) - (selectedClip.start || 0));
  const clipLocalTime = Math.max(
    0,
    Math.min(
      clipDuration,
      ((currentTime - (selectedClip.timelineStart || 0)) * (selectedClip.speed || 1.0))
    )
  );
  const sourceTime = (selectedClip.start || 0) + clipLocalTime;

  const updateRegions = (nextRegions) => {
    setPreviewUrl(null);
    onUpdateClip(selectedClip.id, { eraseRegions: nextRegions });
  };

  const handleAddRegion = (shape = 'rect') => {
    const newId = `erase_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    const isSquareLike = shape === 'ellipse' || shape === 'square';
    const newRegion = {
      id: newId,
      shape: shape === 'square' ? 'ellipse' : shape,
      mode: 'inpaint',
      strength: 18,
      x: 0.35,
      y: 0.72,
      w: isSquareLike ? 0.22 : 0.30,
      h: isSquareLike ? 0.22 : 0.14,
      startTime: null,
      endTime: null
    };
    const next = [...regions, newRegion];
    updateRegions(next);
    setSelectedRegionId(newId);
  };

  const handleUpdateRegion = (id, patch) => {
    updateRegions(regions.map(r => (r.id === id ? { ...r, ...patch } : r)));
  };

  const handleDeleteRegion = (id) => {
    const next = regions.filter(r => r.id !== id);
    updateRegions(next);
    if (selectedRegionId === id) {
      setSelectedRegionId(next[0]?.id || null);
    }
  };

  const handlePreviewFrame = async () => {
    if (regions.length === 0) return;
    setIsPreviewLoading(true);
    try {
      const res = await fetch('/api/erase-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          videoPath: selectedClip.videoPath,
          timeSec: sourceTime,
          regions
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao gerar prévia.');
      setPreviewUrl(`${data.previewUrl}?t=${Date.now()}`);
    } catch (err) {
      await showAlert(err.message || 'Falha ao gerar prévia.', 'Erro');
    } finally {
      setIsPreviewLoading(false);
    }
  };

  const handleBakeToClip = async () => {
    if (regions.length === 0) return;
    setIsBaking(true);
    setBakeProgress({ percent: 5, message: 'Iniciando remoção no clipe...' });
    try {
      const response = await fetch('/api/erase-object', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          videoPath: selectedClip.videoPath,
          regions,
          useNvenc: true
        })
      });

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split('\n\n');
        buffer = parts.pop() || '';
        for (const chunk of parts) {
          if (!chunk.startsWith('data: ')) continue;
          const ev = JSON.parse(chunk.slice(6));
          if (ev.type === 'progress') {
            setBakeProgress({ percent: ev.percent || 0, message: ev.message || 'Processando...' });
          } else if (ev.type === 'error') {
            throw new Error(ev.error || 'Falha ao aplicar remoção.');
          } else if (ev.type === 'complete') {
            onUpdateClip(selectedClip.id, {
              originalVideoUrl: selectedClip.originalVideoUrl || selectedClip.videoUrl,
              originalVideoPath: selectedClip.originalVideoPath || selectedClip.videoPath,
              videoUrl: ev.url,
              videoPath: ev.path,
              eraseRegions: []
            });
            setSelectedRegionId(null);
            setPreviewUrl(null);
          }
        }
      }
    } catch (err) {
      await showAlert(err.message || 'Erro ao aplicar remoção no clipe.', 'Erro');
    } finally {
      setIsBaking(false);
      setBakeProgress(null);
    }
  };

  const handleRestoreOriginal = () => {
    if (!selectedClip.originalVideoUrl || !selectedClip.originalVideoPath) return;
    onUpdateClip(selectedClip.id, {
      videoUrl: selectedClip.originalVideoUrl,
      videoPath: selectedClip.originalVideoPath,
      originalVideoUrl: null,
      originalVideoPath: null
    });
    setPreviewUrl(null);
  };

  const shapeLabel = (s) => {
    if (s === 'ellipse') return 'Círculo / Elipse';
    if (s === 'roundrect') return 'Cantos Arredondados';
    return 'Retângulo / Quadrado';
  };

  return (
    <div className="space-y-4 text-xs pb-6">
      {/* Header info */}
      <div className="p-3 rounded-xl bg-gradient-to-br from-rose-500/15 via-indigo-500/10 to-slate-900 border border-rose-500/30 space-y-1.5">
        <div className="flex items-center gap-2 text-rose-300 font-bold">
          <Eraser className="w-4 h-4 shrink-0" />
          <span>Removedor Mágico de Textos e Objetos</span>
        </div>
        <p className="text-[11px] text-slate-300 leading-relaxed">
          Escolha uma forma abaixo e arraste/redimensione diretamente sobre o vídeo no Player para apagar textos, legendas fixas, logos ou objetos no trecho.
        </p>
      </div>

      {/* Add shape buttons */}
      <div className="space-y-1.5">
        <label className="block text-[11px] font-bold text-slate-300">
          Demarcar nova área no vídeo:
        </label>
        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={() => handleAddRegion('rect')}
            className="py-2 px-2 rounded-xl bg-slate-900 hover:bg-indigo-600/20 border border-slate-700 hover:border-indigo-500/60 text-slate-200 font-semibold flex flex-col items-center gap-1 transition cursor-pointer"
          >
            <Square className="w-4 h-4 text-cyan-400" />
            <span className="text-[10px]">Retângulo</span>
          </button>
          <button
            type="button"
            onClick={() => handleAddRegion('ellipse')}
            className="py-2 px-2 rounded-xl bg-slate-900 hover:bg-indigo-600/20 border border-slate-700 hover:border-indigo-500/60 text-slate-200 font-semibold flex flex-col items-center gap-1 transition cursor-pointer"
          >
            <Circle className="w-4 h-4 text-rose-400" />
            <span className="text-[10px]">Círculo / Elipse</span>
          </button>
          <button
            type="button"
            onClick={() => handleAddRegion('roundrect')}
            className="py-2 px-2 rounded-xl bg-slate-900 hover:bg-indigo-600/20 border border-slate-700 hover:border-indigo-500/60 text-slate-200 font-semibold flex flex-col items-center gap-1 transition cursor-pointer"
          >
            <RectangleHorizontal className="w-4 h-4 text-emerald-400" />
            <span className="text-[10px]">Arredondado</span>
          </button>
        </div>
      </div>

      {/* Restore original button if previously baked */}
      {selectedClip.originalVideoUrl && (
        <button
          type="button"
          onClick={handleRestoreOriginal}
          className="w-full py-2 px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 font-bold flex items-center justify-center gap-2 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Restaurar Vídeo Original do Clipe</span>
        </button>
      )}

      {/* Active regions list */}
      {regions.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-300">
              Áreas Demarcadas ({regions.length})
            </span>
            <button
              type="button"
              onClick={() => { updateRegions([]); setSelectedRegionId(null); }}
              className="text-[10px] text-slate-400 hover:text-rose-400 cursor-pointer"
            >
              Limpar todas
            </button>
          </div>
          <div className="space-y-1">
            {regions.map((r, idx) => {
              const isSel = activeRegion?.id === r.id;
              return (
                <div
                  key={r.id}
                  onClick={() => setSelectedRegionId(r.id)}
                  className={`flex items-center justify-between px-2.5 py-2 rounded-lg border cursor-pointer transition ${
                    isSel
                      ? 'bg-rose-500/15 border-rose-500/60 text-white'
                      : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-4 h-4 rounded-full bg-rose-500/30 text-rose-200 text-[10px] font-bold flex items-center justify-center shrink-0">
                      {idx + 1}
                    </span>
                    <div className="truncate">
                      <span className="font-semibold">{shapeLabel(r.shape)}</span>
                      <span className="text-[10px] text-slate-400 ml-1.5">
                        ({r.mode === 'blur' ? 'Desfoque' : 'Mágica'})
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); handleDeleteRegion(r.id); }}
                    className="p-1 text-slate-400 hover:text-rose-400 cursor-pointer"
                    title="Remover marcação"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Selected region settings */}
      {activeRegion && (
        <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 space-y-3">
          {/* Mode */}
          <div className="space-y-1.5">
            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider">
              Tipo de Remoção
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => handleUpdateRegion(activeRegion.id, { mode: 'inpaint' })}
                className={`py-1.5 px-2 rounded-lg border text-[11px] font-bold cursor-pointer transition ${
                  (activeRegion.mode || 'inpaint') === 'inpaint'
                    ? 'bg-rose-600/25 border-rose-500 text-rose-200'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                Mágica (Apagar)
              </button>
              <button
                type="button"
                onClick={() => handleUpdateRegion(activeRegion.id, { mode: 'blur' })}
                className={`py-1.5 px-2 rounded-lg border text-[11px] font-bold cursor-pointer transition ${
                  activeRegion.mode === 'blur'
                    ? 'bg-indigo-600/25 border-indigo-500 text-indigo-200'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                Desfoque Suave
              </button>
            </div>
          </div>

          {activeRegion.mode === 'blur' && (
            <div className="space-y-1">
              <div className="flex justify-between text-[10px] text-slate-400">
                <span>Intensidade do Desfoque</span>
                <span className="text-slate-200 font-bold">{activeRegion.strength || 18}</span>
              </div>
              <input
                type="range"
                min={6}
                max={40}
                value={activeRegion.strength || 18}
                onChange={(e) => handleUpdateRegion(activeRegion.id, { strength: Number(e.target.value) })}
                className="w-full accent-indigo-500 cursor-pointer"
              />
            </div>
          )}

          {/* Time scope */}
          <div className="space-y-1.5">
            <label className="flex items-center gap-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
              <Clock className="w-3 h-3" />
              <span>Duração no Clipe</span>
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => handleUpdateRegion(activeRegion.id, { startTime: null, endTime: null })}
                className={`py-1.5 px-2 rounded-lg border text-[10px] font-bold cursor-pointer ${
                  activeRegion.startTime === null || activeRegion.startTime === undefined
                    ? 'bg-emerald-600/20 border-emerald-500/60 text-emerald-300'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                Clipe Inteiro
              </button>
              <button
                type="button"
                onClick={() => handleUpdateRegion(activeRegion.id, {
                  startTime: selectedClip.start || 0,
                  endTime: selectedClip.end || clipDuration
                })}
                className={`py-1.5 px-2 rounded-lg border text-[10px] font-bold cursor-pointer ${
                  activeRegion.startTime !== null && activeRegion.startTime !== undefined
                    ? 'bg-indigo-600/20 border-indigo-500/60 text-indigo-300'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                Trecho Específico
              </button>
            </div>

            {activeRegion.startTime !== null && activeRegion.startTime !== undefined && (
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <div className="flex items-center justify-between text-[10px] text-slate-400 mb-0.5">
                    <span>Início (s)</span>
                    <button
                      type="button"
                      onClick={() => handleUpdateRegion(activeRegion.id, { startTime: Number(sourceTime.toFixed(2)) })}
                      className="text-cyan-400 hover:underline cursor-pointer"
                    >
                      Atual
                    </button>
                  </div>
                  <input
                    type="number"
                    step="0.1"
                    min={selectedClip.start || 0}
                    max={selectedClip.end || clipDuration}
                    value={Number(activeRegion.startTime).toFixed(2)}
                    onChange={(e) => handleUpdateRegion(activeRegion.id, { startTime: Number(e.target.value) })}
                    className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-700 text-slate-100 text-[11px]"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between text-[10px] text-slate-400 mb-0.5">
                    <span>Fim (s)</span>
                    <button
                      type="button"
                      onClick={() => handleUpdateRegion(activeRegion.id, { endTime: Number(sourceTime.toFixed(2)) })}
                      className="text-cyan-400 hover:underline cursor-pointer"
                    >
                      Atual
                    </button>
                  </div>
                  <input
                    type="number"
                    step="0.1"
                    min={selectedClip.start || 0}
                    max={selectedClip.end || clipDuration}
                    value={Number(activeRegion.endTime ?? (selectedClip.end || clipDuration)).toFixed(2)}
                    onChange={(e) => handleUpdateRegion(activeRegion.id, { endTime: Number(e.target.value) })}
                    className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-700 text-slate-100 text-[11px]"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Preview & Apply buttons */}
      {regions.length > 0 && (
        <div className="space-y-2">
          <button
            type="button"
            disabled={isPreviewLoading || isBaking}
            onClick={handlePreviewFrame}
            className="w-full py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <Eye className="w-4 h-4 text-cyan-400" />
            <span>{isPreviewLoading ? 'Gerando Prévia...' : 'Visualizar Resultado (Frame Atual)'}</span>
          </button>

          {previewUrl && (
            <div className="relative rounded-xl overflow-hidden border border-cyan-500/50 bg-black">
              <button
                type="button"
                onClick={() => setPreviewUrl(null)}
                className="absolute top-1.5 right-1.5 p-1 rounded-full bg-black/70 text-slate-200 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
              <img src={previewUrl} alt="Prévia sem objeto" className="w-full max-h-48 object-contain" />
              <div className="px-2.5 py-1 bg-cyan-950/70 text-[10px] text-cyan-200 flex items-center gap-1.5">
                <CheckCircle2 className="w-3 h-3 text-cyan-400" />
                <span>Prévia do frame com a remoção aplicada</span>
              </div>
            </div>
          )}

          {bakeProgress && (
            <div className="p-2.5 rounded-xl bg-slate-900 border border-rose-500/40 space-y-1.5">
              <div className="flex justify-between text-[10px] font-bold text-rose-300">
                <span>{bakeProgress.message}</span>
                <span>{bakeProgress.percent}%</span>
              </div>
              <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-rose-500 to-indigo-500 transition-all duration-300"
                  style={{ width: `${bakeProgress.percent}%` }}
                />
              </div>
            </div>
          )}

          <button
            type="button"
            disabled={isBaking}
            onClick={handleBakeToClip}
            className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-rose-600 to-indigo-600 hover:from-rose-500 hover:to-indigo-500 text-white font-bold flex items-center justify-center gap-2 shadow-lg shadow-rose-600/20 cursor-pointer disabled:opacity-50"
          >
            <Sparkles className="w-4 h-4" />
            <span>{isBaking ? 'Processando Clipe...' : 'Aplicar no Clipe Agora'}</span>
          </button>

          <p className="text-[10px] text-slate-400 leading-relaxed text-center">
            Dica: se preferir, você também pode exportar direto — as marcações ativas são aplicadas automaticamente na renderização final.
          </p>
        </div>
      )}
    </div>
  );
}
