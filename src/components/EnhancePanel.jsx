import React, { useState, useEffect } from 'react';
import { Sparkles, Eye, Smartphone, Zap, CheckCircle2, Sliders, ShieldCheck, Play, RefreshCw, X, Layers, Film, Sun, Palette, Wand2, RotateCcw } from 'lucide-react';
import { useDialog } from './DialogProvider.jsx';

const DEFAULT_COLOR_ADJUST = {
  temperature: 0,
  tint: 0,
  brightness: 0,
  contrast: 0,
  highlights: 0,
  shadows: 0,
  whites: 0,
  blacks: 0,
  vibrance: 0,
  saturation: 0,
  sharpness: 0,
  clarity: 0,
  vignette: 0
};

const AUTO_COLOR_ADJUST = {
  temperature: 4,
  tint: 0,
  brightness: 8,
  contrast: 16,
  highlights: -10,
  shadows: 18,
  whites: 10,
  blacks: -8,
  vibrance: 18,
  saturation: 8,
  sharpness: 25,
  clarity: 16,
  vignette: 0
};

const COLOR_SECTIONS = [
  {
    title: 'Balanço de Brancos',
    icon: Sun,
    items: [
      { key: 'temperature', label: 'Temperatura', min: -100, max: 100, track: 'from-sky-500/40 via-slate-600 to-amber-500/50' },
      { key: 'tint', label: 'Matiz', min: -100, max: 100, track: 'from-emerald-500/40 via-slate-600 to-fuchsia-500/40' }
    ]
  },
  {
    title: 'Iluminação',
    icon: Sun,
    items: [
      { key: 'brightness', label: 'Brilho', min: -100, max: 100 },
      { key: 'contrast', label: 'Contraste', min: -100, max: 100 },
      { key: 'highlights', label: 'Destaques', min: -100, max: 100 },
      { key: 'shadows', label: 'Sombras', min: -100, max: 100 },
      { key: 'whites', label: 'Brancos', min: -100, max: 100 },
      { key: 'blacks', label: 'Pretos', min: -100, max: 100 }
    ]
  },
  {
    title: 'Cor',
    icon: Palette,
    items: [
      { key: 'vibrance', label: 'Vibração', min: -100, max: 100 },
      { key: 'saturation', label: 'Saturação', min: -100, max: 100 }
    ]
  },
  {
    title: 'Textura',
    icon: Eye,
    items: [
      { key: 'sharpness', label: 'Nitidez', min: 0, max: 100 },
      { key: 'clarity', label: 'Claridade', min: -100, max: 100 },
      { key: 'vignette', label: 'Vinheta', min: 0, max: 100 }
    ]
  }
];

