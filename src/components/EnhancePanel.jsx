import React, { useState, useEffect } from 'react';
import { Sparkles, Eye, Smartphone, Zap, CheckCircle2, Sliders, ShieldCheck, Play, RefreshCw, X, Layers, Film } from 'lucide-react';
import { useDialog } from './DialogProvider.jsx';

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
          Restauração de Vídeo (WhatsApp & Baixa Resolução)
        </h3>
        <p className="text-slate-400 text-[11px]">
          Filtros calibrados para corrigir compressão. Selecione onde aplicar e escolha a melhoria desejada.
        </p>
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
  );
}
