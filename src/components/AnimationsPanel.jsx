import React, { useState } from 'react';
import { Sparkles, Check, Clock, ArrowRightToLine, ArrowLeftFromLine } from 'lucide-react';
import { useDialog } from './DialogProvider.jsx';
import {
  ANIMATIONS_IN,
  ANIMATIONS_OUT,
  ANIMATION_CATEGORIES
} from '../utils/animationsCatalog.js';

export default function AnimationsPanel({
  clips = [],
  setClips = () => {},
  selectedClipId = null,
  selectedClipIds = [],
  duration = 0
}) {
  const { showAlert } = useDialog();
  const [direction, setDirection] = useState('in'); // 'in' | 'out'
  const [category, setCategory] = useState('all');

  const activeIds =
    selectedClipIds && selectedClipIds.length > 0
      ? selectedClipIds
      : selectedClipId
      ? [selectedClipId]
      : [];

  const primaryId = activeIds[0] || null;
  const selectedClip = clips.find((c) => c.id === primaryId) || clips[0] || null;
  const targetClipIds =
    activeIds.length > 0 ? activeIds : selectedClip ? [selectedClip.id] : [];

  const clipDur = selectedClip
    ? Math.max(0.2, (selectedClip.end - selectedClip.start) / (selectedClip.speed || 1.0))
    : 5.0;
  const maxAnimDur = Math.max(0.2, Number((clipDur * 0.8).toFixed(1)));

  const activeList = direction === 'in' ? ANIMATIONS_IN : ANIMATIONS_OUT;
  const filteredList =
    category === 'all'
      ? activeList
      : activeList.filter((a) => a.id === 'none' || a.category === category);

  const currentAnimId =
    direction === 'in'
      ? selectedClip?.animIn || 'none'
      : selectedClip?.animOut || 'none';

  const currentAnimDur = Math.min(
    maxAnimDur,
    direction === 'in'
      ? Number(selectedClip?.animInDur ?? 0.6)
      : Number(selectedClip?.animOutDur ?? 0.6)
  );

  const triggerAnimPreview = (dir, dur) => {
    if (!selectedClip) return;
    const clipStart =
      selectedClip.timelineStart !== undefined
        ? selectedClip.timelineStart
        : selectedClip.start;
    const clipEnd = clipStart + clipDur;

    if (dir === 'in') {
      const startSec = Math.max(0, clipStart);
      const endSec = Math.min(
        duration > 0 ? duration : clipEnd,
        clipStart + Math.min(clipDur, dur + 0.5)
      );
      window.dispatchEvent(
        new CustomEvent('studiocut-preview-transition', {
          detail: { startSec, endSec, returnTimeSec: clipStart }
        })
      );
    } else {
      const startSec = Math.max(clipStart, clipEnd - Math.min(clipDur, dur + 0.5));
      const endSec = duration > 0 ? Math.min(duration, clipEnd) : clipEnd;
      window.dispatchEvent(
        new CustomEvent('studiocut-preview-transition', {
          detail: {
            startSec,
            endSec,
            returnTimeSec: Math.max(clipStart, clipEnd - dur)
          }
        })
      );
    }
  };

  const applyAnimation = (animId) => {
    if (targetClipIds.length === 0) return;
    const idSet = new Set(targetClipIds);
    const nextDur = Math.min(maxAnimDur, currentAnimDur || 0.6);

    setClips((prev) =>
      prev.map((c) => {
        if (!idSet.has(c.id)) return c;
        return direction === 'in'
          ? { ...c, animIn: animId, animInDur: nextDur }
          : { ...c, animOut: animId, animOutDur: nextDur };
      })
    );

    if (animId !== 'none') {
      triggerAnimPreview(direction, nextDur);
    }
  };

  const handleDurationChange = (val) => {
    if (targetClipIds.length === 0) return;
    const clamped = Math.max(0.2, Math.min(maxAnimDur, Number(val) || 0.6));
    const idSet = new Set(targetClipIds);

    setClips((prev) =>
      prev.map((c) => {
        if (!idSet.has(c.id)) return c;
        return direction === 'in'
          ? { ...c, animInDur: clamped }
          : { ...c, animOutDur: clamped };
      })
    );
  };

  const handleApplyAll = async () => {
    if (clips.length === 0) return;
    setClips((prev) =>
      prev.map((c) =>
        direction === 'in'
          ? { ...c, animIn: currentAnimId, animInDur: currentAnimDur }
          : { ...c, animOut: currentAnimId, animOutDur: currentAnimDur }
      )
    );
    await showAlert(
      `Animação de ${direction === 'in' ? 'Entrada' : 'Saída'} aplicada a todos os ${clips.length} trechos do vídeo!`,
      'Animações Aplicadas'
    );
  };

  if (!selectedClip) {
    return (
      <div className="p-4 text-center text-xs text-slate-400">
        Selecione um trecho de vídeo ou foto na linha do tempo para aplicar animações de entrada e saída.
      </div>
    );
  }

  return (
    <div className="p-4 space-y-4 text-xs select-none">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-indigo-400" />
            Animações da Mídia
          </h3>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Movimentos no início e fim do trecho selecionado
          </p>
        </div>
        {targetClipIds.length > 1 && (
          <span className="px-2 py-0.5 rounded-full bg-indigo-500/20 border border-indigo-500/40 text-indigo-300 text-[10px] font-bold">
            {targetClipIds.length} trechos
          </span>
        )}
      </div>

      {/* Direction Sub-Tabs: Entrada vs Saída */}
      <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-900/90 border border-slate-800">
        <button
          type="button"
          onClick={() => setDirection('in')}
          className={`py-2 px-2 rounded-lg font-bold text-[11px] flex items-center justify-center gap-1.5 transition cursor-pointer ${
            direction === 'in'
              ? 'bg-indigo-600 text-white shadow'
              : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
          }`}
        >
          <ArrowRightToLine className="w-3.5 h-3.5" />
          Entrada ({ANIMATIONS_IN.length - 1})
        </button>
        <button
          type="button"
          onClick={() => setDirection('out')}
          className={`py-2 px-2 rounded-lg font-bold text-[11px] flex items-center justify-center gap-1.5 transition cursor-pointer ${
            direction === 'out'
              ? 'bg-indigo-600 text-white shadow'
              : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
          }`}
        >
          <ArrowLeftFromLine className="w-3.5 h-3.5" />
          Saída ({ANIMATIONS_OUT.length - 1})
        </button>
      </div>

      {/* Active In/Out Summary Pills */}
      <div className="flex items-center gap-2 text-[10px]">
        <span className="px-2 py-1 rounded bg-slate-900 border border-slate-800 text-slate-300 flex-1 truncate">
          Entrada:{' '}
          <strong className="text-indigo-300">
            {ANIMATIONS_IN.find((a) => a.id === (selectedClip.animIn || 'none'))?.name || 'Nenhuma'}
          </strong>
          {(selectedClip.animIn && selectedClip.animIn !== 'none') && (
            <span className="text-slate-400 ml-1">({Number(selectedClip.animInDur ?? 0.6).toFixed(1)}s)</span>
          )}
        </span>
        <span className="px-2 py-1 rounded bg-slate-900 border border-slate-800 text-slate-300 flex-1 truncate">
          Saída:{' '}
          <strong className="text-amber-300">
            {ANIMATIONS_OUT.find((a) => a.id === (selectedClip.animOut || 'none'))?.name || 'Nenhuma'}
          </strong>
          {(selectedClip.animOut && selectedClip.animOut !== 'none') && (
            <span className="text-slate-400 ml-1">({Number(selectedClip.animOutDur ?? 0.6).toFixed(1)}s)</span>
          )}
        </span>
      </div>

      {/* Category Pills */}
      <div className="flex flex-wrap gap-1">
        {ANIMATION_CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setCategory(cat.id)}
            className={`px-2 py-1 rounded-md text-[10px] font-semibold transition cursor-pointer border ${
              category === cat.id
                ? 'bg-indigo-500/25 border-indigo-400 text-indigo-200'
                : 'bg-slate-900/70 border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {/* Duration Control */}
      <div className="p-2.5 rounded-xl bg-slate-900/70 border border-slate-800 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-slate-300 flex items-center gap-1">
            <Clock className="w-3.5 h-3.5 text-indigo-400" />
            Duração da {direction === 'in' ? 'Entrada' : 'Saída'}
          </span>
          <div className="flex items-center gap-1">
            <input
              type="number"
              min="0.2"
              max={maxAnimDur}
              step="0.1"
              value={Number(currentAnimDur.toFixed(1))}
              onChange={(e) => handleDurationChange(e.target.value)}
              className="w-14 bg-slate-800 border border-slate-700 rounded px-1.5 py-0.5 text-[11px] font-mono font-bold text-indigo-300 text-right focus:outline-none focus:border-indigo-400"
            />
            <span className="text-[10px] text-slate-400 font-mono">s / {maxAnimDur.toFixed(1)}s (80%)</span>
          </div>
        </div>
        <input
          type="range"
          min="0.2"
          max={maxAnimDur}
          step="0.1"
          value={currentAnimDur}
          onChange={(e) => handleDurationChange(e.target.value)}
          className="w-full accent-indigo-500 cursor-pointer"
        />
        <div className="grid grid-cols-5 gap-1">
          {[0.3, 0.6, 1.0, 2.0, 5.0]
            .filter((v) => v <= maxAnimDur + 0.05)
            .map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => handleDurationChange(v)}
                className={`py-1 rounded text-[10px] font-semibold border cursor-pointer ${
                  Math.abs(currentAnimDur - v) < 0.05
                    ? 'bg-indigo-600 border-indigo-400 text-white'
                    : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {v.toFixed(1)}s
              </button>
            ))}
        </div>
      </div>

      {/* Animations Grid */}
      <div className="grid grid-cols-2 gap-1.5 max-h-64 overflow-y-auto pr-1">
        {filteredList.map((anim) => {
          const isSelected = currentAnimId === anim.id;
          return (
            <button
              key={anim.id}
              type="button"
              onClick={() => applyAnimation(anim.id)}
              className={`p-2 rounded-lg border text-left transition cursor-pointer flex flex-col justify-between gap-0.5 ${
                isSelected
                  ? 'bg-indigo-600/25 border-indigo-400 text-white shadow-sm'
                  : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:bg-slate-800/80 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="font-bold text-[11px] truncate">{anim.name}</span>
                {isSelected && <Check className="w-3 h-3 text-indigo-300 shrink-0" />}
              </div>
              <span className="text-[9px] text-slate-400 line-clamp-1">{anim.desc}</span>
            </button>
          );
        })}
      </div>

      {/* Apply to All */}
      {clips.length > 1 && (
        <button
          type="button"
          onClick={handleApplyAll}
          className="w-full py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-[11px] transition cursor-pointer"
        >
          Aplicar esta {direction === 'in' ? 'Entrada' : 'Saída'} em Todos os Trechos
        </button>
      )}
    </div>
  );
}