export default function EnhancePanel({
  enhancement,
  setEnhancement,
  verticalAspect,
  setVerticalAspect,
  videoPath,
  currentTime,
  clips = [],
  setClips = () => {},
  selectedClipId = null,
  selectedClipIds = []
}) {
  const { showAlert } = useDialog();
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [applyScope, setApplyScope] = useState('selected'); // 'selected' | 'all'
  const [aiAvailable, setAiAvailable] = useState(false);
  const [aiProgress, setAiProgress] = useState(null); // { percent, message }
  const [aiModel, setAiModel] = useState('auto'); // 'auto' | 'realesrgan-x4plus' | 'realesr-animevideov3'
  const [subMode, setSubMode] = useState('adjust'); // 'adjust' | 'presets'

  useEffect(() => {
    fetch('/api/ai-status')
      .then(r => r.json())
      .then(d => setAiAvailable(!!d.available))
      .catch(() => setAiAvailable(false));
  }, []);

  const selectedClipIndex = clips.findIndex(c => c.id === selectedClipId);
  const selectedClip = clips[selectedClipIndex] || clips[0];
  const targetClipIds = selectedClipIds.length > 0 ? selectedClipIds : (selectedClip ? [selectedClip.id] : []);

  const presets = [
    {
      id: 'cas_rtx',
      title: '⚡ Super Nitidez RTX (CAS Adaptativo)',
      badge: 'Recomendado para Zoom',
      desc: 'Tecnologia AMD/NVIDIA FidelityFX CAS: reconstrói contornos, elimina borrões e evita pixelamento ao dar zoom.',
      icon: Sparkles,
      gradient: 'from-cyan-500/20 to-blue-500/20',
      border: 'border-cyan-500/40 text-cyan-300'
    },
    {
      id: 'whatsapp_turbo',
      title: 'WhatsApp Turbo (Recomendado)',
      badge: 'Mais Popular',
      desc: 'Remove ruído e blocos de compressão, realça nitidez de bordas e calibra saturação e contraste.',
      icon: Zap,
      gradient: 'from-emerald-500/20 to-indigo-500/20',
      border: 'border-emerald-500/40 text-emerald-300'
    },
    {
      id: 'super_1080p',
      title: 'Upscaling para Full HD 1080p',
      badge: 'Alta Definição',
      desc: 'Redimensiona usando o algoritmo Lanczos de alta fidelidade com reforço de contornos.',
      icon: Sparkles,
      gradient: 'from-indigo-500/20 to-cyan-500/20',
      border: 'border-indigo-500/40 text-indigo-300'
    },
    {
      id: 'sharpen',
      title: 'Super Nitidez (Unsharp Mask)',
      badge: 'Foco Nítido',
      desc: 'Recupera foco e nitidez em textos e rostos que ficaram embaçados ou borrados.',
      icon: Eye,
      gradient: 'from-amber-500/20 to-orange-500/20',
      border: 'border-amber-500/40 text-amber-300'
    },
    {
      id: 'denoise',
      title: 'Limpeza de Granulação (Denoise)',
      badge: 'Suavização',
      desc: 'Suaviza granulação escura e artefatos de vídeo gravado em baixa luminosidade.',
      icon: ShieldCheck,
      gradient: 'from-purple-500/20 to-pink-500/20',
      border: 'border-purple-500/40 text-purple-300'
    },
    {
      id: 'none',
      title: 'Sem Melhoria (Original)',
      desc: 'Mantém a imagem exatamente como foi gravada, sem filtros adicionais.',
      icon: Sliders,
      gradient: 'from-slate-800 to-slate-900',
      border: 'border-slate-700 text-slate-400'
    }
  ];

  // Determine which enhancement is currently active based on scope
  const currentActive = applyScope === 'selected'
    ? (selectedClip?.enhancement || 'none')
    : enhancement;

  const currentColorAdjust = {
    ...DEFAULT_COLOR_ADJUST,
    ...(selectedClip?.colorAdjust || {})
  };

  const hasAnyColorAdjust = Object.keys(DEFAULT_COLOR_ADJUST).some(
    (k) => (currentColorAdjust[k] || 0) !== 0
  );

  const updateColorAdjust = (patch, forceAll = false) => {
    setClips(prev => prev.map(c => {
      const shouldUpdate = forceAll || applyScope === 'all' || targetClipIds.includes(c.id);
      if (!shouldUpdate) return c;
      const merged = { ...DEFAULT_COLOR_ADJUST, ...(c.colorAdjust || {}), ...patch };
      return { ...c, colorAdjust: merged };
    }));
  };

  const resetColorAdjust = () => {
    setClips(prev => prev.map(c => {
      const shouldReset = applyScope === 'all' || targetClipIds.includes(c.id);
      if (!shouldReset) return c;
      return { ...c, colorAdjust: { ...DEFAULT_COLOR_ADJUST } };
    }));
  };

  const handleSelectPreset = (presetId) => {
    if (applyScope === 'selected' && targetClipIds.length > 0) {
      const idSet = new Set(targetClipIds);
      setClips(prev => prev.map(c => idSet.has(c.id) ? { ...c, enhancement: presetId } : c));
    } else {
      setEnhancement(presetId);
      // Clear individual clip overrides when applying to all
      setClips(prev => prev.map(c => ({ ...c, enhancement: undefined })));
    }
  };

  const handleGeneratePreview = async () => {
    if (!videoPath) return;
    setIsPreviewLoading(true);
    setPreviewUrl(null);

    const targetEnhancement = applyScope === 'selected'
      ? (selectedClip?.enhancement || enhancement)
      : enhancement;

    try {
      const res = await fetch('/api/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          inputVideo: videoPath,
          startTime: Math.max(0, currentTime - 0.5),
          enhancement: targetEnhancement
        })
      });
      const data = await res.json();
      if (data.success && data.url) {
        setPreviewUrl(data.url);
      } else {
        showAlert('Erro ao gerar prévia: ' + (data.error || 'Falha'));
      }
    } catch (err) {
      showAlert('Erro de conexão ao gerar prévia: ' + err.message);
    } finally {
      setIsPreviewLoading(false);
    }
  };

  const handleRunAiEnhance = async () => {
    if (!selectedClip) return;
    const srcPath = selectedClip.videoPath || videoPath;
    if (!srcPath) {
      showAlert('Nenhum arquivo de mídia encontrado para este trecho.');
      return;
    }
    const isImg = selectedClip.clipType === 'image' || /\.(jpg|jpeg|png|webp|gif)$/i.test(srcPath);
    const chosenModel = aiModel === 'auto'
      ? 'realesrgan-x4plus'
      : aiModel;

    setAiProgress({ percent: 5, message: 'Iniciando motor de IA (Real-ESRGAN)...' });

    try {
      const response = await fetch('/api/enhance-ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          inputPath: srcPath,
          isImage: isImg,
          start: isImg ? 0 : (selectedClip.start || 0),
          end: isImg ? 0 : (selectedClip.end || 0),
          scale: 2,
          model: chosenModel
        })
      });

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';

        for (const ev of events) {
          const lines = ev.split('\n');
          let eventType = '';
          let dataStr = '';
          for (const l of lines) {
            if (l.startsWith('event: ')) eventType = l.slice(7).trim();
            if (l.startsWith('data: ')) dataStr = l.slice(6).trim();
          }
          if (!dataStr) continue;
          const data = JSON.parse(dataStr);
          if (eventType === 'progress') {
            setAiProgress(data);
          } else if (eventType === 'complete') {
            setClips(prev => prev.map(c => {
              if (c.id !== selectedClip.id) return c;
              if (isImg) {
                return { ...c, videoUrl: data.url, videoPath: data.path, aiEnhanced: true };
              }
              const newDur = data.duration || Math.max(0.1, (c.end || 0) - (c.start || 0));
              return {
                ...c,
                videoUrl: data.url,
                videoPath: data.path,
                start: 0,
                end: newDur,
                aiEnhanced: true
              };
            }));
            setAiProgress(null);
            showAlert('Restauração por IA concluída! A pré-visualização já foi atualizada.');
          } else if (eventType === 'error') {
            setAiProgress(null);
            showAlert('Erro na restauração por IA: ' + data.error);
          }
        }
      }
    } catch (err) {
      setAiProgress(null);
      showAlert('Erro ao executar IA: ' + err.message);
    }
  };

  return (
    <div className="space-y-4 text-xs">
      <div>
        <h3 className="font-bold text-slate-200 text-sm flex items-center gap-2 mb-1">
          <Sparkles className="w-4 h-4 text-cyan-400" />
          Ajustes de Imagem, Cor & Restauração
        </h3>
        <p className="text-slate-400 text-[11px]">
          Ajuste brilho, contraste, nitidez, tons e cor em tempo real para fotos e vídeos.
        </p>
      </div>

      {/* Mode Switch: Ajuste Fino (Canva-style) vs Filtros & IA */}
      <div className="grid grid-cols-2 gap-1.5 bg-slate-900/90 p-1 rounded-xl border border-slate-800">
        <button
          type="button"
          onClick={() => setSubMode('adjust')}
          className={`py-1.5 px-2.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
            subMode === 'adjust'
              ? 'bg-gradient-to-r from-indigo-600 to-cyan-600 text-white shadow'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <Sliders className="w-3.5 h-3.5" />
          <span>Ajustar Cor & Luz</span>
        </button>
        <button
          type="button"
          onClick={() => setSubMode('presets')}
          className={`py-1.5 px-2.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
            subMode === 'presets'
              ? 'bg-gradient-to-r from-indigo-600 to-cyan-600 text-white shadow'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Filtros & IA</span>
        </button>
      </div>

      {/* Scope Selector: Apply to whole video OR only selected clip */}
      <div className="bg-slate-900/90 p-2.5 rounded-xl border border-slate-800 space-y-1.5">
        <label className="block text-[11px] font-bold text-slate-300">
          Onde aplicar o filtro de melhoria?
        </label>
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={() => setApplyScope('all')}
            className={`py-1.5 px-2 rounded-lg border text-center transition cursor-pointer flex items-center justify-center gap-1.5 ${
              applyScope === 'all'
                ? 'bg-indigo-600 text-white border-indigo-500 font-bold'
                : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-white'
            }`}
          >
            <Film className="w-3.5 h-3.5" />
            <span>Em Todo o Vídeo</span>
          </button>

          <button
            onClick={() => setApplyScope('selected')}
            className={`py-1.5 px-2 rounded-lg border text-center transition cursor-pointer flex items-center justify-center gap-1.5 ${
              applyScope === 'selected'
                ? 'bg-indigo-600 text-white border-indigo-500 font-bold'
                : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Só no Trecho {selectedClipIndex + 1}</span>
          </button>
        </div>

        {applyScope === 'selected' && (
          <p className="text-[10px] text-indigo-300 pt-0.5">
            O filtro escolhido abaixo será aplicado <b>apenas no Trecho {selectedClipIndex + 1}</b> (de {selectedClip?.start.toFixed(1)}s a {selectedClip?.end.toFixed(1)}s).
          </p>
        )}
      </div>

      {subMode === 'adjust' && (
        <div className="space-y-3">
          {/* Auto-Enhance & Reset Actions */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => updateColorAdjust(AUTO_COLOR_ADJUST)}
              disabled={!selectedClip}
              className="flex-1 py-2 px-3 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 disabled:opacity-40 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-md shadow-indigo-500/20 cursor-pointer transition"
            >
              <Wand2 className="w-3.5 h-3.5" />
              <span>Ajuste Automático</span>
            </button>
            <button
              type="button"
              onClick={resetColorAdjust}
              disabled={!hasAnyColorAdjust}
              title="Zerar todos os ajustes deste trecho"
              className="py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-300 text-xs font-semibold border border-slate-700 flex items-center gap-1 cursor-pointer transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Zerar</span>
            </button>
          </div>

          {!selectedClip ? (
            <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800 text-center text-slate-400 text-xs">
              Selecione uma foto ou vídeo na linha do tempo para ajustar cor e iluminação.
            </div>
          ) : (
            <div className="space-y-3">
              {COLOR_SECTIONS.map((section) => {
                const SecIcon = section.icon;
                return (
                  <div key={section.title} className="bg-slate-900/70 border border-slate-800/90 rounded-xl p-3 space-y-2.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-200 border-b border-slate-800 pb-1.5">
                      <SecIcon className="w-3.5 h-3.5 text-cyan-400" />
                      <span>{section.title}</span>
                    </div>
                    <div className="space-y-2">
                      {section.items.map((item) => {
                        const val = currentColorAdjust[item.key] || 0;
                        return (
                          <div key={item.key} className="space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <button
                                type="button"
                                onClick={() => updateColorAdjust({ [item.key]: 0 })}
                                title="Clique para zerar este ajuste"
                                className={`font-medium transition cursor-pointer ${
                                  val !== 0 ? 'text-cyan-300 hover:text-cyan-200' : 'text-slate-300 hover:text-white'
                                }`}
                              >
                                {item.label}
                              </button>
                              <span className={`font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-950 border ${
                                val !== 0 ? 'border-cyan-500/40 text-cyan-300' : 'border-slate-800 text-slate-400'
                              }`}>
                                {val > 0 ? `+${val}` : val}
                              </span>
                            </div>
                            <input
                              type="range"
                              min={item.min}
                              max={item.max}
                              step={1}
                              value={val}
                              onChange={(e) => updateColorAdjust({ [item.key]: Number(e.target.value) })}
                              className={`w-full h-1.5 rounded-lg appearance-none cursor-pointer accent-cyan-400 ${
                                item.track ? `bg-gradient-to-r ${item.track}` : 'bg-slate-800'
                              }`}
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {clips.length > 1 && hasAnyColorAdjust && (
                <button
                  type="button"
                  onClick={() => updateColorAdjust(currentColorAdjust, true)}
                  className="w-full py-1.5 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 text-[11px] font-semibold border border-slate-700 cursor-pointer transition"
                >
                  Copiar ajustes deste trecho para todos os {clips.length} trechos
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {subMode === 'presets' && (
        <div className="space-y-4">
      {/* AI Neural Super-Resolution (Real-ESRGAN) */}
      {aiAvailable && selectedClip && (
        <div className="bg-gradient-to-br from-emerald-950/50 via-slate-900 to-cyan-950/40 p-3.5 rounded-xl border border-emerald-500/40 space-y-2.5 shadow-lg">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-emerald-400" />
              <span className="font-bold text-emerald-200 text-xs">Restauração Neural por IA (2x)</span>
            </div>
            <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 font-bold">
              RTX / Grátis
            </span>
          </div>

          <p className="text-[10px] text-slate-300 leading-relaxed">
            Reconstrói detalhes reais em fotos e trechos de vídeo de baixa qualidade (WhatsApp) usando rede neural local na sua GPU e já atualiza a tela do editor.
          </p>

          <div className="flex items-center gap-1.5 text-[10px]">
            <span className="text-slate-400 shrink-0">Modelo:</span>
            <select
              value={aiModel}
              onChange={(e) => setAiModel(e.target.value)}
              disabled={!!aiProgress}
              className="flex-1 bg-slate-950 border border-slate-700 rounded-md px-2 py-1 text-slate-200 text-[10px]"
            >
              <option value="auto">Automático (Real-ESRGAN x4plus — Fotos e Vídeos Reais)</option>
              <option value="realesrgan-x4plus">Máxima Fidelidade (Real-ESRGAN x4plus)</option>
              <option value="realesr-animevideov3">Rápido / Animações (realesr-animevideov3)</option>
            </select>
          </div>

          {aiProgress ? (
            <div className="space-y-1.5 pt-1">
              <div className="flex justify-between text-[10px] text-emerald-300 font-semibold">
                <span className="truncate pr-2">{aiProgress.message}</span>
                <span className="font-mono shrink-0">{aiProgress.percent}%</span>
              </div>
              <div className="w-full h-2 bg-slate-950 rounded-full overflow-hidden border border-emerald-500/30">
                <div
                  className="h-full bg-gradient-to-r from-emerald-500 to-cyan-400 transition-all duration-300"
                  style={{ width: `${aiProgress.percent}%` }}
                />
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleRunAiEnhance}
              className="w-full py-2 px-3 rounded-lg bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 text-white font-bold text-xs shadow-md shadow-emerald-600/20 flex items-center justify-center gap-2 cursor-pointer transition"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>
                {selectedClip.aiEnhanced
                  ? `Reprocessar Trecho ${selectedClipIndex + 1} com IA`
                  : `Restaurar Trecho ${selectedClipIndex + 1} com IA`}
              </span>
            </button>
          )}
        </div>
      )}

      {/* Preset cards */}
      <div className="space-y-2">
        {presets.map((p) => {
          const isSelected = currentActive === p.id;
          const Icon = p.icon;
          return (
            <div
              key={p.id}
              onClick={() => handleSelectPreset(p.id)}
              className={`p-3 rounded-xl border transition cursor-pointer relative overflow-hidden ${
                isSelected
                  ? `bg-gradient-to-r ${p.gradient} border-indigo-500 shadow-md shadow-indigo-500/10`
                  : 'bg-slate-900/60 border-slate-800/80 hover:border-slate-700'
              }`}
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2">
                  <div className={`p-1.5 rounded-lg bg-slate-800 ${isSelected ? p.border : 'text-slate-400'}`}>
                    <Icon className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="font-bold text-slate-200">{p.title}</span>
                    {p.badge && (
                      <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 font-semibold">
                        {p.badge}
                      </span>
                    )}
                  </div>
                </div>

                {isSelected && (
                  <CheckCircle2 className="w-4 h-4 text-cyan-400" />
                )}
              </div>

              <p className="text-[11px] text-slate-400 mt-1.5 leading-relaxed pl-8">
                {p.desc}
              </p>
            </div>
          );
        })}
      </div>

      {/* Button to Generate 3-second quick enhanced preview */}
      {currentActive !== 'none' && videoPath && (
        <div className="bg-indigo-950/30 border border-indigo-500/30 p-3 rounded-xl space-y-2">
          <div className="flex items-center justify-between text-indigo-300 font-semibold text-[11px]">
            <span>Quer conferir a diferença antes de exportar?</span>
          </div>

          <button
            onClick={handleGeneratePreview}
            disabled={isPreviewLoading}
            className="w-full py-2 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold transition flex items-center justify-center gap-2 shadow-md shadow-indigo-600/20 cursor-pointer"
          >
            {isPreviewLoading ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>Processando prévia de 3s...</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Gerar Prévia Rápida de 3 Segundos</span>
              </>
            )}
          </button>

          {previewUrl && (
            <div className="mt-3 p-2 bg-black rounded-lg border border-slate-700 space-y-2">
              <div className="flex items-center justify-between text-[10px] text-slate-300 font-bold">
                <span className="text-emerald-400">Resultado do Filtro Aplicado:</span>
                <button
                  onClick={() => setPreviewUrl(null)}
                  className="text-slate-400 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <video
                src={previewUrl}
                controls
                autoPlay
                className="w-full rounded border border-slate-800"
              />
            </div>
          )}
        </div>
      )}

      {/* Vertical 9:16 with Blurred Background Option */}
      <div className="bg-slate-900/60 p-3.5 rounded-xl border border-slate-800 space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-indigo-400" />
            <span className="font-bold text-slate-200">Formato Vertical 9:16 (Reels/Status)</span>
          </div>

          <button
            onClick={() => setVerticalAspect(!verticalAspect)}
            className={`px-3 py-1 rounded-lg font-bold text-xs transition border cursor-pointer ${
              verticalAspect
                ? 'bg-indigo-600 text-white border-indigo-500'
                : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-white'
            }`}
          >
            {verticalAspect ? 'Ativado' : 'Desativado'}
          </button>
        </div>
        <p className="text-[11px] text-slate-400">
          Transforma vídeos horizontais em 9:16 vertical preenchendo as faixas laterais com uma versão desfocada do próprio vídeo.
        </p>
      </div>
        </div>
      )}
    </div>
  );
}
