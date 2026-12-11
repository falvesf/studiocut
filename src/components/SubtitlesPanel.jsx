import React, { useState, useEffect, useRef } from 'react';
import {
  Subtitles,
  Sparkles,
  Plus,
  Trash2,
  Download,
  Palette,
  RefreshCw,
  Clock,
  Type,
  Move,
  Wand2,
  Check,
  ArrowRightToLine,
  ArrowLeftFromLine
} from 'lucide-react';
import { ANIMATIONS_IN, ANIMATIONS_OUT, ANIMATION_CATEGORIES } from '../utils/animationsCatalog.js';
import { useDialog } from './DialogProvider.jsx';
import KeyframeControl from './KeyframeControl.jsx';
import { evaluateKeyframes, upsertKeyframe, removeKeyframeNear } from '../utils/keyframeHelper.js';

export default function SubtitlesPanel({
  subtitles,
  setSubtitles,
  selectedSubtitleId = null,
  setSelectedSubtitleId = () => {},
  subtitleStyle,
  setSubtitleStyle,
  videoPath,
  clips = [],
  selectedClipId = null,
  audioClips = [],
  selectedAudioClipId = null,
  currentTime,
  setCurrentTime,
  videoRef
}) {
  const { showAlert } = useDialog();
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [transcribeLang, setTranscribeLang] = useState('auto');
  const [transcribeSource, setTranscribeSource] = useState('auto'); // 'auto' | 'audio' | 'clip' | 'video'
  const [transcribeRhythm, setTranscribeRhythm] = useState('music'); // 'phrase' | 'music' | 'karaoke'
  const [fontDropdownOpen, setFontDropdownOpen] = useState(false);
  const [fontSearch, setFontSearch] = useState('');
  const [savedFontBeforeHover, setSavedFontBeforeHover] = useState(null);
  const textareaRefs = useRef({});

  const applyInlineFormat = (sub, mode) => {
    const el = textareaRefs.current[sub.id];
    const text = sub.text || '';
    const hasSel = el && typeof el.selectionStart === 'number' && el.selectionStart !== el.selectionEnd;
    const selStart = hasSel ? el.selectionStart : 0;
    const selEnd = hasSel ? el.selectionEnd : text.length;
    const before = text.slice(0, selStart);
    const target = text.slice(selStart, selEnd);
    const after = text.slice(selEnd);

    let formatted = target;
    if (mode === 'normal') {
      formatted = target.replace(/<\/?[biu]>/gi, '');
      if (!hasSel) {
        updateSubText(sub.id, formatted);
        updateActiveStyle(prev => ({ ...prev, bold: false, italic: false, underline: false }));
        return;
      }
    } else {
      const openTag = `<${mode}>`;
      const closeTag = `</${mode}>`;
      const tagRegex = new RegExp(`^<${mode}>([\\s\\S]*)</${mode}>$`, 'i');
      if (tagRegex.test(target)) {
        formatted = target.replace(tagRegex, '$1');
      } else {
        formatted = `${openTag}${target}${closeTag}`;
      }
    }

    const nextText = `${before}${formatted}${after}`;
    updateSubText(sub.id, nextText);
    if (el) {
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(before.length, before.length + formatted.length);
      });
    }
  };

  const selectedSub = subtitles.find(s => s.id === selectedSubtitleId) || null;
  const activeStyle = selectedSub ? { ...subtitleStyle, ...(selectedSub.style || {}) } : subtitleStyle;
  const updateActiveStyle = (updater) => {
    if (selectedSub) {
      setSubtitles(prev => prev.map(s => {
        if (s.id !== selectedSub.id) return s;
        const cur = { ...subtitleStyle, ...(s.style || {}) };
        const next = typeof updater === 'function' ? updater(cur) : { ...cur, ...updater };
        return { ...s, style: next };
      }));
    } else {
      setSubtitleStyle(updater);
    }
  };

  const stylePresets = [
    { name: 'CapCut Amarelo', color: '#FACC15', assColor: '&H0015CCFA', bgColor: 'none', outline: '#000000' },
    { name: 'Branco Clássico', color: '#FFFFFF', assColor: '&H00FFFFFF', bgColor: 'none', outline: '#000000' },
    { name: 'Tarja Preta', color: '#FFFFFF', assColor: '&H00FFFFFF', bgColor: '#000000', outline: '#000000' },
    { name: 'Destaque Amarelo', color: '#000000', assColor: '&H00000000', bgColor: '#FACC15', outline: '#FACC15' },
    { name: 'Verde Neon', color: '#4ADE80', assColor: '&H0080DE4A', bgColor: 'none', outline: '#000000' },
    { name: 'Ciano Vibrante', color: '#38BDF8', assColor: '&H00F8BD38', bgColor: 'none', outline: '#000000' }
  ];

  const [fontFamilies, setFontFamilies] = useState([
    'Montserrat',
    'Arial',
    'Impact',
    'Georgia',
    'Courier New'
  ]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/fonts')
      .then(res => res.json())
      .then(data => {
        if (!cancelled && data.success && Array.isArray(data.fonts) && data.fonts.length > 0) {
          setFontFamilies(data.fonts);
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const [animDirTab, setAnimDirTab] = useState('in');
  const [animCatFilter, setAnimCatFilter] = useState('all');

  const LEGACY_IN_MAP = {
    fade: 'fade_in',
    pop: 'pop_in',
    'slide-up': 'slide_up_in',
    'slide-down': 'slide_down_in',
    'slide-left': 'slide_left_in',
    'slide-right': 'slide_right_in'
  };
  const LEGACY_OUT_MAP = {
    fade: 'fade_out',
    pop: 'pop_out',
    'slide-up': 'slide_up_out',
    'slide-down': 'slide_down_out'
  };

  const subAnimInOptions = [
    ANIMATIONS_IN[0],
    { id: 'typewriter', name: 'Máquina de Escrever', category: 'basic', desc: 'Revela letra por letra' },
    ...ANIMATIONS_IN.slice(1)
  ];
  const subAnimOutOptions = ANIMATIONS_OUT;

  const triggerSubAnimPreview = (dir, dur) => {
    const targetSub = subtitles.find(s => s.id === selectedSubtitleId) || subtitles[0] || null;
    if (!targetSub) return;
    const sStart = Number(targetSub.start) || 0;
    const sEnd = Number(targetSub.end) || sStart + 2;
    const sDur = Math.max(0.2, sEnd - sStart);
    const clampedDur = Math.min(sDur, Number(dur) || 0.25);

    if (dir === 'in') {
      window.dispatchEvent(new CustomEvent('studiocut-preview-transition', {
        detail: {
          startSec: Math.max(0, sStart),
          endSec: Math.min(sEnd, sStart + clampedDur + 0.5),
          returnTimeSec: sStart
        }
      }));
    } else {
      window.dispatchEvent(new CustomEvent('studiocut-preview-transition', {
        detail: {
          startSec: Math.max(sStart, sEnd - clampedDur - 0.35),
          endSec: sEnd + 0.15,
          returnTimeSec: Math.max(sStart, sEnd - clampedDur)
        }
      }));
    }
  };

  const handleTranscribe = async () => {
    const selAudio = audioClips.find(a => a.id === selectedAudioClipId) || audioClips[0] || null;
    const selClip = clips.find(c => c.id === selectedClipId) || clips[0] || null;

    let targetPath = videoPath;
    let start = null;
    let end = null;
    let timelineOffset = 0;

    if (transcribeSource === 'audio' || (transcribeSource === 'auto' && selAudio && !selClip)) {
      if (selAudio) {
        targetPath = selAudio.path || selAudio.url;
        start = selAudio.start ?? 0;
        end = selAudio.end ?? null;
        timelineOffset = selAudio.timelineStart ?? 0;
      }
    } else if (transcribeSource === 'clip' || (transcribeSource === 'auto' && selClip)) {
      if (selClip) {
        targetPath = selClip.videoPath || videoPath;
        start = selClip.start ?? 0;
        end = selClip.end ?? null;
        timelineOffset = selClip.timelineStart ?? 0;
      }
    }

    if (!targetPath) {
      showAlert('Nenhum vídeo ou áudio disponível na linha do tempo para transcrever.');
      return;
    }

    setIsTranscribing(true);
    try {
      const maxLen = transcribeRhythm === 'phrase' ? 0 : (transcribeRhythm === 'karaoke' ? 24 : 30);
      const res = await fetch('/api/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filePath: targetPath,
          language: transcribeLang,
          start,
          end,
          timelineOffset,
          maxLen
        })
      });
      const data = await res.json();
      if (data.success && data.subtitles && data.subtitles.length > 0) {
        let generated = data.subtitles;
        if (transcribeRhythm === 'music') {
          generated = generated.map(s => ({
            ...s,
            style: {
              ...(s.style || {}),
              animIn: 'pop_in',
              animOut: 'fade_out',
              animGranularity: 'word',
              animInDuration: 0.35,
              animOutDuration: 0.25
            }
          }));
        } else if (transcribeRhythm === 'karaoke') {
          generated = generated.map(s => ({
            ...s,
            style: {
              ...(s.style || {}),
              animIn: 'typewriter',
              animOut: 'fade_out',
              animGranularity: 'char',
              animInDuration: Math.max(0.4, (s.end - s.start) * 0.7),
              animOutDuration: 0.2
            }
          }));
        }
        setSubtitles(generated);
        setSelectedSubtitleId(generated[0]?.id || null);
      } else {
        showAlert(data.error || 'Nenhuma fala ou canto detectado neste trecho de áudio.');
      }
    } catch (err) {
      showAlert('Erro na transcrição Whisper: ' + err.message);
    } finally {
      setIsTranscribing(false);
    }
  };

  const addManualSubtitle = () => {
    const start = Math.max(0, Number(currentTime) || 0);
    const newSub = {
      id: Date.now(),
      start,
      end: start + 4.0,
      text: 'Novo Texto'
    };
    setSubtitles(prev => [...prev, newSub].sort((a, b) => a.start - b.start));
    setSelectedSubtitleId(newSub.id);
  };

  const updateSubText = (id, newText) => {
    setSubtitles(prev => prev.map(s => s.id === id ? { ...s, text: newText } : s));
  };

  const updateSubTiming = (id, field, val) => {
    const num = Math.max(0, parseFloat(val) || 0);
    setSubtitles(prev => prev.map(s => s.id === id ? { ...s, [field]: num } : s));
  };

  const deleteSub = (id) => {
    setSubtitles(prev => prev.filter(s => s.id !== id));
  };

  const jumpTo = (time) => {
    setCurrentTime(time);
    if (videoRef.current) {
      videoRef.current.currentTime = time;
    }
  };

  const downloadSrt = async () => {
    if (subtitles.length === 0) return;
    try {
      const res = await fetch('/api/export-srt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subtitles, filename: 'legendas_StudioCut.srt' })
      });
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'legendas_StudioCut.srt';
      a.click();
    } catch (err) {
      showAlert('Erro ao exportar SRT: ' + err.message);
    }
  };

  return (
    <div className="space-y-4 text-xs">
      <div>
        <h3 className="font-bold text-slate-200 text-sm flex items-center gap-2 mb-1">
          <Subtitles className="w-4 h-4 text-indigo-400" />
          Legendas Inteligentes (Whisper AI)
        </h3>
        <p className="text-slate-400 text-[11px]">
          Gere legendas automáticas em português com IA ou crie e personalize manualmente.
        </p>
      </div>

      {/* AI Whisper Transcription Button */}
      <div className="bg-gradient-to-r from-indigo-950/40 via-purple-950/30 to-indigo-950/40 border border-indigo-500/40 p-3.5 rounded-xl space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 font-bold text-indigo-300">
            <Sparkles className="w-4 h-4 text-cyan-400 animate-pulse" />
            <span>Auto-Legendas (Whisper IA)</span>
          </div>
          <span className="text-[10px] bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 px-1.5 py-0.5 rounded font-bold uppercase">
            Offline / GPU
          </span>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <div>
            <label className="text-[10px] text-slate-400 block mb-0.5">Idioma</label>
            <select
              value={transcribeLang}
              onChange={(e) => setTranscribeLang(e.target.value)}
              className="w-full bg-slate-900 text-slate-200 px-2 py-1 rounded-lg border border-slate-700 text-[10px]"
            >
              <option value="auto">Auto-detectar</option>
              <option value="pt">Português</option>
              <option value="en">Inglês</option>
              <option value="es">Espanhol</option>
              <option value="fr">Francês</option>
              <option value="it">Italiano</option>
            </select>
          </div>
          <div>
            <label className="text-[10px] text-slate-400 block mb-0.5">Fonte do Áudio</label>
            <select
              value={transcribeSource}
              onChange={(e) => setTranscribeSource(e.target.value)}
              className="w-full bg-slate-900 text-slate-200 px-2 py-1 rounded-lg border border-slate-700 text-[10px]"
            >
              <option value="auto">Automático (Selecionado)</option>
              <option value="audio">Faixa de Áudio</option>
              <option value="clip">Trecho de Vídeo</option>
              <option value="video">Vídeo Principal</option>
            </select>
          </div>
        </div>

        <div>
          <label className="text-[10px] text-slate-400 block mb-0.5">Ritmo & Animação Automática</label>
          <select
            value={transcribeRhythm}
            onChange={(e) => setTranscribeRhythm(e.target.value)}
            className="w-full bg-slate-900 text-slate-200 px-2 py-1 rounded-lg border border-slate-700 text-[10px]"
          >
            <option value="music">Ritmo Dinâmico / Música (Palavra + Pop)</option>
            <option value="karaoke">Karaokê (Letra por Letra)</option>
            <option value="phrase">Frases Completas (Padrão)</option>
          </select>
        </div>

        <button
          onClick={handleTranscribe}
          disabled={isTranscribing || (!videoPath && audioClips.length === 0 && clips.length === 0)}
          className="w-full py-2.5 px-3 rounded-lg bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white font-bold transition flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/20 cursor-pointer disabled:opacity-50"
        >
          {isTranscribing ? (
            <>
              <RefreshCw className="w-4 h-4 animate-spin text-white" />
              <span>Transcrevendo com IA local...</span>
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4 text-cyan-200" />
              <span>Gerar Legendas Automáticas</span>
            </>
          )}
        </button>
      </div>

      {/* Style & Visual Customizer */}
      <div className="bg-slate-900/60 p-3.5 rounded-xl border border-slate-800 space-y-3">
        <div className="flex items-center justify-between">
          <span className="font-bold text-slate-200 flex items-center gap-1.5">
            <Palette className="w-4 h-4 text-indigo-400" />
            Estilo Visual das Legendas
          </span>
        </div>

        {/* Color presets */}
        <div className="grid grid-cols-2 gap-2">
          {stylePresets.map((sp) => {
            const isSelected =
              (activeStyle.color || '#FACC15') === sp.color &&
              (activeStyle.bgColor || 'none') === sp.bgColor;
            return (
              <button
                key={sp.name}
                onClick={() => updateActiveStyle(prev => ({
                  ...prev,
                  color: sp.color,
                  primaryColor: sp.assColor,
                  bgColor: sp.bgColor,
                  outlineColor: sp.outline
                }))}
                className={`flex items-center gap-2 p-2 rounded-lg border text-left transition cursor-pointer ${
                  isSelected
                    ? 'bg-indigo-950/40 border-indigo-500 text-white font-bold'
                    : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <div
                  className="w-3.5 h-3.5 rounded-full border border-black shadow shrink-0"
                  style={{
                    backgroundColor: sp.bgColor !== 'none' ? sp.bgColor : sp.color,
                    outline: sp.bgColor !== 'none' ? `2px solid ${sp.color}` : 'none'
                  }}
                />
                <span className="text-[11px] truncate">{sp.name}</span>
              </button>
            );
          })}
        </div>

        {/* Font family & quick toggles */}
        <div className="grid grid-cols-2 gap-2 pt-1">
          <div className="relative">
            <label className="text-[10px] text-slate-400 block mb-1 flex items-center gap-1">
              <Type className="w-3 h-3 text-purple-400" /> Fonte ({fontFamilies.length})
            </label>
            <button
              type="button"
              onClick={() => {
                if (!fontDropdownOpen) {
                  setSavedFontBeforeHover(activeStyle.fontFamily || 'Montserrat');
                  setFontSearch('');
                  setFontDropdownOpen(true);
                } else {
                  if (savedFontBeforeHover) {
                    updateActiveStyle(prev => ({ ...prev, fontFamily: savedFontBeforeHover }));
                  }
                  setSavedFontBeforeHover(null);
                  setFontDropdownOpen(false);
                }
              }}
              className="w-full bg-slate-800 hover:bg-slate-700/80 text-slate-200 px-2 py-1 rounded-lg border border-slate-700 text-[11px] flex items-center justify-between gap-1 cursor-pointer"
              title="Passe o mouse sobre as fontes para visualizar ao vivo no vídeo"
            >
              <span className="truncate" style={{ fontFamily: activeStyle.fontFamily || 'Montserrat' }}>
                {activeStyle.fontFamily || 'Montserrat'}
              </span>
              <span className="text-[9px] text-slate-400 shrink-0">▼</span>
            </button>

            {fontDropdownOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => {
                    if (savedFontBeforeHover) {
                      updateActiveStyle(prev => ({ ...prev, fontFamily: savedFontBeforeHover }));
                    }
                    setSavedFontBeforeHover(null);
                    setFontDropdownOpen(false);
                  }}
                />
                <div className="absolute left-0 top-full mt-1 w-60 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl z-50 overflow-hidden">
                  <div className="p-1.5 border-b border-slate-800">
                    <input
                      type="text"
                      value={fontSearch}
                      onChange={(e) => setFontSearch(e.target.value)}
                      placeholder="Buscar fonte... (passe o mouse)"
                      autoFocus
                      className="w-full bg-slate-950 text-slate-200 px-2 py-1 rounded-lg border border-slate-700 text-[11px] focus:outline-none focus:border-purple-500"
                    />
                  </div>
                  <div
                    className="max-h-60 overflow-y-auto p-1 space-y-0.5"
                    onMouseLeave={() => {
                      if (savedFontBeforeHover) {
                        updateActiveStyle(prev => ({ ...prev, fontFamily: savedFontBeforeHover }));
                      }
                    }}
                  >
                    {fontFamilies
                      .filter(f => !fontSearch.trim() || f.toLowerCase().includes(fontSearch.toLowerCase()))
                      .map(f => {
                        const isActive = (savedFontBeforeHover || activeStyle.fontFamily || 'Montserrat') === f;
                        return (
                          <button
                            key={f}
                            type="button"
                            onMouseEnter={() => updateActiveStyle(prev => ({ ...prev, fontFamily: f }))}
                            onClick={() => {
                              updateActiveStyle(prev => ({ ...prev, fontFamily: f }));
                              setSavedFontBeforeHover(null);
                              setFontDropdownOpen(false);
                            }}
                            style={{ fontFamily: f }}
                            className={`w-full text-left px-2 py-1.5 rounded-lg text-[12px] truncate transition cursor-pointer ${
                              isActive
                                ? 'bg-purple-600 text-white font-semibold'
                                : 'text-slate-200 hover:bg-indigo-600/40 hover:text-white'
                            }`}
                          >
                            {f}
                          </button>
                        );
                      })}
                  </div>
                </div>
              </>
            )}
          </div>
          <div className="flex items-end gap-1">
            <button
              type="button"
              onClick={() => updateActiveStyle(prev => ({ ...prev, bold: !(prev.bold ?? true) }))}
              className={`flex-1 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer transition ${
                (activeStyle.bold ?? true)
                  ? 'bg-indigo-600/30 border-indigo-500 text-indigo-200'
                  : 'bg-slate-800 border-slate-700 text-slate-400'
              }`}
              title="Negrito no bloco"
            >
              N
            </button>
            <button
              type="button"
              onClick={() => updateActiveStyle(prev => ({ ...prev, italic: !prev.italic }))}
              className={`flex-1 py-1.5 rounded-lg border text-[11px] italic font-semibold cursor-pointer transition ${
                activeStyle.italic
                  ? 'bg-indigo-600/30 border-indigo-500 text-indigo-200'
                  : 'bg-slate-800 border-slate-700 text-slate-400'
              }`}
              title="Itálico no bloco"
            >
              I
            </button>
            <button
              type="button"
              onClick={() => updateActiveStyle(prev => ({ ...prev, underline: !prev.underline }))}
              className={`flex-1 py-1.5 rounded-lg border text-[11px] underline font-semibold cursor-pointer transition ${
                activeStyle.underline
                  ? 'bg-indigo-600/30 border-indigo-500 text-indigo-200'
                  : 'bg-slate-800 border-slate-700 text-slate-400'
              }`}
              title="Sublinhado no bloco"
            >
              S
            </button>
            <button
              type="button"
              onClick={() => updateActiveStyle(prev => ({ ...prev, uppercase: !(prev.uppercase ?? true) }))}
              className={`flex-1 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer transition ${
                (activeStyle.uppercase ?? true)
                  ? 'bg-indigo-600/30 border-indigo-500 text-indigo-200'
                  : 'bg-slate-800 border-slate-700 text-slate-400'
              }`}
              title="Tudo Maiúsculas"
            >
              AA
            </button>
          </div>
        </div>

        {/* Font size & Outline */}
        <div className="grid grid-cols-2 gap-3 pt-1">
          <div className="space-y-1">
            <div className="flex justify-between text-slate-400 text-[10px]">
              <span>Tamanho</span>
              <span className="font-mono text-indigo-300 font-bold">{activeStyle.fontSize || 24}px</span>
            </div>
            <input
              type="range"
              min="6"
              max="72"
              step="1"
              value={activeStyle.fontSize || 24}
              onChange={(e) => updateActiveStyle(prev => ({ ...prev, fontSize: parseInt(e.target.value) }))}
              className="w-full cursor-pointer h-1.5 bg-slate-800 rounded-lg"
            />
          </div>
          <div className="space-y-1">
            <div className="flex justify-between text-slate-400 text-[10px]">
              <span>Borda</span>
              <span className="font-mono text-indigo-300 font-bold">{activeStyle.outlineWidth ?? 3}px</span>
            </div>
            <input
              type="range"
              min="0"
              max="6"
              step="1"
              value={activeStyle.outlineWidth ?? 3}
              onChange={(e) => updateActiveStyle(prev => ({ ...prev, outlineWidth: parseInt(e.target.value) }))}
              className="w-full cursor-pointer h-1.5 bg-slate-800 rounded-lg"
            />
          </div>
        </div>

        {/* Custom Color & Background Pill */}
        <div className="grid grid-cols-2 gap-2 pt-1">
          <label className="flex items-center justify-between bg-slate-800/80 px-2 py-1 rounded-lg border border-slate-700 text-[11px] text-slate-300 cursor-pointer">
            <span>Cor Texto</span>
            <input
              type="color"
              value={activeStyle.color || '#FACC15'}
              onChange={(e) => updateActiveStyle(prev => ({ ...prev, color: e.target.value, primaryColor: '' }))}
              className="w-6 h-5 bg-transparent border-0 cursor-pointer"
            />
          </label>
          <div className="flex items-center justify-between gap-1.5 bg-slate-800/80 px-2 py-1 rounded-lg border border-slate-700 text-[11px] text-slate-300">
            <span>Fundo</span>
            <div className="flex items-center gap-1 min-w-0">
              <select
                value={activeStyle.bgColor || 'none'}
                onChange={(e) => updateActiveStyle(prev => ({ ...prev, bgColor: e.target.value }))}
                className="bg-slate-900 text-slate-200 px-1.5 py-0.5 rounded border border-slate-700 text-[10px] max-w-[105px]"
              >
                <option value="none">Sem fundo</option>
                <option value="gradient-blue">Degradê Azul</option>
                <option value="gradient-dark">Degradê Escuro</option>
                <option value="gradient-purple">Degradê Roxo</option>
                <option value="#0A4A8F">Azul Marinho</option>
                <option value="#000000">Preto Sólido</option>
                <option value="#FACC15">Amarelo Sólido</option>
                <option value="#EF4444">Vermelho Sólido</option>
                <option value="#4F46E5">Roxo/Azul Sólido</option>
                {activeStyle.bgColor &&
                  activeStyle.bgColor !== 'none' &&
                  !activeStyle.bgColor.startsWith('gradient-') &&
                  !['#0A4A8F', '#000000', '#FACC15', '#EF4444', '#4F46E5'].includes(activeStyle.bgColor) && (
                    <option value={activeStyle.bgColor}>Cor Custom</option>
                  )}
              </select>
              <input
                type="color"
                value={
                  activeStyle.bgColor && activeStyle.bgColor.startsWith('#')
                    ? activeStyle.bgColor
                    : '#0A4A8F'
                }
                onChange={(e) => updateActiveStyle(prev => ({ ...prev, bgColor: e.target.value }))}
                className="w-5 h-5 bg-transparent border-0 cursor-pointer shrink-0"
                title="Escolher qualquer cor de fundo para o texto"
              />
            </div>
          </div>
        </div>

        {/* Position on Screen */}
        <div className="pt-2 border-t border-slate-800/80 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-300 flex items-center gap-1.5">
              <Move className="w-3.5 h-3.5 text-cyan-400" />
              Posição na Tela
            </span>
            <div className="flex items-center gap-1">
              {[
                { label: 'Topo', y: 15 },
                { label: 'Centro', y: 50 },
                { label: 'Rodapé', y: 82 }
              ].map(p => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => setSubtitleStyle(prev => ({ ...prev, posX: 0, posY: p.y }))}
                  className={`px-1.5 py-0.5 rounded text-[10px] border cursor-pointer ${
                    (subtitleStyle.posY ?? 82) === p.y && (subtitleStyle.posX ?? 0) === 0
                      ? 'bg-cyan-950/60 border-cyan-500 text-cyan-300 font-bold'
                      : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
          {(() => {
            const targetSub = subtitles.find(s => s.id === selectedSubtitleId) || subtitles[0] || null;
            const subStart = targetSub?.start || 0;
            const subLocalTime = Math.max(0, currentTime - subStart);
            const subPosXKfs = targetSub?.keyframes?.posX || [];
            const subPosYKfs = targetSub?.keyframes?.posY || [];
            const curPosX = Math.round(evaluateKeyframes(subPosXKfs, subLocalTime, targetSub?.posX ?? subtitleStyle.posX ?? 0));
            const curPosY = Math.round(evaluateKeyframes(subPosYKfs, subLocalTime, targetSub?.posY ?? subtitleStyle.posY ?? 82));

            const updateSubPos = (axis, val) => {
              if (targetSub && (targetSub.keyframes?.[axis]?.length > 0)) {
                setSubtitles(prev => prev.map(s => s.id === targetSub.id ? {
                  ...s,
                  [axis]: val,
                  keyframes: { ...(s.keyframes || {}), [axis]: upsertKeyframe(s.keyframes[axis], subLocalTime, val) }
                } : s));
              } else {
                setSubtitleStyle(prev => ({ ...prev, [axis]: val }));
                if (targetSub) {
                  setSubtitles(prev => prev.map(s => s.id === targetSub.id ? { ...s, [axis]: val } : s));
                }
              }
            };

            return (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <div className="flex justify-between text-slate-400 text-[10px]">
                    <span>Horizontal (X)</span>
                    <span className="font-mono text-cyan-300">{curPosX}%</span>
                  </div>
                  <input
                    type="range"
                    min="-50"
                    max="50"
                    step="1"
                    value={curPosX}
                    onChange={(e) => updateSubPos('posX', parseInt(e.target.value))}
                    className="w-full cursor-pointer h-1.5 bg-slate-800 rounded-lg"
                  />
                  {targetSub && (
                    <KeyframeControl
                      keyframes={subPosXKfs}
                      localTime={subLocalTime}
                      currentValue={curPosX}
                      unit="%"
                      onAddKeyframe={(v) => setSubtitles(prev => prev.map(s => s.id === targetSub.id ? {
                        ...s,
                        keyframes: { ...(s.keyframes || {}), posX: upsertKeyframe(subPosXKfs, subLocalTime, v) }
                      } : s))}
                      onRemoveKeyframe={() => setSubtitles(prev => prev.map(s => s.id === targetSub.id ? {
                        ...s,
                        keyframes: { ...(s.keyframes || {}), posX: removeKeyframeNear(subPosXKfs, subLocalTime) }
                      } : s))}
                      onJumpToTime={(t) => jumpTo(subStart + t)}
                    />
                  )}
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-slate-400 text-[10px]">
                    <span>Vertical (Y)</span>
                    <span className="font-mono text-cyan-300">{curPosY}%</span>
                  </div>
                  <input
                    type="range"
                    min="1"
                    max="99"
                    step="1"
                    value={curPosY}
                    onChange={(e) => updateSubPos('posY', parseInt(e.target.value))}
                    className="w-full cursor-pointer h-1.5 bg-slate-800 rounded-lg"
                  />
                  {targetSub && (
                    <KeyframeControl
                      keyframes={subPosYKfs}
                      localTime={subLocalTime}
                      currentValue={curPosY}
                      unit="%"
                      onAddKeyframe={(v) => setSubtitles(prev => prev.map(s => s.id === targetSub.id ? {
                        ...s,
                        keyframes: { ...(s.keyframes || {}), posY: upsertKeyframe(subPosYKfs, subLocalTime, v) }
                      } : s))}
                      onRemoveKeyframe={() => setSubtitles(prev => prev.map(s => s.id === targetSub.id ? {
                        ...s,
                        keyframes: { ...(s.keyframes || {}), posY: removeKeyframeNear(subPosYKfs, subLocalTime) }
                      } : s))}
                      onJumpToTime={(t) => jumpTo(subStart + t)}
                    />
                  )}
                </div>
              </div>
            );
          })()}
        </div>

        {/* Entry / Exit Animations */}
        <div className="pt-2 border-t border-slate-800/80 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-300 flex items-center gap-1.5">
              <Wand2 className="w-3.5 h-3.5 text-purple-400" />
              Animações
            </span>
            <div className="flex items-center gap-1 bg-slate-900 p-0.5 rounded-lg border border-slate-800">
              {[
                { id: 'phrase', label: 'Frase' },
                { id: 'word', label: 'Palavra' },
                { id: 'char', label: 'Caractere' }
              ].map(g => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => updateActiveStyle(prev => ({ ...prev, animGranularity: g.id }))}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold cursor-pointer transition ${
                    (activeStyle.animGranularity || 'phrase') === g.id
                      ? 'bg-purple-600 text-white shadow'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {g.label}
                </button>
              ))}
            </div>
          </div>
          {/* Direction Sub-Tabs: Entrada vs Saída */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-900 border border-slate-800">
            <button
              type="button"
              onClick={() => setAnimDirTab('in')}
              className={`py-1.5 px-2 rounded-md text-[10px] font-bold flex items-center justify-center gap-1 transition cursor-pointer ${
                animDirTab === 'in'
                  ? 'bg-purple-600 text-white shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <ArrowRightToLine className="w-3 h-3" />
              Entrada ({subAnimInOptions.length - 1})
            </button>
            <button
              type="button"
              onClick={() => setAnimDirTab('out')}
              className={`py-1.5 px-2 rounded-md text-[10px] font-bold flex items-center justify-center gap-1 transition cursor-pointer ${
                animDirTab === 'out'
                  ? 'bg-purple-600 text-white shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <ArrowLeftFromLine className="w-3 h-3" />
              Saída ({subAnimOutOptions.length - 1})
            </button>
          </div>

          {/* Active In/Out Summary Pills */}
          {(() => {
            const rawIn = activeStyle.animIn || 'pop';
            const rawOut = activeStyle.animOut || 'fade';
            const normIn = LEGACY_IN_MAP[rawIn] || rawIn;
            const normOut = LEGACY_OUT_MAP[rawOut] || rawOut;
            const inDurVal = Number(activeStyle.animInDuration ?? activeStyle.animDuration ?? 0.25);
            const outDurVal = Number(activeStyle.animOutDuration ?? activeStyle.animDuration ?? 0.25);
            return (
              <div className="flex items-center gap-1.5 text-[10px]">
                <span className="px-2 py-1 rounded bg-slate-900 border border-slate-800 text-slate-300 flex-1 truncate">
                  Ent.: <strong className="text-purple-300">{subAnimInOptions.find(a => a.id === normIn)?.name || 'Nenhuma'}</strong>
                  {normIn !== 'none' && <span className="text-slate-400 ml-1">({inDurVal.toFixed(1)}s)</span>}
                </span>
                <span className="px-2 py-1 rounded bg-slate-900 border border-slate-800 text-slate-300 flex-1 truncate">
                  Saída: <strong className="text-amber-300">{subAnimOutOptions.find(a => a.id === normOut)?.name || 'Nenhuma'}</strong>
                  {normOut !== 'none' && <span className="text-slate-400 ml-1">({outDurVal.toFixed(1)}s)</span>}
                </span>
              </div>
            );
          })()}

          {/* Category filter pills */}
          <div className="flex flex-wrap gap-1">
            {ANIMATION_CATEGORIES.map(cat => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setAnimCatFilter(cat.id)}
                className={`px-1.5 py-0.5 rounded text-[9px] font-semibold border cursor-pointer transition ${
                  animCatFilter === cat.id
                    ? 'bg-purple-500/25 border-purple-400 text-purple-200'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          {/* Animations Grid */}
          {(() => {
            const rawIn = activeStyle.animIn || 'pop';
            const rawOut = activeStyle.animOut || 'fade';
            const normIn = LEGACY_IN_MAP[rawIn] || rawIn;
            const normOut = LEGACY_OUT_MAP[rawOut] || rawOut;
            const activeId = animDirTab === 'in' ? normIn : normOut;
            const baseList = animDirTab === 'in' ? subAnimInOptions : subAnimOutOptions;
            const filtered = animCatFilter === 'all'
              ? baseList
              : baseList.filter(a => a.id === 'none' || a.category === animCatFilter);

            return (
              <div className="grid grid-cols-2 gap-1 max-h-44 overflow-y-auto pr-1">
                {filtered.map(anim => {
                  const isSel = activeId === anim.id;
                  return (
                    <button
                      key={anim.id}
                      type="button"
                      onClick={() => {
                        const dur = animDirTab === 'in'
                          ? (activeStyle.animInDuration ?? activeStyle.animDuration ?? 0.25)
                          : (activeStyle.animOutDuration ?? activeStyle.animDuration ?? 0.25);
                        if (animDirTab === 'in') {
                          updateActiveStyle(prev => ({ ...prev, animIn: anim.id }));
                        } else {
                          updateActiveStyle(prev => ({ ...prev, animOut: anim.id }));
                        }
                        if (anim.id !== 'none') {
                          triggerSubAnimPreview(animDirTab, dur);
                        }
                      }}
                      className={`p-1.5 rounded-lg border text-left transition cursor-pointer flex items-center justify-between gap-1 ${
                        isSel
                          ? 'bg-purple-600/25 border-purple-400 text-white'
                          : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <span className="font-semibold text-[10px] truncate">{anim.name}</span>
                      {isSel && <Check className="w-3 h-3 text-purple-300 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            );
          })()}
          <div className="space-y-1">
            {(() => {
              const targetSub = subtitles.find(s => s.id === selectedSubtitleId) || subtitles[0] || null;
              const subDur = targetSub ? Math.max(0.5, (targetSub.end || 0) - (targetSub.start || 0)) : 10;
              const maxAnim = Number(Math.max(0.2, subDur * 0.8).toFixed(2));
              const currentAnim = Math.min(
                maxAnim,
                animDirTab === 'in'
                  ? Number(activeStyle.animInDuration ?? activeStyle.animDuration ?? 0.25)
                  : Number(activeStyle.animOutDuration ?? activeStyle.animDuration ?? 0.25)
              );
              const setDirDur = (val) => {
                const v = Math.max(0.1, Math.min(maxAnim, Number(val) || 0.25));
                updateActiveStyle(prev =>
                  animDirTab === 'in'
                    ? { ...prev, animInDuration: v }
                    : { ...prev, animOutDuration: v }
                );
              };
              return (
                <>
                  <div className="flex justify-between items-center text-slate-400 text-[10px] gap-2">
                    <span>Duração da {animDirTab === 'in' ? 'Entrada' : 'Saída'}</span>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min="0.1"
                        max={maxAnim}
                        step="0.1"
                        value={Number(currentAnim.toFixed(2))}
                        onChange={(e) => setDirDur(e.target.value)}
                        className="w-14 bg-slate-800 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] font-mono font-bold text-purple-300 text-right focus:outline-none focus:border-purple-400"
                      />
                      <span className="text-[10px] text-slate-500 font-mono">s / {maxAnim.toFixed(1)}s (80%)</span>
                    </div>
                  </div>
                  <input
                    type="range"
                    min="0.1"
                    max={maxAnim}
                    step="0.05"
                    value={currentAnim}
                    onChange={(e) => setDirDur(parseFloat(e.target.value))}
                    className="w-full cursor-pointer h-1.5 bg-slate-800 rounded-lg accent-purple-500"
                  />
                  <div className="grid grid-cols-5 gap-1 pt-0.5">
                    {[0.3, 0.6, 1.0, 2.0, 5.0]
                      .filter(v => v <= maxAnim + 0.05)
                      .map(v => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => setDirDur(v)}
                          className={`py-0.5 rounded text-[9px] font-semibold border cursor-pointer ${
                            Math.abs(currentAnim - v) < 0.05
                              ? 'bg-purple-600 border-purple-400 text-white'
                              : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                          }`}
                        >
                          {v.toFixed(1)}s
                        </button>
                      ))}
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      </div>

      {/* Subtitle List / Actions */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-bold text-slate-200">
            Linhas de Legenda ({subtitles.length})
          </span>

          <div className="flex items-center gap-2">
            <button
              onClick={addManualSubtitle}
              className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-indigo-300 border border-slate-700 font-medium transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Adicionar</span>
            </button>

            {subtitles.length > 0 && (
              <button
                onClick={downloadSrt}
                className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 font-medium transition cursor-pointer"
                title="Baixar arquivo .srt"
              >
                <Download className="w-3.5 h-3.5" />
                <span>.SRT</span>
              </button>
            )}
          </div>
        </div>

        {subtitles.length === 0 ? (
          <div className="p-4 rounded-xl border border-dashed border-slate-800 text-center text-slate-500">
            Nenhuma legenda adicionada. Clique em "Gerar Legendas Automáticas" ou adicione manualmente.
          </div>
        ) : (
          <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
            {subtitles.map((sub) => (
              <div
                key={sub.id}
                onClick={() => setSelectedSubtitleId(sub.id)}
                className={`p-2.5 rounded-lg border space-y-1.5 cursor-pointer transition ${
                  selectedSubtitleId === sub.id
                    ? 'bg-purple-950/30 border-purple-500/80'
                    : 'bg-slate-900/90 border-slate-800/90 focus-within:border-indigo-500/70'
                }`}
              >
                <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono">
                  <div className="flex items-center gap-1">
                    <Clock className="w-3 h-3 text-indigo-400" />
                    <input
                      type="number"
                      step="0.1"
                      value={Number(sub.start.toFixed(1))}
                      onChange={(e) => updateSubTiming(sub.id, 'start', e.target.value)}
                      className="w-16 bg-slate-800 text-slate-200 px-1 py-0.5 rounded border border-slate-700 text-center"
                    />
                    <span>→</span>
                    <input
                      type="number"
                      step="0.1"
                      value={Number(sub.end.toFixed(1))}
                      onChange={(e) => updateSubTiming(sub.id, 'end', e.target.value)}
                      className="w-16 bg-slate-800 text-slate-200 px-1 py-0.5 rounded border border-slate-700 text-center"
                    />
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => jumpTo(sub.start)}
                      className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 font-sans cursor-pointer"
                      title="Ir para este momento no vídeo"
                    >
                      Ouvir
                    </button>
                    <button
                      onClick={() => deleteSub(sub.id)}
                      className="p-1 rounded hover:bg-rose-950/60 text-slate-500 hover:text-rose-400 cursor-pointer"
                      title="Excluir"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => { e.stopPropagation(); applyInlineFormat(sub, 'b'); }}
                    className="px-2 py-0.5 rounded bg-slate-800 hover:bg-indigo-600/40 border border-slate-700 text-[10px] font-bold text-slate-200 cursor-pointer"
                    title="Selecionar trecho e aplicar/remover Negrito (<b>)"
                  >
                    B
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => { e.stopPropagation(); applyInlineFormat(sub, 'i'); }}
                    className="px-2 py-0.5 rounded bg-slate-800 hover:bg-indigo-600/40 border border-slate-700 text-[10px] italic font-semibold text-slate-200 cursor-pointer"
                    title="Selecionar trecho e aplicar/remover Itálico (<i>)"
                  >
                    I
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => { e.stopPropagation(); applyInlineFormat(sub, 'u'); }}
                    className="px-2 py-0.5 rounded bg-slate-800 hover:bg-indigo-600/40 border border-slate-700 text-[10px] underline font-semibold text-slate-200 cursor-pointer"
                    title="Selecionar trecho e aplicar/remover Sublinhado (<u>)"
                  >
                    S
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => { e.stopPropagation(); applyInlineFormat(sub, 'normal'); }}
                    className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] text-slate-300 cursor-pointer"
                    title="Texto Normal (remover negrito/itálico/sublinhado da seleção)"
                  >
                    Normal
                  </button>
                </div>

                <textarea
                  ref={(el) => { if (el) textareaRefs.current[sub.id] = el; }}
                  rows="2"
                  value={sub.text}
                  onChange={(e) => updateSubText(sub.id, e.target.value)}
                  className="w-full bg-slate-800/80 text-slate-100 font-medium px-2 py-1 rounded border border-slate-700 text-xs focus:outline-none focus:border-indigo-500 resize-none"
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

