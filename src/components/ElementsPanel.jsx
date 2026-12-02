import React, { useState, useEffect, useRef } from 'react';
import { Shapes, Smile, Image as ImageIcon, Sparkles, Plus } from 'lucide-react';
import { renderElementToDataUrl } from '../utils/elementRenderer.js';
import { useDialog } from './DialogProvider.jsx';

export default function ElementsPanel({
  onInsertElement,
  onInsertWallpaper,
  clips = [],
  setClips = () => {},
  selectedClipId = null,
  setSelectedClipId = () => {}
}) {
  const { showAlert } = useDialog();
  const [fillColor, setFillColor] = useState('#0A4A8F');
  const [fillColor2, setFillColor2] = useState('#2563EB');
  const [solidColor, setSolidColor] = useState(false);
  const [borderColor, setBorderColor] = useState('#FFFFFF');
  const [borderWidth, setBorderWidth] = useState(0);
  const [borderRadius, setBorderRadius] = useState(32);
  const [opacity, setOpacity] = useState(100);
  const [isSaving, setIsSaving] = useState(false);
  const saveTimerRef = useRef(null);

  const SHAPE_DIMS = {
    pill: { w: 800, h: 200, br: 100 },
    rounded: { w: 600, h: 420, br: 32 },
    rect: { w: 600, h: 420, br: 0 },
    circle: { w: 500, h: 500, br: 100 },
    star: { w: 500, h: 500, br: 0 },
    triangle: { w: 500, h: 460, br: 0 },
    arrow: { w: 600, h: 420, br: 0 },
    'gradient-banner': { w: 900, h: 180, br: 0 }
  };

  const rawSelectedClip = clips.find(c => c.id === selectedClipId) || null;
  const inferredMatch = rawSelectedClip && !rawSelectedClip.shapeConfig
    ? (rawSelectedClip.videoName || '').match(/^Objeto_(pill|rounded|rect|circle|star|triangle|arrow|gradient-banner)/i)
    : null;
  const activeShapeConfig = rawSelectedClip?.shapeConfig || (inferredMatch ? {
    kind: 'shape',
    shape: inferredMatch[1].toLowerCase(),
    fillColor: '#0A4A8F',
    fillColor2: '#2563EB',
    solidColor: false,
    borderColor: '#FFFFFF',
    borderWidth: 0,
    borderRadius: SHAPE_DIMS[inferredMatch[1].toLowerCase()]?.br ?? 32,
    opacity: 100,
    width: SHAPE_DIMS[inferredMatch[1].toLowerCase()]?.w ?? 600,
    height: SHAPE_DIMS[inferredMatch[1].toLowerCase()]?.h ?? 420
  } : null);
  const selectedShapeClip = activeShapeConfig ? rawSelectedClip : null;

  useEffect(() => {
    if (!activeShapeConfig) return;
    setFillColor(activeShapeConfig.fillColor || '#0A4A8F');
    setFillColor2(activeShapeConfig.fillColor2 || '#2563EB');
    setSolidColor(Boolean(activeShapeConfig.solidColor));
    setBorderColor(activeShapeConfig.borderColor || '#FFFFFF');
    setBorderWidth(activeShapeConfig.borderWidth ?? 0);
    setBorderRadius(activeShapeConfig.borderRadius ?? (activeShapeConfig.shape === 'pill' ? 100 : activeShapeConfig.shape === 'rounded' ? 32 : 0));
    setOpacity(activeShapeConfig.opacity ?? 100);
  }, [selectedClipId]);

  const updateSelectedShape = (patch) => {
    if (!selectedShapeClip || !activeShapeConfig) return;
    const curSx = selectedShapeClip.scaleX !== undefined ? selectedShapeClip.scaleX : 1;
    const curSy = selectedShapeClip.scaleY !== undefined ? selectedShapeClip.scaleY : 1;
    const bakedW = curSx !== 1 ? Math.max(120, Math.round((activeShapeConfig.width || 600) * curSx)) : (activeShapeConfig.width || 600);
    const bakedH = curSy !== 1 ? Math.max(60, Math.round((activeShapeConfig.height || 420) * curSy)) : (activeShapeConfig.height || 420);
    const nextCfg = { ...activeShapeConfig, ...patch, width: bakedW, height: bakedH };
    const renderCfg = {
      ...nextCfg,
      fillColor2: nextCfg.solidColor ? nextCfg.fillColor : nextCfg.fillColor2,
      opacity: (nextCfg.opacity ?? 100) / 100
    };
    const dataUrl = renderElementToDataUrl(renderCfg);
    const clipId = selectedShapeClip.id;
    const clipName = selectedShapeClip.videoName || `Objeto_${nextCfg.shape}`;

    setClips(prev => prev.map(c => c.id === clipId ? {
      ...c,
      videoUrl: dataUrl,
      scaleX: 1,
      scaleY: 1,
      shapeConfig: nextCfg
    } : c));

    const overwriteMatch = String(selectedShapeClip.videoUrl || '').match(/\/elements\/([^?#]+)/);
    const overwriteFilename = overwriteMatch ? decodeURIComponent(overwriteMatch[1]) : null;

    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(async () => {
      try {
        const res = await fetch('/api/elements/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dataUrl, name: clipName, overwriteFilename })
        });
        if (!res.ok) return;
        const data = await res.json();
        if (data.success) {
          setClips(prev => prev.map(c => c.id === clipId ? {
            ...c,
            videoUrl: data.url,
            videoPath: data.path
          } : c));
        }
      } catch {
        // Keep dataUrl preview if offline
      }
    }, 250);
  };

  const shapesList = [
    { id: 'pill', label: 'Pílula / Tag', w: 800, h: 200 },
    { id: 'rounded', label: 'Ret. Arredondado', w: 600, h: 420 },
    { id: 'rect', label: 'Retângulo', w: 600, h: 420 },
    { id: 'circle', label: 'Círculo', w: 500, h: 500 },
    { id: 'star', label: 'Estrela', w: 500, h: 500 },
    { id: 'triangle', label: 'Triângulo', w: 500, h: 460 },
    { id: 'arrow', label: 'Seta', w: 600, h: 420 },
    { id: 'gradient-banner', label: 'Tarja Degradê', w: 900, h: 180 }
  ];

  const emojisList = [
    '🎓', '🎉', '⭐', '❤️', '🔥', '👏', '📸', '🎬',
    '✨', '🏆', '💡', '✅', '🎵', '📚', '🌈', '🦋',
    '🏫', '🎈', '🥳', '👍', '🎨', '🚀', '💎', '🌟'
  ];

  const wallpapersList = [
    { id: 'ocean', label: 'Oceano Azul', preview: 'from-slate-900 via-cyan-700 to-blue-900' },
    { id: 'sunset', label: 'Pôr do Sol', preview: 'from-purple-900 via-pink-600 to-amber-500' },
    { id: 'galaxy', label: 'Galáxia Roxa', preview: 'from-slate-950 via-indigo-900 to-violet-600' },
    { id: 'emerald', label: 'Verde Esmeralda', preview: 'from-emerald-950 via-emerald-600 to-slate-900' },
    { id: 'chalkboard', label: 'Lousa Escolar', preview: 'from-emerald-950 to-slate-950' },
    { id: 'dark', label: 'Estúdio Escuro', preview: 'from-slate-800 to-slate-950' }
  ];

  const saveAndInsert = async (config, name, isWallpaper = false) => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      const dataUrl = renderElementToDataUrl(config);
      const res = await fetch('/api/elements/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataUrl, name })
      });
      if (!res.ok) {
        throw new Error(`Servidor retornou HTTP ${res.status}. Reinicie o servidor local para carregar a rota /api/elements/save.`);
      }
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Falha ao salvar elemento');
      if (isWallpaper && onInsertWallpaper) {
        onInsertWallpaper({ url: data.url, path: data.path, name, type: 'image' });
      } else if (onInsertElement) {
        onInsertElement({
          url: data.url,
          path: data.path,
          name,
          scale: isWallpaper ? 100 : 35,
          shapeConfig: config.kind === 'shape' ? {
            ...config,
            solidColor,
            opacity
          } : null
        });
      }
    } catch (err) {
      showAlert('Erro ao adicionar objeto: ' + err.message);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-4 text-xs">
      <div>
        <h3 className="font-bold text-slate-200 text-sm flex items-center gap-2 mb-1">
          <Shapes className="w-4 h-4 text-cyan-400" />
          Objetos, Formas & Wallpapers
        </h3>
        <p className="text-slate-400 text-[11px]">
          Insira formas geométricas, tarjas em degradê, emojis e fundos ajustáveis direto no vídeo.
        </p>
      </div>

      {/* Style customization for Shapes */}
      <div className={`p-3 rounded-xl border space-y-2.5 transition ${
        selectedShapeClip
          ? 'bg-cyan-950/25 border-cyan-500/60'
          : 'bg-slate-900/90 border-slate-800'
      }`}>
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold text-slate-200 text-[11px] flex items-center gap-1.5">
            {selectedShapeClip ? (
              <>
                <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse" />
                Editando Objeto Selecionado
              </>
            ) : (
              'Personalizar Cores & Borda'
            )}
          </span>
          <div className="flex items-center gap-1.5">
            {selectedShapeClip && (
              <button
                type="button"
                onClick={() => setSelectedClipId(null)}
                className="px-2 py-0.5 rounded text-[10px] font-semibold border border-slate-700 bg-slate-800 text-slate-300 hover:text-white cursor-pointer transition"
                title="Ocultar seleção para ver as bordas sem marcação"
              >
                Ver limpo
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const next = !solidColor;
                setSolidColor(next);
                updateSelectedShape({ solidColor: next });
              }}
              className={`px-2 py-0.5 rounded text-[10px] font-semibold border cursor-pointer transition ${
                solidColor
                  ? 'bg-cyan-500/20 border-cyan-400 text-cyan-300'
                  : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white'
              }`}
            >
              {solidColor ? 'Cor Única' : 'Degradê (2 Cores)'}
            </button>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <label className="flex items-center justify-between bg-slate-800/80 px-2 py-1 rounded border border-slate-700 text-[10px] text-slate-300 cursor-pointer">
            <span>{solidColor ? 'Cor' : 'Cor 1'}</span>
            <input
              type="color"
              value={fillColor}
              onChange={(e) => {
                setFillColor(e.target.value);
                updateSelectedShape({ fillColor: e.target.value });
              }}
              className="w-5 h-4 bg-transparent border-0 cursor-pointer"
            />
          </label>
          {!solidColor && (
            <label className="flex items-center justify-between bg-slate-800/80 px-2 py-1 rounded border border-slate-700 text-[10px] text-slate-300 cursor-pointer">
              <span>Cor 2</span>
              <input
                type="color"
                value={fillColor2}
                onChange={(e) => {
                  setFillColor2(e.target.value);
                  updateSelectedShape({ fillColor2: e.target.value });
                }}
                className="w-5 h-4 bg-transparent border-0 cursor-pointer"
              />
            </label>
          )}
          <label className="flex items-center justify-between bg-slate-800/80 px-2 py-1 rounded border border-slate-700 text-[10px] text-slate-300 cursor-pointer">
            <span>Borda</span>
            <input
              type="color"
              value={borderColor}
              onChange={(e) => {
                setBorderColor(e.target.value);
                updateSelectedShape({ borderColor: e.target.value });
              }}
              className="w-5 h-4 bg-transparent border-0 cursor-pointer"
            />
          </label>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <div className="flex justify-between text-[10px] text-slate-400">
              <span>Espessura Borda</span>
              <span className="font-mono text-cyan-300">{borderWidth}px</span>
            </div>
            <input
              type="range"
              min="0"
              max="20"
              value={borderWidth}
              onChange={(e) => {
                const v = parseInt(e.target.value);
                setBorderWidth(v);
                updateSelectedShape({ borderWidth: v });
              }}
              className="w-full h-1.5 bg-slate-800 rounded-lg cursor-pointer"
            />
          </div>
          <div className="space-y-1">
            <div className="flex justify-between text-[10px] text-slate-400">
              <span>Opacidade</span>
              <span className="font-mono text-indigo-300">{opacity}%</span>
            </div>
            <input
              type="range"
              min="15"
              max="100"
              value={opacity}
              onChange={(e) => {
                const v = parseInt(e.target.value);
                setOpacity(v);
                updateSelectedShape({ opacity: v });
              }}
              className="w-full h-1.5 bg-slate-800 rounded-lg cursor-pointer"
            />
          </div>
        </div>
        <div className="space-y-1">
          <div className="flex justify-between text-[10px] text-slate-400">
            <span>Arredondamento dos Cantos</span>
            <span className="font-mono text-purple-300">{borderRadius}%</span>
          </div>
          <input
            type="range"
            min="0"
            max="100"
            value={borderRadius}
            onChange={(e) => {
              const v = parseInt(e.target.value);
              setBorderRadius(v);
              updateSelectedShape({ borderRadius: v });
            }}
            className="w-full h-1.5 bg-slate-800 rounded-lg cursor-pointer accent-purple-400"
          />
        </div>
      </div>

      {/* Geometric Shapes & Gradient Banners */}
      <div className="space-y-2">
        <span className="font-bold text-slate-200 flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-amber-400" />
          Figuras Geométricas & Tarjas
        </span>
        <div className="grid grid-cols-2 gap-2">
          {shapesList.map(s => (
            <button
              key={s.id}
              type="button"
              disabled={isSaving}
              onClick={() => saveAndInsert({
                kind: 'shape',
                shape: s.id,
                fillColor,
                fillColor2: solidColor ? fillColor : fillColor2,
                borderColor,
                borderWidth,
                borderRadius: s.id === 'pill' ? 100 : s.id === 'rect' ? 0 : borderRadius,
                opacity: opacity / 100,
                width: s.w,
                height: s.h
              }, `Objeto_${s.id}`)}
              className="flex items-center justify-between px-2.5 py-2 rounded-lg bg-slate-800/80 hover:bg-indigo-950/50 border border-slate-700 hover:border-indigo-500 text-slate-200 font-semibold text-[11px] cursor-pointer transition disabled:opacity-50"
            >
              <span className="truncate">{s.label}</span>
              <Plus className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            </button>
          ))}
        </div>
      </div>

      {/* Emojis & Stickers */}
      <div className="space-y-2">
        <span className="font-bold text-slate-200 flex items-center gap-1.5">
          <Smile className="w-3.5 h-3.5 text-yellow-400" />
          Emojis & Figurinhas
        </span>
        <div className="grid grid-cols-6 gap-1.5 bg-slate-900/80 p-2 rounded-xl border border-slate-800">
          {emojisList.map(em => (
            <button
              key={em}
              type="button"
              disabled={isSaving}
              onClick={() => saveAndInsert({
                kind: 'emoji',
                emoji: em,
                opacity: opacity / 100,
                width: 420,
                height: 420
              }, `Emoji_${em}`)}
              className="h-9 rounded-lg bg-slate-800/70 hover:bg-slate-700 border border-slate-700/60 hover:border-cyan-400 flex items-center justify-center text-lg cursor-pointer transition disabled:opacity-50"
              title={`Inserir ${em}`}
            >
              {em}
            </button>
          ))}
        </div>
      </div>

      {/* Wallpapers */}
      <div className="space-y-2">
        <span className="font-bold text-slate-200 flex items-center gap-1.5">
          <ImageIcon className="w-3.5 h-3.5 text-emerald-400" />
          Fundos & Wallpapers
        </span>
        <div className="grid grid-cols-2 gap-2">
          {wallpapersList.map(wp => (
            <button
              key={wp.id}
              type="button"
              disabled={isSaving}
              onClick={() => saveAndInsert({
                kind: 'wallpaper',
                wallpaperId: wp.id,
                opacity: 1,
                width: 1920,
                height: 1080
              }, `Wallpaper_${wp.id}`, true)}
              className="group relative h-12 rounded-lg overflow-hidden border border-slate-700 hover:border-emerald-400 cursor-pointer transition disabled:opacity-50"
            >
              <div className={`absolute inset-0 bg-gradient-to-br ${wp.preview}`} />
              <div className="relative z-10 h-full w-full flex items-center justify-center bg-black/25 group-hover:bg-black/10 text-white font-bold text-[11px] drop-shadow">
                {wp.label}
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
