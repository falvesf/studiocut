import React from 'react';
import { Diamond, Plus, Minus } from 'lucide-react';

export default function KeyframeControl({
  keyframes = [],
  localTime = 0,
  currentValue,
  unit = '',
  formatValue = (v) => String(Math.round(v)),
  onAddKeyframe,
  onRemoveKeyframe,
  onJumpToTime
}) {
  const sorted = Array.isArray(keyframes) ? [...keyframes].sort((a, b) => a.t - b.t) : [];
  const hasKeyframeHere = sorted.some(k => Math.abs(k.t - localTime) <= 0.2);

  return (
    <div className="flex flex-col gap-1 mt-1">
      <div className="flex items-center justify-between gap-1.5">
        <span className="text-[10px] text-slate-500 flex items-center gap-1">
          <Diamond className={`w-2.5 h-2.5 ${hasKeyframeHere ? 'text-amber-400 fill-amber-400' : sorted.length > 0 ? 'text-indigo-400' : 'text-slate-600'}`} />
          <span>
            {sorted.length > 0
              ? `${sorted.length} ponto(s) em ${localTime.toFixed(1)}s`
              : `Sem animação (${localTime.toFixed(1)}s)`}
          </span>
        </span>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onRemoveKeyframe()}
            disabled={sorted.length === 0}
            className={`p-1 rounded border text-[10px] transition ${
              sorted.length > 0
                ? 'bg-slate-800 hover:bg-rose-950/60 border-slate-700 hover:border-rose-500/50 text-slate-300 hover:text-rose-300 cursor-pointer'
                : 'bg-slate-900 border-slate-800 text-slate-600 opacity-40 cursor-not-allowed'
            }`}
            title="Remover ponto de animação (Keyframe) na agulha"
          >
            <Minus className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => onAddKeyframe(currentValue)}
            className={`p-1 rounded border text-[10px] transition cursor-pointer ${
              hasKeyframeHere
                ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                : 'bg-slate-800 hover:bg-indigo-950/60 border-slate-700 hover:border-indigo-400 text-slate-200 hover:text-indigo-300'
            }`}
            title="Adicionar ponto de animação (Keyframe) na posição atual da agulha"
          >
            <Plus className="w-3 h-3" />
          </button>
        </div>
      </div>

      {sorted.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {sorted.map((kf, idx) => (
            <button
              key={`${kf.t}_${idx}`}
              type="button"
              onClick={() => onJumpToTime?.(kf.t)}
              className={`px-1.5 py-0.5 rounded text-[9px] font-mono border cursor-pointer transition ${
                Math.abs(kf.t - localTime) <= 0.2
                  ? 'bg-amber-500/20 border-amber-400 text-amber-200 font-bold'
                  : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
              }`}
              title="Clique para ir até este ponto"
            >
              {kf.t.toFixed(1)}s: {formatValue(kf.v)}{unit}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
