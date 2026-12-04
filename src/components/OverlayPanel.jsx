import React, { useRef } from 'react';
import { Image as ImageIcon, Upload, Trash2, Eye, LayoutGrid } from 'lucide-react';
import { useDialog } from './DialogProvider.jsx';

export default function OverlayPanel({
  logoOverlay,
  setLogoOverlay,
  clips = [],
  setClips = () => {},
  selectedClipId = null,
  onAddLogoMedia = null
}) {
  const fileInputRef = useRef(null);
  const { showAlert } = useDialog();

  const selectedLogoClip =
    clips.find(c => c.id === selectedClipId && c.layerRole === 'logo') ||
    clips.find(c => c.layerRole === 'logo') ||
    null;

  const POSITION_COORDS = {
    'top-left': { posX: 12, posY: 8 },
    'top-right': { posX: 88, posY: 8 },
    'center': { posX: 50, posY: 50 },
    'bottom-left': { posX: 12, posY: 90 },
    'bottom-right': { posX: 88, posY: 90 }
  };

  const activeLogo = selectedLogoClip
    ? {
        enabled: true,
        url: selectedLogoClip.videoUrl,
        path: selectedLogoClip.videoPath,
        name: selectedLogoClip.videoName,
        position: selectedLogoClip.position || 'top-right',
        posX: selectedLogoClip.posX ?? (POSITION_COORDS[selectedLogoClip.position || 'top-right']?.posX ?? 88),
        posY: selectedLogoClip.posY ?? (POSITION_COORDS[selectedLogoClip.position || 'top-right']?.posY ?? 8),
        scale: selectedLogoClip.scale || 15,
        opacity: selectedLogoClip.opacity ?? 100
      }
    : {
        ...logoOverlay,
        posX: logoOverlay.posX ?? (POSITION_COORDS[logoOverlay.position || 'top-right']?.posX ?? 88),
        posY: logoOverlay.posY ?? (POSITION_COORDS[logoOverlay.position || 'top-right']?.posY ?? 8)
      };

  const updateActiveLogo = (fields) => {
    if (selectedLogoClip) {
      setClips(prev => prev.map(c => c.id === selectedLogoClip.id ? { ...c, ...fields } : c));
    } else {
      setLogoOverlay(prev => ({ ...prev, ...fields }));
    }
  };

  const handleImageUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const formData = new FormData();
    formData.append('file', file);

    try {
      const res = await fetch('/api/upload', {
        method: 'POST',
        body: formData
      });
      const data = await res.json();
      if (data.success) {
        if (onAddLogoMedia) {
          onAddLogoMedia({
            name: data.originalName,
            path: data.path,
            url: data.url,
            type: 'image'
          });
        } else {
          setLogoOverlay(prev => ({
            ...prev,
            enabled: true,
            name: data.originalName,
            path: data.path,
            url: data.url
          }));
        }
      }
    } catch (err) {
      showAlert('Erro ao enviar imagem: ' + err.message);
    }
  };

  const positions = [
    { id: 'top-left', label: 'Sup. Esquerdo' },
    { id: 'top-right', label: 'Sup. Direito' },
    { id: 'center', label: 'Centro' },
    { id: 'bottom-left', label: 'Inf. Esquerdo' },
    { id: 'bottom-right', label: 'Inf. Direito' }
  ];

  return (
    <div className="space-y-4 text-xs">
      <div>
        <h3 className="font-bold text-slate-200 text-sm flex items-center gap-2 mb-1">
          <ImageIcon className="w-4 h-4 text-indigo-400" />
          Logo & Imagens de Apoio (Marca d'água)
        </h3>
        <p className="text-slate-400 text-[11px]">
          Insira seu logotipo, selo ou imagem sobre o vídeo com transparência e posição personalizada.
        </p>
      </div>

      {/* Enable toggle */}
      <div className="bg-slate-900/90 p-3.5 rounded-xl border border-slate-800 space-y-3">
        <div className="flex items-center justify-between">
          <span className="font-bold text-slate-200">
            Exibir Imagem no Vídeo
          </span>
          <button
            onClick={() => setLogoOverlay(prev => ({ ...prev, enabled: !prev.enabled }))}
            className={`px-3 py-1 rounded-lg font-bold text-xs transition border cursor-pointer ${
              logoOverlay.enabled
                ? 'bg-indigo-600 text-white border-indigo-500'
                : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-white'
            }`}
          >
            {logoOverlay.enabled ? 'Ativado' : 'Desativado'}
          </button>
        </div>

        {/* Upload or change Image */}
        {activeLogo?.url ? (
          <div className="p-3 bg-slate-800/80 rounded-lg border border-slate-700 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 bg-black/50 rounded-lg border border-slate-600 flex items-center justify-center overflow-hidden p-1">
                <img
                  src={activeLogo.url}
                  alt="Logo"
                  className="max-w-full max-h-full object-contain"
                />
              </div>
              <div className="truncate max-w-[170px]">
                <p className="font-semibold text-slate-200 truncate">{activeLogo.name || 'Imagem Carregada'}</p>
                <p className="text-[10px] text-slate-400">{selectedLogoClip ? 'Na timeline (ajustável)' : 'Ativa no projeto'}</p>
              </div>
            </div>

            <button
              onClick={() => {
                if (selectedLogoClip) {
                  setClips(prev => prev.filter(c => c.id !== selectedLogoClip.id));
                } else {
                  setLogoOverlay(prev => ({ ...prev, url: '', path: '', enabled: false }));
                }
              }}
              className="p-1.5 text-slate-400 hover:text-rose-400 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div>
            <input
              type="file"
              ref={fileInputRef}
              accept="image/*"
              className="hidden"
              onChange={handleImageUpload}
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              className="w-full py-2.5 px-3 rounded-lg border-2 border-dashed border-slate-700 hover:border-indigo-400 bg-slate-800/40 text-slate-300 font-semibold transition flex items-center justify-center gap-2 cursor-pointer"
            >
              <Upload className="w-4 h-4 text-indigo-400" />
              <span>Carregar Imagem / Logotipo (PNG ou JPG)</span>
            </button>
          </div>
        )}

        {activeLogo?.enabled && activeLogo?.url && (
          <div className="space-y-3 pt-2 border-t border-slate-800">
            {/* Position Picker */}
            <div>
              <label className="block text-slate-300 font-semibold mb-1.5 flex items-center gap-1.5">
                <LayoutGrid className="w-3.5 h-3.5 text-cyan-400" />
                <span>Posição na Tela</span>
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {positions.map(p => (
                  <button
                    key={p.id}
                    onClick={() => updateActiveLogo({ position: p.id, ...POSITION_COORDS[p.id] })}
                    className={`py-1 px-2 rounded text-[10px] font-semibold border transition cursor-pointer ${
                      activeLogo.position === p.id
                        ? 'bg-indigo-600 text-white border-indigo-500 font-bold'
                        : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-white'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Fine Position X / Y Sliders */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <div className="space-y-1">
                <div className="flex justify-between items-center text-slate-400 text-[10px]">
                  <span>Posição X</span>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    value={activeLogo.posX}
                    onChange={(e) => updateActiveLogo({ posX: Math.max(0, Math.min(100, parseFloat(e.target.value) || 0)), position: 'custom' })}
                    className="w-12 bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-right font-mono text-cyan-300 text-[10px]"
                  />
                </div>
                <input
                  type="range"
                  min="0"
                  max="100"
                  step="0.5"
                  value={activeLogo.posX}
                  onChange={(e) => updateActiveLogo({ posX: parseFloat(e.target.value), position: 'custom' })}
                  className="w-full cursor-pointer h-1.5 bg-slate-800 rounded-lg accent-cyan-400"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between items-center text-slate-400 text-[10px]">
                  <span>Posição Y</span>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    value={activeLogo.posY}
                    onChange={(e) => updateActiveLogo({ posY: Math.max(0, Math.min(100, parseFloat(e.target.value) || 0)), position: 'custom' })}
                    className="w-12 bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-right font-mono text-cyan-300 text-[10px]"
                  />
                </div>
                <input
                  type="range"
                  min="0"
                  max="100"
                  step="0.5"
                  value={activeLogo.posY}
                  onChange={(e) => updateActiveLogo({ posY: parseFloat(e.target.value), position: 'custom' })}
                  className="w-full cursor-pointer h-1.5 bg-slate-800 rounded-lg accent-cyan-400"
                />
              </div>
            </div>

            {/* Scale Slider (Fine 0.5% precision + numeric input) */}
            <div className="space-y-1">
              <div className="flex justify-between items-center text-slate-400 text-[11px]">
                <span>Tamanho / Escala da Logo (%)</span>
                <input
                  type="number"
                  min="2"
                  max="80"
                  step="0.5"
                  value={activeLogo.scale || 15}
                  onChange={(e) => updateActiveLogo({ scale: Math.max(2, Math.min(80, parseFloat(e.target.value) || 15)) })}
                  className="w-14 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-right font-mono text-indigo-300 font-bold text-[11px]"
                />
              </div>
              <input
                type="range"
                min="2"
                max="80"
                step="0.5"
                value={activeLogo.scale || 15}
                onChange={(e) => updateActiveLogo({ scale: parseFloat(e.target.value) })}
                className="w-full cursor-pointer h-1.5 bg-slate-800 rounded-lg"
              />
            </div>

            {/* Opacity Slider */}
            <div className="space-y-1">
              <div className="flex justify-between text-slate-400 text-[11px]">
                <span>Opacidade (Transparência)</span>
                <span className="font-mono text-indigo-300 font-bold">{activeLogo.opacity ?? 100}%</span>
              </div>
              <input
                type="range"
                min="10"
                max="100"
                step="5"
                value={activeLogo.opacity ?? 100}
                onChange={(e) => updateActiveLogo({ opacity: parseInt(e.target.value) })}
                className="w-full cursor-pointer h-1.5 bg-slate-800 rounded-lg"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

