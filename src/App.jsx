import React, { useState, useRef, useEffect } from 'react';
import {
  Scissors,
  Volume2,
  Sparkles,
  Subtitles,
  Layers,
  Upload,
  Video,
  ZoomIn,
  Gauge,
  FolderPlus,
  Image as ImageIcon,
  Cpu,
  Loader2,
  Shapes,
  Wand2,
  Eraser,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';
import { uploadMediaWithProgress } from './utils/uploadHelper.js';
import { renderElementToDataUrl } from './utils/elementRenderer.js';

import Header from './components/Header.jsx';
import Player from './components/Player.jsx';
import Timeline from './components/Timeline.jsx';
import TrimPanel from './components/TrimPanel.jsx';
import TransformPanel from './components/TransformPanel.jsx';
import SpeedPanel from './components/SpeedPanel.jsx';
import AudioPanel from './components/AudioPanel.jsx';
import EnhancePanel from './components/EnhancePanel.jsx';
import MagicEraserPanel from './components/MagicEraserPanel.jsx';
import SubtitlesPanel from './components/SubtitlesPanel.jsx';
import TransitionsPanel from './components/TransitionsPanel.jsx';
import AnimationsPanel from './components/AnimationsPanel.jsx';
import MediaPanel from './components/MediaPanel.jsx';
import ElementsPanel from './components/ElementsPanel.jsx';
import OverlayPanel from './components/OverlayPanel.jsx';
import ExportModal from './components/ExportModal.jsx';
import ProjectModal from './components/ProjectModal.jsx';
import { useDialog } from './components/DialogProvider.jsx';

function ScrollableSubTabBar({ items, activeTab, onSelect }) {
  const scrollerRef = useRef(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const updateArrows = () => {
    const el = scrollerRef.current;
    if (!el) return;
    setCanLeft(el.scrollLeft > 2);
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  };

  useEffect(() => {
    updateArrows();
    const el = scrollerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(updateArrows);
    ro.observe(el);
    window.addEventListener('resize', updateArrows);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateArrows);
    };
  }, [items.length]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const activeBtn = el.querySelector('[data-active="true"]');
    if (activeBtn && typeof activeBtn.scrollIntoView === 'function') {
      activeBtn.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    }
    const t = setTimeout(updateArrows, 220);
    return () => clearTimeout(t);
  }, [activeTab]);

  const scrollByDir = (dir) => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * 160, behavior: 'smooth' });
  };

  return (
    <div className="flex items-center gap-1 px-2 py-2 border-b border-slate-800/80 bg-[#0c0f19] shrink-0">
      {canLeft && (
        <button
          type="button"
          onClick={() => scrollByDir(-1)}
          className="p-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white shrink-0 cursor-pointer"
          title="Ver abas anteriores"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
        </button>
      )}
      <div
        ref={scrollerRef}
        onScroll={updateArrows}
        onWheel={(e) => {
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && scrollerRef.current) {
            scrollerRef.current.scrollLeft += e.deltaY;
          }
        }}
        className="flex-1 flex items-center gap-1 overflow-x-auto no-scrollbar scroll-smooth"
        style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
      >
        {items.map(sub => {
          const SubIcon = sub.icon;
          const active = activeTab === sub.id;
          return (
            <button
              key={sub.id}
              type="button"
              data-active={active ? 'true' : 'false'}
              onClick={() => onSelect(sub.id)}
              className={`shrink-0 whitespace-nowrap py-1.5 px-2.5 rounded-lg text-[10px] font-bold flex items-center justify-center gap-1 transition cursor-pointer border ${
                active
                  ? 'bg-indigo-600/25 border-indigo-500/60 text-indigo-300 shadow-sm'
                  : 'bg-slate-900/60 border-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <SubIcon className="w-3 h-3 shrink-0" />
              <span>{sub.label}</span>
            </button>
          );
        })}
      </div>
      {canRight && (
        <button
          type="button"
          onClick={() => scrollByDir(1)}
          className="p-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white shrink-0 cursor-pointer"
          title="Ver próximas abas"
        >
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

export default function App() {
  const { showAlert } = useDialog();
  const [videoFile, setVideoFile] = useState(null);
  const [videoUrl, setVideoUrl] = useState('');
  const [videoPath, setVideoPath] = useState('');
  const [videoInfo, setVideoInfo] = useState(null);

  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);

  // Media Library (Multi-Video / Multi-Audio / Images)
  const [mediaList, setMediaList] = useState([]);
  const [allLibraryMedia, setAllLibraryMedia] = useState([]);

  // Dynamic Tracks (Layers): Faixa 1 (bottom), Faixa 2 (above), etc.
  const [tracks, setTracks] = useState([
    { id: 'track_1', name: 'Faixa 1', visible: true, muted: false, locked: false }
  ]);

  // Multi-clip Editing State (Starts clean and empty, like CapCut Desktop)
  const [clips, setClips] = useState([]);
  const [selectedClipId, setSelectedClipId] = useState(null);
  const [selectedClipIds, setSelectedClipIds] = useState([]);
  const [selectedEraseRegionId, setSelectedEraseRegionId] = useState(null);
  const [bgAiJob, setBgAiJob] = useState(null); // { type: 'enhance'|'erase', clipId, title, percent, message }
  const [isRemixing, setIsRemixing] = useState(false);

  const loadInitialUiPrefs = () => {
    try {
      const raw = localStorage.getItem('studiocut_ui_prefs_v1');
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  };
  const initialUiPrefs = loadInitialUiPrefs();
  const [timelineHeight, setTimelineHeight] = useState(() => Number(initialUiPrefs.timelineHeight) || 288);
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const saved = Number(initialUiPrefs.sidebarWidth);
    return Number.isFinite(saved) && saved >= 320 ? Math.min(720, saved) : 440;
  });
  const [zoomLevel, setZoomLevel] = useState(() => Number(initialUiPrefs.zoomLevel) || 1.0);

  // Aspect Ratio & Layout
  const [targetAspect, setTargetAspect] = useState('auto'); // 'auto' | '9:16' | '16:9' | '1:1' | '4:5' | 'custom'
  const [customAspectSize, setCustomAspectSize] = useState({ width: 1080, height: 1080 });

  // Layer 1: Background Layer (Fundo / Camada Inferior)
  const [backgroundLayer, setBackgroundLayer] = useState(null);

  // Logo / Image Overlay (Layer 3 - Top)
  const [logoOverlay, setLogoOverlay] = useState({
    enabled: false,
    path: '',
    url: '',
    name: '',
    position: 'top-right',
    scale: 15,
    opacity: 100
  });

  // Audio State
  const [muteOriginal, setMuteOriginal] = useState(false);
  const [originalVolume, setOriginalVolume] = useState(1.0);
  const [audioFadeIn, setAudioFadeIn] = useState(0);
  const [audioFadeOut, setAudioFadeOut] = useState(0);
  const [audioTrack, setAudioTrack] = useState(null);
  const [audioTracks, setAudioTracks] = useState([
    { id: 'atrack_1', name: 'Áudio 1', muted: false, locked: false }
  ]);
  const [audioClips, setAudioClips] = useState([]);
  const [selectedAudioClipId, setSelectedAudioClipId] = useState(null);
  const [audioVolume, setAudioVolume] = useState(1.0);
  const [audioLoop, setAudioLoop] = useState(false);
  const [autoDucking, setAutoDucking] = useState(0);

  // Filters & Subtitles
  const [enhancement, setEnhancement] = useState('none');
  const [appUpdateInfo, setAppUpdateInfo] = useState(null);
  const [isUpdatingApp, setIsUpdatingApp] = useState(false);
  const [updateStatusMsg, setUpdateStatusMsg] = useState('');
  const [dismissUpdateBanner, setDismissUpdateBanner] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetch('/api/app-update/check')
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.updateAvailable) setAppUpdateInfo(data);
        })
        .catch(() => {});
    }, 3000);
    return () => clearTimeout(timer);
  }, []);

  const handleApplyAppUpdate = async () => {
    setIsUpdatingApp(true);
    setUpdateStatusMsg('Baixando atualização...');
    try {
      const res = await fetch('/api/app-update/apply', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setUpdateStatusMsg(data.error || 'Falha ao atualizar.');
        setIsUpdatingApp(false);
        return;
      }
      if (data.restarting) {
        setUpdateStatusMsg('Aplicando e reiniciando StudioCut...');
      } else {
        setUpdateStatusMsg(data.message || 'Atualização validada!');
        setIsUpdatingApp(false);
      }
    } catch (err) {
      setUpdateStatusMsg('Erro: ' + err.message);
      setIsUpdatingApp(false);
    }
  };
  const [verticalAspect, setVerticalAspect] = useState(false);
  const [transitions, setTransitions] = useState({ fadeIn: 0, fadeOut: 0 });
  const [subtitles, setSubtitles] = useState([]);
  const [selectedSubtitleId, setSelectedSubtitleId] = useState(null);
  const [subtitleStyle, setSubtitleStyle] = useState({
    color: '#FACC15',
    primaryColor: '&H0015CCFA',
    fontFamily: 'Montserrat',
    fontSize: 24,
    bold: true,
    uppercase: true,
    outlineColor: '#000000',
    outlineWidth: 3,
    bgColor: 'none',
    bgOpacity: 75,
    posX: 0,
    posY: 82,
    animIn: 'pop',
    animOut: 'fade',
    animGranularity: 'phrase',
    animDuration: 0.25
  });
  const [silences, setSilences] = useState([]);

  // Active Tab
  const [activeTab, setActiveTab] = useState(() => initialUiPrefs.activeTab || 'transform');
  const lastVideoSubTabRef = useRef(
    ['transform', 'animations', 'trim', 'speed', 'enhance', 'eraser'].includes(initialUiPrefs.activeTab)
      ? initialUiPrefs.activeTab
      : 'transform'
  );
  const lastFxSubTabRef = useRef(
    ['transitions', 'elements', 'overlay'].includes(initialUiPrefs.activeTab)
      ? initialUiPrefs.activeTab
      : 'transitions'
  );

  useEffect(() => {
    if (['transform', 'animations', 'trim', 'speed', 'enhance', 'eraser'].includes(activeTab)) {
      lastVideoSubTabRef.current = activeTab;
    } else if (['transitions', 'elements', 'overlay'].includes(activeTab)) {
      lastFxSubTabRef.current = activeTab;
    }
    try {
      localStorage.setItem('studiocut_ui_prefs_v1', JSON.stringify({ timelineHeight, sidebarWidth, zoomLevel, activeTab }));
    } catch {}
  }, [timelineHeight, sidebarWidth, zoomLevel, activeTab]);

  // Project Save / Auto-Save Recovery State
  const [projectId, setProjectId] = useState(null);
  const [projectName, setProjectName] = useState('Sem título');
  const [isProjectsOpen, setIsProjectsOpen] = useState(false);
  const [saveStatus, setSaveStatus] = useState('idle'); // 'idle' | 'saving' | 'saved'
  const [importProgress, setImportProgress] = useState(null); // { fileName, stage, percent, codec, encoder, message }
  const hasRestoredRef = useRef(false);

  // Export Modal State
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isRendering, setIsRendering] = useState(false);
  const [renderProgress, setRenderProgress] = useState({ percent: 0 });
  const [renderedResult, setRenderedResult] = useState(null);

  const fileInputRef = useRef(null);
  const importTargetTrackRef = useRef(null);
  const audioFileInputRef = useRef(null);
  const importTargetAudioTrackRef = useRef(null);
  const videoRef = useRef(null);

  // Universal Undo / Redo History System (Ctrl+Z / Ctrl+Y)
  const historyRef = useRef([]);
  const historyIndexRef = useRef(-1);
  const isUndoRedoAction = useRef(false);
  const lastCommittedCoreRef = useRef(null);
  const undoDebounceRef = useRef(null);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  const buildUndoState = (overrides = {}) => ({
    tracks: overrides.tracks !== undefined ? overrides.tracks : tracks,
    clips: overrides.clips !== undefined ? overrides.clips : clips,
    selectedClipId: overrides.selectedClipId !== undefined ? overrides.selectedClipId : selectedClipId,
    audioTracks: overrides.audioTracks !== undefined ? overrides.audioTracks : audioTracks,
    audioClips: overrides.audioClips !== undefined ? overrides.audioClips : audioClips,
    audioTrack: overrides.audioTrack !== undefined ? overrides.audioTrack : audioTrack,
    selectedAudioClipId: overrides.selectedAudioClipId !== undefined ? overrides.selectedAudioClipId : selectedAudioClipId,
    targetAspect: overrides.targetAspect !== undefined ? overrides.targetAspect : targetAspect,
    backgroundLayer: overrides.backgroundLayer !== undefined ? overrides.backgroundLayer : backgroundLayer,
    logoOverlay: overrides.logoOverlay !== undefined ? overrides.logoOverlay : logoOverlay,
    muteOriginal: overrides.muteOriginal !== undefined ? overrides.muteOriginal : muteOriginal,
    originalVolume: overrides.originalVolume !== undefined ? overrides.originalVolume : originalVolume,
    audioFadeIn: overrides.audioFadeIn !== undefined ? overrides.audioFadeIn : audioFadeIn,
    audioFadeOut: overrides.audioFadeOut !== undefined ? overrides.audioFadeOut : audioFadeOut,
    audioVolume: overrides.audioVolume !== undefined ? overrides.audioVolume : audioVolume,
    audioLoop: overrides.audioLoop !== undefined ? overrides.audioLoop : audioLoop,
    autoDucking: overrides.autoDucking !== undefined ? overrides.autoDucking : autoDucking,
    enhancement: overrides.enhancement !== undefined ? overrides.enhancement : enhancement,
    verticalAspect: overrides.verticalAspect !== undefined ? overrides.verticalAspect : verticalAspect,
    transitions: overrides.transitions !== undefined ? overrides.transitions : transitions,
    subtitles: overrides.subtitles !== undefined ? overrides.subtitles : subtitles,
    subtitleStyle: overrides.subtitleStyle !== undefined ? overrides.subtitleStyle : subtitleStyle,
    silences: overrides.silences !== undefined ? overrides.silences : silences
  });

  const latestUndoStateRef = useRef(null);
  latestUndoStateRef.current = buildUndoState();

  const serializeUndoCore = (stateObj) => JSON.stringify({
    tracks: stateObj.tracks,
    clips: stateObj.clips,
    audioTracks: stateObj.audioTracks,
    audioClips: stateObj.audioClips,
    audioTrack: stateObj.audioTrack,
    targetAspect: stateObj.targetAspect,
    backgroundLayer: stateObj.backgroundLayer,
    logoOverlay: stateObj.logoOverlay,
    muteOriginal: stateObj.muteOriginal,
    originalVolume: stateObj.originalVolume,
    audioFadeIn: stateObj.audioFadeIn,
    audioFadeOut: stateObj.audioFadeOut,
    audioVolume: stateObj.audioVolume,
    audioLoop: stateObj.audioLoop,
    autoDucking: stateObj.autoDucking,
    enhancement: stateObj.enhancement,
    verticalAspect: stateObj.verticalAspect,
    transitions: stateObj.transitions,
    subtitles: stateObj.subtitles,
    subtitleStyle: stateObj.subtitleStyle,
    silences: stateObj.silences
  });

  const commitUndoState = (stateObj) => {
    if (isUndoRedoAction.current) return;
    const coreStr = serializeUndoCore(stateObj);
    if (coreStr === lastCommittedCoreRef.current) return;

    const cloned = JSON.parse(JSON.stringify(stateObj));
    const truncated = historyRef.current.slice(0, historyIndexRef.current + 1);
    truncated.push(cloned);
    if (truncated.length > 60) truncated.shift();

    historyRef.current = truncated;
    historyIndexRef.current = truncated.length - 1;
    lastCommittedCoreRef.current = coreStr;
    setCanUndo(historyIndexRef.current > 0);
    setCanRedo(false);
  };

  const resetHistory = (initialState) => {
    if (undoDebounceRef.current) {
      clearTimeout(undoDebounceRef.current);
      undoDebounceRef.current = null;
    }
    isUndoRedoAction.current = true;
    const cloned = JSON.parse(JSON.stringify(initialState));
    historyRef.current = [cloned];
    historyIndexRef.current = 0;
    lastCommittedCoreRef.current = serializeUndoCore(cloned);
    setCanUndo(false);
    setCanRedo(false);
    setTimeout(() => { isUndoRedoAction.current = false; }, 100);
  };

  const pushHistorySnapshot = (newClips, newTracks, newSelectedId, extraOverrides = {}) => {
    if (isUndoRedoAction.current) return;
    if (undoDebounceRef.current) {
      clearTimeout(undoDebounceRef.current);
      undoDebounceRef.current = null;
    }
    const base = latestUndoStateRef.current || buildUndoState();
    const stateObj = {
      ...base,
      ...extraOverrides,
      clips: newClips || base.clips,
      tracks: newTracks || base.tracks,
      selectedClipId: newSelectedId !== undefined ? newSelectedId : base.selectedClipId
    };
    commitUndoState(stateObj);
  };

  const applyUndoSnapshot = (targetState) => {
    if (!targetState) return;
    if (undoDebounceRef.current) {
      clearTimeout(undoDebounceRef.current);
      undoDebounceRef.current = null;
    }
    isUndoRedoAction.current = true;
    lastCommittedCoreRef.current = serializeUndoCore(targetState);
    setTracks(JSON.parse(JSON.stringify(targetState.tracks || [{ id: 'track_1', name: 'Faixa 1', visible: true, muted: false, locked: false }])));
    setClips(JSON.parse(JSON.stringify(targetState.clips || [])));
    setSelectedClipId(targetState.selectedClipId || null);
    setAudioTracks(JSON.parse(JSON.stringify(targetState.audioTracks || [{ id: 'atrack_1', name: 'Áudio 1', muted: false, locked: false }])));
    setAudioClips(JSON.parse(JSON.stringify(targetState.audioClips || [])));
    setAudioTrack(targetState.audioTrack ? JSON.parse(JSON.stringify(targetState.audioTrack)) : null);
    setSelectedAudioClipId(targetState.selectedAudioClipId || null);
    setTargetAspect(targetState.targetAspect || 'auto');
    setBackgroundLayer(targetState.backgroundLayer ? JSON.parse(JSON.stringify(targetState.backgroundLayer)) : null);
    setLogoOverlay(JSON.parse(JSON.stringify(targetState.logoOverlay || { enabled: false, path: '', url: '', name: '', position: 'top-right', scale: 15, opacity: 100 })));
    setMuteOriginal(Boolean(targetState.muteOriginal));
    setOriginalVolume(targetState.originalVolume !== undefined ? Number(targetState.originalVolume) : 1.0);
    setAudioFadeIn(Number(targetState.audioFadeIn) || 0);
    setAudioFadeOut(Number(targetState.audioFadeOut) || 0);
    setAudioVolume(targetState.audioVolume !== undefined ? Number(targetState.audioVolume) : 1.0);
    setAudioLoop(Boolean(targetState.audioLoop));
    setAutoDucking(Number(targetState.autoDucking) || 0);
    setEnhancement(targetState.enhancement || 'none');
    setVerticalAspect(Boolean(targetState.verticalAspect));
    setTransitions(JSON.parse(JSON.stringify(targetState.transitions || { fadeIn: 0, fadeOut: 0 })));
    setSubtitles(JSON.parse(JSON.stringify(targetState.subtitles || [])));
    setSubtitleStyle(JSON.parse(JSON.stringify(targetState.subtitleStyle || { color: '#FACC15', fontSize: 22, bold: true })));
    setSilences(JSON.parse(JSON.stringify(targetState.silences || [])));
    setCanUndo(historyIndexRef.current > 0);
    setCanRedo(historyIndexRef.current < historyRef.current.length - 1);
    setTimeout(() => { isUndoRedoAction.current = false; }, 100);
  };

  const undo = () => {
    if (undoDebounceRef.current && latestUndoStateRef.current) {
      clearTimeout(undoDebounceRef.current);
      undoDebounceRef.current = null;
      commitUndoState(latestUndoStateRef.current);
    }
    if (historyIndexRef.current > 0) {
      historyIndexRef.current -= 1;
      applyUndoSnapshot(historyRef.current[historyIndexRef.current]);
    }
  };

  const redo = () => {
    if (historyIndexRef.current < historyRef.current.length - 1) {
      historyIndexRef.current += 1;
      applyUndoSnapshot(historyRef.current[historyIndexRef.current]);
    }
  };

  // Automatically record undo snapshots for any state mutation across all panels
  useEffect(() => {
    if (isUndoRedoAction.current) return;
    if (historyRef.current.length === 0) {
      const initial = latestUndoStateRef.current;
      const cloned = JSON.parse(JSON.stringify(initial));
      historyRef.current = [cloned];
      historyIndexRef.current = 0;
      lastCommittedCoreRef.current = serializeUndoCore(cloned);
      setCanUndo(false);
      setCanRedo(false);
      return;
    }
    if (undoDebounceRef.current) clearTimeout(undoDebounceRef.current);
    undoDebounceRef.current = setTimeout(() => {
      undoDebounceRef.current = null;
      if (latestUndoStateRef.current) {
        commitUndoState(latestUndoStateRef.current);
      }
    }, 220);
    const handleTimelineResizeStart = (e) => {
    e.preventDefault();
    const startY = e.clientY;
    const origH = timelineHeight;
    const maxH = Math.max(320, Math.round(window.innerHeight * 0.65));

    const onMove = (ev) => {
      const delta = startY - ev.clientY;
      setTimelineHeight(Math.max(170, Math.min(maxH, origH + delta)));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return () => {
      if (undoDebounceRef.current) {
        clearTimeout(undoDebounceRef.current);
        undoDebounceRef.current = null;
      }
    };
  }, [
    tracks,
    clips,
    audioTracks,
    audioClips,
    audioTrack,
    targetAspect,
    customAspectSize,
    backgroundLayer,
    logoOverlay,
    muteOriginal,
    originalVolume,
    audioFadeIn,
    audioFadeOut,
    audioVolume,
    audioLoop,
    autoDucking,
    enhancement,
    verticalAspect,
    transitions,
    subtitles,
    subtitleStyle,
    silences
  ]);

  // ============================================================
  // PROJECT SNAPSHOT, AUTO-SAVE & RECOVERY
  // ============================================================
  const buildProjectSnapshot = () => ({
    videoUrl,
    videoPath,
    videoInfo,
    duration,
    mediaList,
    tracks,
    clips,
    selectedClipId,
    targetAspect,
    customAspectSize,
    backgroundLayer,
    logoOverlay,
    muteOriginal,
    originalVolume,
    audioFadeIn,
    audioFadeOut,
    audioTrack,
    audioTracks,
    audioClips,
    selectedAudioClipId,
    audioVolume,
    audioLoop,
    autoDucking,
    enhancement,
    verticalAspect,
    transitions,
    subtitles,
    subtitleStyle,
    silences,
    uiPrefs: { timelineHeight, sidebarWidth, zoomLevel, activeTab }
  });

  const applyProjectSnapshot = (data) => {
    if (!data || typeof data !== 'object') return;
    setVideoFile(null);
    setVideoUrl(data.videoUrl || '');
    setVideoPath(data.videoPath || '');
    setVideoInfo(data.videoInfo || null);
    setDuration(Number(data.duration) || 0);
    setCurrentTime(0);
    const isExternalMedia = (m) => m && !String(m.url || '').startsWith('/elements/') && !/(?:^|_)(Wallpaper_|Emoji_|Objeto_)/i.test(m.filename || m.name || '');
    let restoredMedia = Array.isArray(data.mediaList) ? data.mediaList.filter(isExternalMedia) : [];
    // Backward compatibility: if an older saved project had no mediaList, derive from its clips/audioClips
    if (restoredMedia.length === 0) {
      const seen = new Set();
      const derived = [];
      (Array.isArray(data.clips) ? data.clips : []).forEach((c) => {
        const key = c.videoUrl || c.videoPath;
        if (!key || seen.has(key)) return;
        const fake = { url: c.videoUrl, path: c.videoPath, name: c.videoName || 'Mídia', filename: c.videoName || '' };
        if (!isExternalMedia(fake) || c.layerRole === 'element' || c.shapeConfig) return;
        seen.add(key);
        derived.push({
          id: `media_rest_${derived.length}_${Date.now()}`,
          name: c.videoName || 'Mídia',
          path: c.videoPath,
          url: c.videoUrl,
          type: c.clipType === 'image' ? 'image' : 'video',
          duration: Math.max(0, (c.end || 0) - (c.start || 0))
        });
      });
      (Array.isArray(data.audioClips) ? data.audioClips : []).forEach((ac) => {
        const key = ac.url || ac.path;
        if (!key || seen.has(key)) return;
        seen.add(key);
        derived.push({
          id: `media_rest_a_${derived.length}_${Date.now()}`,
          name: ac.name || 'Áudio',
          path: ac.path,
          url: ac.url,
          type: 'audio',
          duration: ac.duration || Math.max(0, (ac.end || 0) - (ac.start || 0))
        });
      });
      restoredMedia = derived;
    }
    setMediaList(restoredMedia);
    setTracks(
      Array.isArray(data.tracks) && data.tracks.length > 0
        ? data.tracks
        : [{ id: 'track_1', name: 'Faixa 1', visible: true, muted: false, locked: false }]
    );
    setClips(Array.isArray(data.clips) ? data.clips : []);
    setSelectedClipId(data.selectedClipId || (Array.isArray(data.clips) && data.clips[0]?.id) || null);
    setTargetAspect(data.targetAspect || 'auto');
    if (data.customAspectSize && data.customAspectSize.width > 0 && data.customAspectSize.height > 0) {
      setCustomAspectSize({
        width: Number(data.customAspectSize.width),
        height: Number(data.customAspectSize.height)
      });
    }
    setBackgroundLayer(data.backgroundLayer || null);
    setLogoOverlay(
      data.logoOverlay || {
        enabled: false,
        path: '',
        url: '',
        name: '',
        position: 'top-right',
        scale: 15,
        opacity: 100
      }
    );
    setMuteOriginal(Boolean(data.muteOriginal));
    setOriginalVolume(data.originalVolume !== undefined ? Number(data.originalVolume) : 1.0);
    setAudioFadeIn(Number(data.audioFadeIn) || 0);
    setAudioFadeOut(Number(data.audioFadeOut) || 0);
    const loadedAudioTrack = data.audioTrack || null;
    let loadedAudioClips = Array.isArray(data.audioClips) ? data.audioClips : [];
    if (loadedAudioClips.length === 0 && loadedAudioTrack?.url) {
      const dur = loadedAudioTrack.duration || Number(data.duration) || 10;
      loadedAudioClips = [{
        id: `aclip_${Date.now()}`,
        name: loadedAudioTrack.name || 'Trilha Sonora',
        path: loadedAudioTrack.path,
        url: loadedAudioTrack.url,
        duration: dur,
        start: 0,
        end: dur,
        timelineStart: loadedAudioTrack.timelineStart || 0,
        volume: data.audioVolume !== undefined ? Number(data.audioVolume) : 1.0,
        speed: 1.0,
        fadeIn: 0,
        fadeOut: 0,
        muted: false
      }];
    }
    const loadedAudioTracks = Array.isArray(data.audioTracks) && data.audioTracks.length > 0
      ? data.audioTracks
      : [{ id: 'atrack_1', name: 'Áudio 1', muted: false, locked: false }];
    const normalizedAudioClips = loadedAudioClips.map(ac => ({ ...ac, audioTrackId: ac.audioTrackId || loadedAudioTracks[0].id }));
    const nextSelectedAudioId = data.selectedAudioClipId || normalizedAudioClips[0]?.id || null;
    const nextAudioVolume = data.audioVolume !== undefined ? Number(data.audioVolume) : 1.0;
    const nextAudioLoop = Boolean(data.audioLoop);
    const nextAutoDucking = Number(data.autoDucking) || 0;
    const nextEnhancement = data.enhancement || 'none';
    const nextVerticalAspect = Boolean(data.verticalAspect);
    const nextTransitions = data.transitions || { fadeIn: 0, fadeOut: 0 };
    const nextSubtitles = Array.isArray(data.subtitles) ? data.subtitles : [];
    const nextSubtitleStyle = data.subtitleStyle || { color: '#FACC15', fontSize: 22, bold: true };
    const nextSilences = Array.isArray(data.silences) ? data.silences : [];

    setAudioTracks(loadedAudioTracks);
    setAudioTrack(loadedAudioTrack);
    setAudioClips(normalizedAudioClips);
    setSelectedAudioClipId(nextSelectedAudioId);
    setAudioVolume(nextAudioVolume);
    setAudioLoop(nextAudioLoop);
    setAutoDucking(nextAutoDucking);
    setEnhancement(nextEnhancement);
    setVerticalAspect(nextVerticalAspect);
    setTransitions(nextTransitions);
    setSubtitles(nextSubtitles);
    setSubtitleStyle(nextSubtitleStyle);
    setSilences(nextSilences);
    if (data.uiPrefs && typeof data.uiPrefs === 'object') {
      if (data.uiPrefs.timelineHeight) setTimelineHeight(Number(data.uiPrefs.timelineHeight));
      if (data.uiPrefs.sidebarWidth) setSidebarWidth(Number(data.uiPrefs.sidebarWidth));
      if (data.uiPrefs.zoomLevel) setZoomLevel(Number(data.uiPrefs.zoomLevel));
      if (data.uiPrefs.activeTab) setActiveTab(data.uiPrefs.activeTab);
    }

    resetHistory({
      tracks: Array.isArray(data.tracks) && data.tracks.length > 0 ? data.tracks : [{ id: 'track_1', name: 'Faixa 1', visible: true, muted: false, locked: false }],
      clips: (Array.isArray(data.clips) ? data.clips : []).map((c) => {
        if (c && c.shapeConfig && !c.videoUrl) {
          try {
            return {
              ...c,
              videoUrl: renderElementToDataUrl({
                ...c.shapeConfig,
                fillColor2: c.shapeConfig.solidColor ? c.shapeConfig.fillColor : c.shapeConfig.fillColor2,
                opacity: (c.shapeConfig.opacity ?? 100) / 100
              })
            };
          } catch {}
        }
        return c;
      }),
      selectedClipId: data.selectedClipId || (Array.isArray(data.clips) && data.clips[0]?.id) || null,
      audioTracks: loadedAudioTracks,
      audioClips: normalizedAudioClips,
      audioTrack: loadedAudioTrack,
      selectedAudioClipId: nextSelectedAudioId,
      targetAspect: data.targetAspect || 'auto',
      backgroundLayer: data.backgroundLayer || null,
      logoOverlay: data.logoOverlay || { enabled: false, path: '', url: '', name: '', position: 'top-right', scale: 15, opacity: 100 },
      muteOriginal: Boolean(data.muteOriginal),
      originalVolume: data.originalVolume !== undefined ? Number(data.originalVolume) : 1.0,
      audioFadeIn: Number(data.audioFadeIn) || 0,
      audioFadeOut: Number(data.audioFadeOut) || 0,
      audioVolume: nextAudioVolume,
      audioLoop: nextAudioLoop,
      autoDucking: nextAutoDucking,
      enhancement: nextEnhancement,
      verticalAspect: nextVerticalAspect,
      transitions: nextTransitions,
      subtitles: nextSubtitles,
      subtitleStyle: nextSubtitleStyle,
      silences: nextSilences
    });
  };

  const handleSaveProject = async (nameToSave, existingId = null) => {
    const cleanName = String(nameToSave || '').trim() || 'Projeto sem título';
    setSaveStatus('saving');
    try {
      const res = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: existingId || (cleanName === projectName ? projectId : null),
          name: cleanName,
          data: buildProjectSnapshot()
        })
      });
      const json = await res.json();
      if (!res.ok) {
        setSaveStatus('idle');
        return { ok: false, error: json.error || 'Erro ao salvar' };
      }
      setProjectId(json.id);
      setProjectName(json.name);
      setSaveStatus('saved');
      return { ok: true, id: json.id, name: json.name };
    } catch (err) {
      setSaveStatus('idle');
      return { ok: false, error: 'Erro de conexão ao salvar.' };
    }
  };

  const handleLoadProject = (proj) => {
    if (!proj || !proj.data) return;
    setProjectId(proj.id || null);
    setProjectName(proj.name || 'Sem título');
    applyProjectSnapshot(proj.data);
    setSaveStatus('saved');
  };

  const handleNewProject = async () => {
    setProjectId(null);
    setProjectName('Sem título');
    applyProjectSnapshot({});
    setSaveStatus('idle');
    try {
      localStorage.removeItem('studiocut_autosave_v1');
      await fetch('/api/projects/autosave', { method: 'DELETE' });
    } catch (e) {
      // ignore
    }
  };

  // Restore auto-saved draft on initial mount (protects against F5 / crash)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let localDraft = null;
      try {
        const rawLocal = localStorage.getItem('studiocut_autosave_v1');
        if (rawLocal) localDraft = JSON.parse(rawLocal);
      } catch (e) {
        // ignore corrupted localStorage
      }

      let serverDraft = null;
      try {
        const res = await fetch('/api/projects/autosave');
        if (res.ok) {
          const json = await res.json();
          if (json && json.exists && json.data) {
            serverDraft = json;
          }
        }
      } catch (e) {
        // ignore network error
      }

      if (cancelled) return;

      let chosen = null;
      if (localDraft?.data && serverDraft?.data) {
        const localTime = new Date(localDraft.updatedAt || 0).getTime();
        const serverTime = new Date(serverDraft.updatedAt || 0).getTime();
        chosen = localTime >= serverTime ? localDraft : serverDraft;
      } else {
        chosen = serverDraft || localDraft;
      }

      const hasMeaningfulContent =
        chosen?.data &&
        ((Array.isArray(chosen.data.clips) && chosen.data.clips.length > 0) ||
          (Array.isArray(chosen.data.audioClips) && chosen.data.audioClips.length > 0) ||
          Boolean(chosen.data.audioTrack) ||
          Boolean(chosen.data.backgroundLayer));

      if (hasMeaningfulContent) {
        setProjectId(chosen.projectId || null);
        setProjectName(chosen.projectName || 'Sem título');
        applyProjectSnapshot(chosen.data);
        setSaveStatus('saved');
      } else {
        try {
          localStorage.removeItem('studiocut_autosave_v1');
        } catch (e) {}
      }

      hasRestoredRef.current = true;
    })();
    const handleTimelineResizeStart = (e) => {
    e.preventDefault();
    const startY = e.clientY;
    const origH = timelineHeight;
    const maxH = Math.max(320, Math.round(window.innerHeight * 0.65));

    const onMove = (ev) => {
      const delta = startY - ev.clientY;
      setTimelineHeight(Math.max(170, Math.min(maxH, origH + delta)));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return () => {
      cancelled = true;
    };
  }, []);

  // Debounced continuous auto-save (800ms) to localStorage + temp file on disk
  useEffect(() => {
    if (!hasRestoredRef.current) return;

    const snapshot = buildProjectSnapshot();
    const hasTimelineContent =
      snapshot.clips.length > 0 ||
      snapshot.audioClips.length > 0 ||
      Boolean(snapshot.audioTrack) ||
      Boolean(snapshot.backgroundLayer);

    if (!hasTimelineContent) {
      setSaveStatus('idle');
      return;
    }

    setSaveStatus('saving');
    const timer = setTimeout(async () => {
      const payload = {
        projectId,
        projectName,
        updatedAt: new Date().toISOString(),
        data: snapshot
      };
      try {
        localStorage.setItem('studiocut_autosave_v1', JSON.stringify(payload));
      } catch (e) {
        // ignore quota errors
      }
      try {
        await fetch('/api/projects/autosave', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        // Also persist to the named project file when editing an already-saved project
        if (projectId && projectName && projectName !== 'Sem título') {
          await fetch('/api/projects', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: projectId,
              name: projectName,
              data: snapshot
            })
          });
        }
        setSaveStatus('saved');
      } catch (e) {
        setSaveStatus('idle');
      }
    }, 800);

    const handleTimelineResizeStart = (e) => {
    e.preventDefault();
    const startY = e.clientY;
    const origH = timelineHeight;
    const maxH = Math.max(320, Math.round(window.innerHeight * 0.65));

    const onMove = (ev) => {
      const delta = startY - ev.clientY;
      setTimelineHeight(Math.max(170, Math.min(maxH, origH + delta)));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return () => clearTimeout(timer);
  }, [
    projectId,
    projectName,
    videoUrl,
    videoPath,
    videoInfo,
    duration,
    mediaList,
    tracks,
    clips,
    selectedClipId,
    targetAspect,
    customAspectSize,
    backgroundLayer,
    logoOverlay,
    muteOriginal,
    originalVolume,
    audioFadeIn,
    audioFadeOut,
    audioTrack,
    audioTracks,
    audioClips,
    selectedAudioClipId,
    audioVolume,
    audioLoop,
    autoDucking,
    enhancement,
    verticalAspect,
    transitions,
    subtitles,
    subtitleStyle,
    silences
  ]);

  // Keyboard shortcut listener for Ctrl+Z, Ctrl+Y / Ctrl+Shift+Z, and Ctrl+S
  useEffect(() => {
    const handleGlobalKeyDown = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z') && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if ((e.ctrlKey || e.metaKey) && ((e.key === 'y' || e.key === 'Y') || (e.shiftKey && (e.key === 'z' || e.key === 'Z')))) {
        e.preventDefault();
        redo();
      } else if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        if (projectId && projectName && projectName !== 'Sem título') {
          handleSaveProject(projectName, projectId);
        } else {
          setIsProjectsOpen(true);
        }
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    const handleTimelineResizeStart = (e) => {
    e.preventDefault();
    const startY = e.clientY;
    const origH = timelineHeight;
    const maxH = Math.max(320, Math.round(window.innerHeight * 0.65));

    const onMove = (ev) => {
      const delta = startY - ev.clientY;
      setTimelineHeight(Math.max(170, Math.min(maxH, origH + delta)));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [projectId, projectName]);

  // Calculate total timeline duration across ALL tracks (video, audio, text)
  useEffect(() => {
    const maxClipEnd = clips.length > 0
      ? Math.max(...clips.map(c => (c.timelineStart || 0) + ((c.end - c.start) / (c.speed || 1.0))))
      : 0;
    const maxAudioEnd = audioClips.length > 0
      ? Math.max(...audioClips.map(ac => {
          const aDur = Math.max(0.1, ((ac.end || ac.duration || 0) - (ac.start || 0)) / (ac.speed || 1.0));
          const handleTimelineResizeStart = (e) => {
    e.preventDefault();
    const startY = e.clientY;
    const origH = timelineHeight;
    const maxH = Math.max(320, Math.round(window.innerHeight * 0.65));

    const onMove = (ev) => {
      const delta = startY - ev.clientY;
      setTimelineHeight(Math.max(170, Math.min(maxH, origH + delta)));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (ac.timelineStart || 0) + aDur;
        }))
      : 0;
    const maxSubEnd = subtitles.length > 0
      ? Math.max(...subtitles.map(s => Number(s.end) || 0))
      : 0;
    const maxTotal = Math.max(0, maxClipEnd, maxAudioEnd, maxSubEnd);
    setDuration(maxTotal);
  }, [clips, audioClips, subtitles]);

  // Hardware & GPU info (auto-detected on startup)
  const [systemInfo, setSystemInfo] = useState({
    gpuName: 'NVIDIA GeForce RTX 4070 Laptop GPU',
    encoder: 'h264_nvenc',
    encoderType: 'nvenc',
    encoderLabel: 'NVIDIA NVENC',
    isHardwareAccelerated: true
  });

  // Load existing media and probe hardware on start
  useEffect(() => {
    fetch('/api/media')
      .then(res => res.json())
      .then(data => {
        if (data.success && data.media) {
          setAllLibraryMedia(data.media.filter(m => m && !String(m.url || '').startsWith('/elements/') && !/(?:^|_)(Wallpaper_|Emoji_|Objeto_)/i.test(m.filename || m.name || '')));
        }
      })
      .catch(err => console.error('Erro ao listar mídias:', err));

    fetch('/api/status')
      .then(res => res.json())
      .then(data => {
        if (data && data.gpuName) {
          setSystemInfo({
            gpuName: data.gpuName,
            encoder: data.encoder,
            encoderType: data.encoderType,
            encoderLabel: data.encoderLabel,
            isHardwareAccelerated: data.isHardwareAccelerated !== false
          });
        }
      })
      .catch(() => {});
  }, []);

  const handleImportForTrack = (trackId) => {
    importTargetTrackRef.current = trackId;
    fileInputRef.current?.click();
  };

  const handleImportForAudioTrack = (audioTrackId) => {
    importTargetAudioTrackRef.current = audioTrackId;
    audioFileInputRef.current?.click();
  };

  const handleAudioFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file || importProgress) {
      importTargetAudioTrackRef.current = null;
      return;
    }
    const targetAudioTrackId = importTargetAudioTrackRef.current || (audioTracks[0]?.id || 'atrack_1');
    importTargetAudioTrackRef.current = null;

    try {
      const data = await uploadMediaWithProgress(file, setImportProgress);
      if (data.success) {
        const dur = Math.max(0.5, data.info?.duration || 10);
        setMediaList(prev => {
          if (prev.some(m => m.url === data.url || m.path === data.path)) return prev;
          return [
            ...prev,
            {
              id: `media_${Date.now()}`,
              name: data.originalName,
              filename: data.filename,
              path: data.path,
              url: data.url,
              type: 'audio',
              duration: dur,
              width: 0,
              height: 0
            }
          ];
        });

        const newAudioId = `aclip_${Date.now()}`;
        const newAudioClip = {
          id: newAudioId,
          audioTrackId: targetAudioTrackId,
          name: data.originalName || file.name,
          path: data.path,
          url: data.url,
          duration: dur,
          start: 0,
          end: dur,
          timelineStart: Math.max(0, Number(currentTime) || 0),
          volume: 1.0,
          speed: 1.0,
          fadeIn: 0,
          fadeOut: 0,
          muted: false
        };
        setAudioClips(prev => [...prev, newAudioClip]);
        setSelectedAudioClipId(newAudioId);
        setActiveTab('audio');
      } else {
        showAlert('Erro no envio do áudio: ' + (data.error || 'Desconhecido'));
      }
    } catch (err) {
      showAlert('Erro ao importar áudio: ' + err.message);
    } finally {
      setImportProgress(null);
      if (e.target) e.target.value = '';
    }
  };

  const handleVideoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file || importProgress) {
      importTargetTrackRef.current = null;
      return;
    }
    const targetTrackId = importTargetTrackRef.current;
    importTargetTrackRef.current = null;

    try {
      const data = await uploadMediaWithProgress(file, setImportProgress);
      if (data.success) {
        const isImage = data.type === 'image';
        const dur = isImage ? 5 : (data.info?.duration || 5);

        // Add to project media pool (avoid duplicates in this project)
        setMediaList(prev => {
          if (prev.some(m => m.url === data.url || m.path === data.path)) {
            return prev;
          }
          return [
            ...prev,
            {
              id: `media_${Date.now()}`,
              name: data.originalName,
              filename: data.filename,
              path: data.path,
              url: data.url,
              type: isImage ? 'image' : 'video',
              duration: dur,
              width: data.info?.width || 0,
              height: data.info?.height || 0
            }
          ];
        });

        const newClipId = `clip_${Date.now()}`;
        const newClipObj = {
          id: newClipId,
          trackId: targetTrackId || 'track_1',
          clipType: isImage ? 'image' : 'video',
          start: 0,
          end: dur,
          timelineStart: targetTrackId && clips.length > 0 ? Math.max(0, Number(currentTime) || 0) : 0,
          videoUrl: data.url,
          videoPath: data.path,
          videoName: data.originalName,
          transitionToNext: 'none',
          speed: 1.0,
          scale: targetTrackId && clips.length > 0 ? 45 : 100,
          posX: 0,
          posY: 0,
          fadeIn: 0,
          fadeOut: 0,
          volume: 1.0,
          muted: false
        };

        if (targetTrackId && clips.length > 0) {
          setClips(prev => [...prev, newClipObj]);
          setSelectedClipId(newClipId);
          if (!videoUrl) {
            setVideoFile(file);
            setVideoUrl(data.url);
            setVideoPath(data.path);
            setVideoInfo(data.info);
            setDuration(dur);
          }
        } else {
          setVideoFile(file);
          setVideoUrl(data.url);
          setVideoPath(data.path);
          setVideoInfo(data.info);
          setDuration(dur);
          setClips([newClipObj]);
          setSelectedClipId(newClipId);
          setCurrentTime(0);
          setSubtitles([]);
          setSilences([]);
        }
        if (data.reused) {
          showAlert({
            title: 'Mídia Reutilizada',
            message: `O arquivo "${data.originalName}" já havia sido importado antes e foi carregado instantaneamente sem duplicar na pasta uploads.`,
            variant: 'success'
          });
        }
      } else {
        showAlert('Erro no envio do arquivo: ' + (data.error || 'Desconhecido'));
      }
    } catch (err) {
      showAlert('Erro ao importar vídeo: ' + err.message);
    } finally {
      setImportProgress(null);
      if (e.target) e.target.value = '';
    }
  };

  const applyFirstMediaAspect = (w, h) => {
    const width = Math.round(Number(w) || 0);
    const height = Math.round(Number(h) || 0);
    if (width <= 0 || height <= 0) return;
    setCustomAspectSize({ width, height });
    const ratio = width / height;
    if (Math.abs(ratio - 9 / 16) < 0.03) setTargetAspect('9:16');
    else if (Math.abs(ratio - 16 / 9) < 0.03) setTargetAspect('16:9');
    else if (Math.abs(ratio - 1.0) < 0.03) setTargetAspect('1:1');
    else if (Math.abs(ratio - 0.8) < 0.03) setTargetAspect('4:5');
    else setTargetAspect('custom');
  };

  // Shift clips on targetTrackId at/after insertAt only by the amount needed to avoid overlap
  const shiftClipsForInsertion = (prevClips, targetTrackId, insertAt, insertDur) => {
    const cleaned = prevClips.filter(c => c.end > 0);
    const afterClips = cleaned.filter(
      c => (c.trackId || 'track_1') === targetTrackId && (c.timelineStart || 0) >= insertAt - 0.05
    );
    if (afterClips.length === 0) return cleaned;
    const nextClipStart = Math.min(...afterClips.map(c => c.timelineStart || 0));
    const neededShift = Math.max(0, (insertAt + insertDur) - nextClipStart);
    if (neededShift <= 0.001) return cleaned;
    return cleaned.map(c => {
      if ((c.trackId || 'track_1') === targetTrackId && (c.timelineStart || 0) >= insertAt - 0.05) {
        return { ...c, timelineStart: (c.timelineStart || 0) + neededShift };
      }
      return c;
    });
  };

  // Add video or image from Media Pool at the playhead on the active/selected track
  const handleAddClipToTimeline = (mediaItem) => {
    const isProjectEmpty = !videoUrl || clips.length === 0 || (clips.length === 1 && clips[0].end === 0);
    const activeSelectedClip = clips.find(c => c.id === selectedClipId);
    const targetTrackId = activeSelectedClip
      ? (activeSelectedClip.trackId || 'track_1')
      : 'track_1';

    const isImage = mediaItem.type === 'image';
    const clipDur = isImage ? 5 : Math.max(0.5, Number(mediaItem.duration) || 5);
    let insertAt = isProjectEmpty ? 0 : Math.max(0, Number(currentTime) || 0);

    // Snap insertAt to nearest clip cut boundary if playhead is inside a clip on targetTrackId
    if (!isProjectEmpty) {
      const trackClips = clips.filter(c => (c.trackId || 'track_1') === targetTrackId && c.end > 0);
      const hit = trackClips.find(c => {
        const cs = c.timelineStart || 0;
        const ce = cs + ((c.end - c.start) / (c.speed || 1.0));
        return insertAt > cs + 0.02 && insertAt < ce - 0.02;
      });
      if (hit) {
        const cs = hit.timelineStart || 0;
        const ce = cs + ((hit.end - hit.start) / (hit.speed || 1.0));
        insertAt = (insertAt - cs) <= (ce - insertAt) ? cs : ce;
      }
    }

    const newClip = {
      id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      trackId: targetTrackId,
      clipType: isImage ? 'image' : 'video',
      start: 0,
      end: clipDur,
      timelineStart: insertAt,
      videoUrl: mediaItem.url,
      videoPath: mediaItem.path,
      videoName: mediaItem.name,
      transitionToNext: 'none',
      speed: 1.0,
      scale: 100,
      posX: 0,
      posY: 0,
      fadeIn: 0,
      fadeOut: 0,
      volume: 1.0,
      muted: isImage
    };

    setSelectedAudioClipId(null);
    setSelectedSubtitleId(null);

    if (isProjectEmpty) {
      setVideoFile({ name: mediaItem.name });
      setVideoUrl(mediaItem.url);
      setVideoPath(mediaItem.path);
      setVideoInfo({
        duration: clipDur,
        width: mediaItem.width || 0,
        height: mediaItem.height || 0
      });
      setDuration(clipDur);
      setClips([newClip]);
      setSelectedClipId(newClip.id);
      setCurrentTime(0);

      if (mediaItem.width > 0 && mediaItem.height > 0) {
        applyFirstMediaAspect(mediaItem.width, mediaItem.height);
      } else if (isImage && mediaItem.url) {
        const probeImg = new Image();
        probeImg.onload = () => {
          if (probeImg.naturalWidth > 0 && probeImg.naturalHeight > 0) {
            setVideoInfo(prev => ({ ...(prev || {}), width: probeImg.naturalWidth, height: probeImg.naturalHeight }));
            applyFirstMediaAspect(probeImg.naturalWidth, probeImg.naturalHeight);
          }
        };
        probeImg.src = mediaItem.url;
      }
    } else {
      setClips(prev => [
        ...shiftClipsForInsertion(prev, targetTrackId, insertAt, clipDur),
        newClip
      ]);
      setSelectedClipId(newClip.id);
      setSelectedClipIds([newClip.id]);
      setCurrentTime(insertAt + clipDur);
    }
  };

  const handleAddBatchToTimeline = (mediaItems = []) => {
    const visuals = mediaItems.filter(m => m && m.type !== 'audio');
    if (visuals.length === 0) return;

    const isProjectEmpty = !videoUrl || clips.length === 0 || (clips.length === 1 && clips[0].end === 0);
    const activeSelectedClip = clips.find(c => c.id === selectedClipId);
    const targetTrackId = activeSelectedClip ? (activeSelectedClip.trackId || 'track_1') : 'track_1';
    let startAt = isProjectEmpty ? 0 : Math.max(0, Number(currentTime) || 0);

    // Snap startAt to nearest clip cut boundary if playhead is inside a clip on targetTrackId
    if (!isProjectEmpty) {
      const trackClips = clips.filter(c => (c.trackId || 'track_1') === targetTrackId && c.end > 0);
      const hit = trackClips.find(c => {
        const cs = c.timelineStart || 0;
        const ce = cs + ((c.end - c.start) / (c.speed || 1.0));
        return startAt > cs + 0.02 && startAt < ce - 0.02;
      });
      if (hit) {
        const cs = hit.timelineStart || 0;
        const ce = cs + ((hit.end - hit.start) / (hit.speed || 1.0));
        startAt = (startAt - cs) <= (ce - startAt) ? cs : ce;
      }
    }

    let cursor = startAt;
    const batchClips = visuals.map((mediaItem, idx) => {
      const isImage = mediaItem.type === 'image';
      const clipDur = isImage ? 5 : Math.max(0.5, Number(mediaItem.duration) || 5);
      const itemStart = cursor;
      cursor += clipDur;
      return {
        id: `clip_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
        trackId: targetTrackId,
        clipType: isImage ? 'image' : 'video',
        start: 0,
        end: clipDur,
        timelineStart: itemStart,
        videoUrl: mediaItem.url,
        videoPath: mediaItem.path,
        videoName: mediaItem.name,
        transitionToNext: 'none',
        speed: 1.0,
        scale: 100,
        posX: 0,
        posY: 0,
        fadeIn: 0,
        fadeOut: 0,
        volume: 1.0,
        muted: isImage
      };
    });

    const totalBatchDur = cursor - startAt;
    setSelectedAudioClipId(null);
    setSelectedSubtitleId(null);

    if (isProjectEmpty) {
      const first = visuals[0];
      const firstDur = batchClips[0].end;
      setVideoFile({ name: first.name });
      setVideoUrl(first.url);
      setVideoPath(first.path);
      setVideoInfo({
        duration: firstDur,
        width: first.width || 0,
        height: first.height || 0
      });
      setDuration(totalBatchDur);
      setClips(batchClips);
      setSelectedClipId(batchClips[0].id);
      setSelectedClipIds([batchClips[0].id]);
      setCurrentTime(0);

      if (first.width > 0 && first.height > 0) {
        applyFirstMediaAspect(first.width, first.height);
      }
    } else {
      setClips(prev => [
        ...shiftClipsForInsertion(prev, targetTrackId, startAt, totalBatchDur),
        ...batchClips
      ]);
      setSelectedClipId(batchClips[0].id);
      setSelectedClipIds([batchClips[0].id]);
      setCurrentTime(startAt + totalBatchDur);
    }
  };

  const getProjectSpanDuration = () => {
    const clipEnds = clips.map(c => (c.timelineStart || 0) + ((c.end - c.start) / (c.speed || 1.0)));
    return Math.max(duration || 0, ...clipEnds, 10);
  };

  // Remix / Merge selected clips into a single unified MP4 clip on the timeline
  const handleRemixClips = async (clipIds = []) => {
    if (!Array.isArray(clipIds) || clipIds.length < 2 || isRemixing) return;
    const idSet = new Set(clipIds);
    const selected = clips
      .filter(c => idSet.has(c.id))
      .sort((a, b) => (a.timelineStart || 0) - (b.timelineStart || 0));
    if (selected.length < 2) return;

    const firstClip = selected[0];
    const lastClip = selected[selected.length - 1];
    const insertAt = firstClip.timelineStart || 0;
    const targetTrackId = firstClip.trackId || 'track_1';

    // Pack selected clips sequentially from 0 so the remixed video has no blank gaps
    let cursor = 0;
    const rebasedClips = selected.map(c => {
      const dur = Math.max(0.1, ((c.end || 5) - (c.start || 0)) / (c.speed || 1.0));
      const rebased = { ...c, timelineStart: Number(cursor.toFixed(3)), trackId: 'track_1' };
      cursor += dur;
      return rebased;
    });

    setIsRemixing(true);
    try {
      const resp = await fetch('/api/remix-clips', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clips: rebasedClips,
          aspectRatio,
          customAspectWidth,
          customAspectHeight,
          resolution: '1080p',
          name: `Remix_${selected.length}_trechos_${Date.now()}`
        })
      });
      const data = await resp.json();
      if (!resp.ok || !data?.success || !data?.media) {
        throw new Error(data?.error || 'Falha ao remixar trechos.');
      }

      const m = data.media;
      const newDur = Math.max(0.5, Number(m.duration) || cursor);
      const unifiedClip = {
        id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        trackId: targetTrackId,
        clipType: 'video',
        start: 0,
        end: newDur,
        timelineStart: insertAt,
        videoUrl: m.url,
        videoPath: m.path,
        videoName: m.name,
        transitionToNext: lastClip.transitionToNext || 'none',
        transitionDuration: lastClip.transitionDuration || 0.5,
        speed: 1.0,
        scale: 100,
        posX: 0,
        posY: 0,
        fadeIn: 0,
        fadeOut: 0,
        volume: 1.0,
        muted: false
      };

      setMediaList(prev => [m, ...prev]);
      setClips(prev => {
        const remaining = prev.filter(c => !idSet.has(c.id));
        const nextClips = [...remaining, unifiedClip];
        pushHistorySnapshot(nextClips, tracks, unifiedClip.id);
        return nextClips;
      });
      setSelectedClipId(unifiedClip.id);
      setSelectedClipIds([unifiedClip.id]);
      setCurrentTime(insertAt);
    } catch (err) {
      console.error('Erro ao remixar trechos:', err);
      showAlert(`Não foi possível remixar os trechos: ${err.message}`);
    } finally {
      setIsRemixing(false);
    }
  };

  const handleSetBackgroundLayer = (mediaItem) => {
    if (!mediaItem) {
      setBackgroundLayer(null);
      setClips(prev => prev.filter(c => c.layerRole !== 'background'));
      return;
    }

    const totalDur = getProjectSpanDuration();
    const bottomTrackId = tracks[0]?.id || 'track_1';
    const bottomHasNonBg = clips.some(c => (c.trackId || 'track_1') === bottomTrackId && c.layerRole !== 'background');

    let nextTracks = [...tracks];
    let shiftedClips = [...clips];

    if (bottomHasNonBg) {
      // Shift all existing tracks' clips up by +1 track so Faixa 1 is exclusive for the background
      const maxUsedIdx = clips.reduce((acc, c) => {
        const idx = nextTracks.findIndex(t => t.id === (c.trackId || 'track_1'));
        return Math.max(acc, idx >= 0 ? idx : 0);
      }, 0);

      while (nextTracks.length <= maxUsedIdx + 1) {
        nextTracks.push({
          id: `track_${Date.now()}_${nextTracks.length + 1}`,
          name: `Faixa ${nextTracks.length + 1}`,
          visible: true,
          muted: false,
          locked: false
        });
      }

      shiftedClips = clips.map(c => {
        const idx = nextTracks.findIndex(t => t.id === (c.trackId || 'track_1'));
        const targetTrack = nextTracks[(idx >= 0 ? idx : 0) + 1];
        return targetTrack ? { ...c, trackId: targetTrack.id } : c;
      });
    }

    const bgClip = {
      id: `bg_${Date.now()}`,
      trackId: nextTracks[0].id,
      videoPath: mediaItem.path,
      videoUrl: mediaItem.url,
      videoName: mediaItem.name || 'Fundo',
      clipType: mediaItem.type === 'video' ? 'video' : 'image',
      layerRole: 'background',
      start: 0,
      end: totalDur,
      maxDuration: Math.max(totalDur * 3, 600),
      timelineStart: 0,
      speed: 1.0,
      scale: 100,
      posX: 0,
      posY: 0,
      muted: true,
      transitionToNext: 'none'
    };

    const nextClips = [...shiftedClips, bgClip];
    setTracks(nextTracks);
    setClips(nextClips);
    setSelectedAudioClipId(null);
    setSelectedClipId(bgClip.id);
    setBackgroundLayer(null);
    pushHistorySnapshot(nextClips, nextTracks, bgClip.id);
    setActiveTab('transform');
  };

  const findAvailableAudioTrackId = (startTime, dur) => {
    const endTime = startTime + dur;
    for (const tr of audioTracks) {
      const overlaps = audioClips.some(ac => {
        if ((ac.audioTrackId || 'atrack_1') !== tr.id) return false;
        const aS = ac.timelineStart || 0;
        const aE = aS + ((ac.end - ac.start) / (ac.speed || 1));
        return startTime < aE - 0.05 && endTime > aS + 0.05;
      });
      if (!overlaps) return { trackId: tr.id, nextAudioTracks: audioTracks };
    }
    const newTrack = {
      id: `atrack_${Date.now()}`,
      name: `Áudio ${audioTracks.length + 1}`,
      muted: false,
      locked: false
    };
    return { trackId: newTrack.id, nextAudioTracks: [...audioTracks, newTrack] };
  };

  const handleSetAudioTrack = (mediaItem) => {
    const newId = `aclip_${Date.now()}`;
    const dur = mediaItem.duration || 10;
    const { trackId, nextAudioTracks } = findAvailableAudioTrackId(0, dur);
    if (nextAudioTracks !== audioTracks) {
      setAudioTracks(nextAudioTracks);
    }
    setAudioTrack({
      name: mediaItem.name,
      path: mediaItem.path,
      url: mediaItem.url,
      duration: dur,
      timelineStart: 0
    });
    setAudioClips(prev => [
      ...prev,
      {
        id: newId,
        audioTrackId: trackId,
        name: mediaItem.name,
        path: mediaItem.path,
        url: mediaItem.url,
        start: 0,
        end: dur,
        timelineStart: 0,
        speed: 1.0,
        volume: 1.0,
        fadeIn: 0,
        fadeOut: 0,
        muted: false
      }
    ]);
    setSelectedAudioClipId(newId);
    setActiveTab('audio');
  };

  const handleSetLogoOverlay = (mediaItem) => {
    const totalDur = getProjectSpanDuration();
    const newTrack = {
      id: `track_${Date.now()}`,
      name: `Faixa ${tracks.length + 1}`,
      visible: true,
      muted: false,
      locked: false
    };
    const logoClip = {
      id: `logo_${Date.now()}`,
      trackId: newTrack.id,
      videoPath: mediaItem.path,
      videoUrl: mediaItem.url,
      videoName: mediaItem.name || 'Logo',
      clipType: 'image',
      layerRole: 'logo',
      position: 'top-right',
      scale: 15,
      opacity: 100,
      start: 0,
      end: totalDur,
      maxDuration: Math.max(totalDur * 3, 600),
      timelineStart: 0,
      speed: 1.0,
      posX: 0,
      posY: 0,
      muted: true,
      transitionToNext: 'none'
    };
    const nextTracks = [...tracks, newTrack];
    const nextClips = [...clips, logoClip];
    setTracks(nextTracks);
    setClips(nextClips);
    setSelectedAudioClipId(null);
    setSelectedClipId(logoClip.id);
    setLogoOverlay(prev => ({ ...prev, enabled: false }));
    pushHistorySnapshot(nextClips, nextTracks, logoClip.id);
    setActiveTab('overlay');
  };

  const startRender = async (exportSettings) => {
    setIsRendering(true);
    setRenderedResult(null);
    setRenderProgress({ percent: 0 });

    try {
      const response = await fetch('/api/render', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          inputVideo: videoPath,
          clips,
          tracks,
          targetAspect,
          customAspectSize,
          backgroundLayer: backgroundLayer?.path ? backgroundLayer : null,
          logoOverlay: logoOverlay.enabled ? logoOverlay : null,
          muteOriginal,
          originalVolume,
          audioFadeIn,
          audioFadeOut,
          audioTrack: audioTrack?.path || null,
          audioTracks,
          audioClips,
          audioVolume,
          audioLoop,
          autoDucking,
          enhancement,
          verticalAspect,
          transitions,
          subtitles,
          subtitleStyle,
          resolution: exportSettings.resolution,
          useNvenc: exportSettings.useNvenc,
          format: exportSettings.format || 'mp4',
          filename: exportSettings.filename || '',
          totalDuration: duration
        })
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || `Erro HTTP ${response.status} ao iniciar renderização`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (!line.trim()) continue;
          const eventMatch = line.match(/^event:\s*(\w+)/m);
          const dataMatch = line.match(/^data:\s*(.+)$/m);

          if (eventMatch && dataMatch) {
            const event = eventMatch[1];
            const data = JSON.parse(dataMatch[1]);

            if (event === 'progress') {
              setRenderProgress(data);
            } else if (event === 'done') {
              setIsRendering(false);
              setRenderedResult(data);
            } else if (event === 'error') {
              setIsRendering(false);
              showAlert('Erro na renderização: ' + data.error);
            }
          }
        }
      }
    } catch (err) {
      setIsRendering(false);
      showAlert('Erro ao comunicar com o servidor de renderização: ' + err.message);
    } finally {
      setIsRendering(false);
    }
  };

  const handleStartAiEnhanceJob = async ({ clipId, inputPath, isImage, start, end, scale = 2, model, clipLabel }) => {
    if (bgAiJob) {
      showAlert('Já existe um processamento de IA em andamento. Aguarde a conclusão.');
      return;
    }
    setBgAiJob({
      type: 'enhance',
      clipId,
      title: `Restauração IA (${clipLabel || 'Trecho'})`,
      percent: 5,
      message: 'Iniciando motor de IA (Real-ESRGAN)...'
    });
    try {
      const response = await fetch('/api/enhance-ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inputPath, isImage, start, end, scale, model })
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
          let eventType = 'message';
          let dataStr = '';
          for (const line of lines) {
            if (line.startsWith('event: ')) eventType = line.slice(7).trim();
            else if (line.startsWith('data: ')) dataStr = line.slice(6).trim();
          }
          if (!dataStr) continue;
          const data = JSON.parse(dataStr);
          if (eventType === 'progress') {
            setBgAiJob(prev => prev ? { ...prev, percent: data.percent || 0, message: data.message || 'Processando...' } : prev);
          } else if (eventType === 'complete') {
            setClips(prev => prev.map(c => {
              if (c.id !== clipId) return c;
              if (isImage) {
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
            setBgAiJob(null);
            showAlert('Restauração por IA concluída! A pré-visualização já foi atualizada.');
          } else if (eventType === 'error') {
            setBgAiJob(null);
            showAlert('Erro na restauração por IA: ' + data.error);
          }
        }
      }
    } catch (err) {
      setBgAiJob(null);
      showAlert('Erro ao executar IA: ' + err.message);
    }
  };

  const handleStartAiEraseJob = async ({ clipId, videoPath: srcPath, regions, clipLabel }) => {
    if (bgAiJob) {
      showAlert('Já existe um processamento de IA em andamento. Aguarde a conclusão.');
      return;
    }
    setBgAiJob({
      type: 'erase',
      clipId,
      title: `IA Apagar Objeto (${clipLabel || 'Trecho'})`,
      percent: 4,
      message: 'Iniciando remoção neural por IA...'
    });
    try {
      const response = await fetch('/api/erase-object', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ videoPath: srcPath, regions, useNvenc: true })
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
            setBgAiJob(prev => prev ? { ...prev, percent: ev.percent || 0, message: ev.message || 'Processando...' } : prev);
          } else if (ev.type === 'error') {
            throw new Error(ev.error || 'Falha ao aplicar remoção.');
          } else if (ev.type === 'complete') {
            setClips(prev => prev.map(c => c.id === clipId ? {
              ...c,
              originalVideoUrl: c.originalVideoUrl || c.videoUrl,
              originalVideoPath: c.originalVideoPath || c.videoPath,
              videoUrl: ev.url,
              videoPath: ev.path,
              eraseRegions: []
            } : c));
            setSelectedEraseRegionId(null);
            setBgAiJob(null);
            showAlert('Remoção de objeto por IA concluída!');
          }
        }
      }
    } catch (err) {
      setBgAiJob(null);
      showAlert('Erro ao aplicar remoção por IA: ' + err.message);
    }
  };

  const handleSelectClip = (clipId, preserveMulti = false) => {
    setSelectedClipId(clipId);
    if (!preserveMulti) {
      setSelectedClipIds(clipId ? [clipId] : []);
    }
    if (!clipId) return;
    setSelectedSubtitleId(null);
    setSelectedAudioClipId(null);
    const target = clips.find(c => c.id === clipId);
    if (!target) return;
    if (target.layerRole === 'logo') {
      if (activeTab !== 'overlay') setActiveTab('overlay');
    } else if (target.layerRole === 'element' || target.shapeConfig || String(target.id || '').startsWith('elem_') || /^Objeto_/i.test(target.videoName || '')) {
      if (activeTab !== 'elements') setActiveTab('elements');
    } else if (!VIDEO_SUB_TABS.includes(activeTab)) {
      setActiveTab(lastVideoSubTabRef.current || 'transform');
    }
  };

  const handleSelectAudioClip = (audioId) => {
    setSelectedAudioClipId(audioId);
    if (audioId) {
      setSelectedSubtitleId(null);
      setSelectedEraseRegionId(null);
      setActiveTab('audio');
    }
  };

  const handleSelectSubtitle = (subId) => {
    setSelectedSubtitleId(subId);
    if (subId) {
      setSelectedAudioClipId(null);
      setSelectedEraseRegionId(null);
      setActiveTab('subtitles');
    }
  };

  const handleInsertElement = ({ url, path, name, scale = 35, shapeConfig = null }) => {
    const startAt = Math.max(0, Number(currentTime) || 0);
    const elemDur = 5;
    const isElementClip = (c) =>
      c.layerRole === 'element' || Boolean(c.shapeConfig) || String(c.id || '').startsWith('elem_');

    // 1. Reuse existing track that already holds objects (never create extra object tracks)
    let targetTrackId = tracks.find(t =>
      clips.some(c => (c.trackId || tracks[0]?.id) === t.id && isElementClip(c)) &&
      !clips.some(c => (c.trackId || tracks[0]?.id) === t.id && !isElementClip(c))
    )?.id || null;

    // 2. Otherwise reuse an empty upper track (above Faixa 1)
    if (!targetTrackId) {
      targetTrackId = tracks.slice(1).find(t =>
        !clips.some(c => (c.trackId || tracks[0]?.id) === t.id)
      )?.id || null;
    }

    // 3. Otherwise create a single dedicated upper track for objects
    if (!targetTrackId) {
      const newTrackId = `track_${Date.now()}`;
      setTracks(prev => [...prev, { id: newTrackId, name: `Faixa ${prev.length + 1} (Objetos)`, visible: true, muted: false, locked: false }]);
      targetTrackId = newTrackId;
    }

    // Avoid overlapping existing objects on the same track
    let finalStart = startAt;
    const sameTrackClips = clips
      .filter(c => (c.trackId || tracks[0]?.id) === targetTrackId)
      .map(c => {
        const cs = c.timelineStart !== undefined ? c.timelineStart : (c.start || 0);
        const cd = Math.max(0.1, ((c.end || 5) - (c.start || 0)) / (c.speed || 1));
        return { start: cs, end: cs + cd };
      })
      .sort((a, b) => a.start - b.start);

    for (const seg of sameTrackClips) {
      if (finalStart < seg.end - 0.05 && finalStart + elemDur > seg.start + 0.05) {
        finalStart = seg.end;
      }
    }

    const newClipId = `elem_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    const newClip = {
      id: newClipId,
      trackId: targetTrackId,
      layerRole: 'element',
      clipType: 'image',
      start: 0,
      end: elemDur,
      timelineStart: finalStart,
      videoUrl: url,
      videoPath: path,
      videoName: name,
      transitionToNext: 'none',
      speed: 1.0,
      scale,
      posX: 0,
      posY: 0,
      fadeIn: 0,
      fadeOut: 0,
      volume: 1.0,
      muted: true,
      ...(shapeConfig ? { shapeConfig } : {})
    };
    setClips(prev => [...prev, newClip]);
    setSelectedAudioClipId(null);
    setSelectedSubtitleId(null);
    setSelectedClipId(newClipId);
    setSelectedClipIds([newClipId]);
    setActiveTab('elements');
    if (!videoUrl) {
      setVideoUrl(url);
      setVideoPath(path);
    }
  };

  const VIDEO_SUB_TABS = ['transform', 'animations', 'trim', 'speed', 'enhance', 'eraser'];
  const FX_SUB_TABS = ['transitions', 'elements', 'overlay'];

  const tabs = [
    { id: 'media', label: 'Mídias', icon: FolderPlus, highlight: true, match: ['media'] },
    { id: 'transform', label: 'Vídeo / Foto', icon: ZoomIn, match: VIDEO_SUB_TABS },
    { id: 'audio', label: 'Áudio', icon: Volume2, match: ['audio'] },
    { id: 'subtitles', label: 'Texto', icon: Subtitles, match: ['subtitles'] },
    { id: 'transitions', label: 'Camadas & FX', icon: Layers, match: FX_SUB_TABS }
  ];

  const handleTimelineResizeStart = (e) => {
    e.preventDefault();
    const startY = e.clientY;
    const origH = timelineHeight;
    const maxH = Math.max(320, Math.round(window.innerHeight * 0.65));

    const onMove = (ev) => {
      const delta = startY - ev.clientY;
      setTimelineHeight(Math.max(170, Math.min(maxH, origH + delta)));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <div className="flex flex-col h-screen w-screen bg-[#0d0f17] text-slate-100 overflow-hidden select-none">
      {/* Top Header */}
      <Header
        onUploadClick={() => fileInputRef.current?.click()}
        onExportClick={() => setIsExportOpen(true)}
        hasVideo={!!videoUrl || clips.length > 0}
        hasAudioOnly={!(!!videoUrl || clips.length > 0) && (audioClips.length > 0 || !!audioTrack)}
        isRendering={isRendering}
        undo={undo}
        redo={redo}
        canUndo={canUndo}
        canRedo={canRedo}
        systemInfo={systemInfo}
        projectName={projectName}
        saveStatus={saveStatus}
        onSaveClick={() => {
          if (projectId && projectName && projectName !== 'Sem título') {
            handleSaveProject(projectName, projectId);
          } else {
            setIsProjectsOpen(true);
          }
        }}
        onProjectsClick={() => setIsProjectsOpen(true)}
        isImporting={!!importProgress}
      />

      <input
        type="file"
        ref={fileInputRef}
        accept="video/*,image/*"
        className="hidden"
        onChange={handleVideoUpload}
      />
      <input
        type="file"
        ref={audioFileInputRef}
        accept="audio/*,.mp3,.wav,.aac,.m4a,.ogg"
        className="hidden"
        onChange={handleAudioFileUpload}
      />

      {/* Main Body */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left: Video Player with Auto Aspect Ratio & Logo */}
        <Player
          videoUrl={videoUrl}
          currentTime={currentTime}
          setCurrentTime={setCurrentTime}
          duration={duration}
          subtitles={subtitles}
          setSubtitles={setSubtitles}
          selectedSubtitleId={selectedSubtitleId}
          setSelectedSubtitleId={handleSelectSubtitle}
          subtitleStyle={subtitleStyle}
          setSubtitleStyle={setSubtitleStyle}
          muteOriginal={muteOriginal}
          enhancement={enhancement}
          targetAspect={targetAspect}
          setTargetAspect={setTargetAspect}
          customAspectSize={customAspectSize}
          setCustomAspectSize={setCustomAspectSize}
          videoInfo={videoInfo}
          videoRef={videoRef}
          clips={clips}
          setClips={setClips}
          selectedClipId={selectedClipId}
          setSelectedClipId={handleSelectClip}
          tracks={tracks}
          logoOverlay={logoOverlay}
          backgroundLayer={backgroundLayer}
          audioClips={audioClips}
          audioTracks={audioTracks}
          audioTrack={audioTrack}
          audioVolume={audioVolume}
          autoDucking={autoDucking}
          setSelectedAudioClipId={handleSelectAudioClip}
          transitions={transitions}
          activeTab={activeTab}
          selectedEraseRegionId={selectedEraseRegionId}
          setSelectedEraseRegionId={setSelectedEraseRegionId}
        />

        {/* Resizable Horizontal Divider for Right Sidebar */}
        <div
          onPointerDown={(e) => {
            e.preventDefault();
            const startX = e.clientX;
            const origW = sidebarWidth;
            const onMove = (ev) => {
              const delta = startX - ev.clientX;
              const maxW = Math.min(720, Math.max(360, window.innerWidth - 360));
              setSidebarWidth(Math.max(320, Math.min(maxW, origW + delta)));
            };
            const onUp = () => {
              window.removeEventListener('pointermove', onMove);
              window.removeEventListener('pointerup', onUp);
            };
            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', onUp);
          }}
          className="w-1.5 cursor-col-resize bg-slate-900 hover:bg-indigo-500/70 border-l border-slate-800 transition-colors shrink-0 flex items-center justify-center group"
          title="Arraste para ajustar a largura do painel"
        >
          <div className="w-0.5 h-8 rounded-full bg-slate-700 group-hover:bg-indigo-300 transition-colors" />
        </div>

        {/* Right Sidebar: Tools & Tabs */}
        <div
          style={{ width: `${sidebarWidth}px` }}
          className="bg-[#121522] flex flex-col z-10 shrink-0 min-w-[320px] max-w-[720px]"
        >
          {/* Navigation Tabs (CapCut-style 5 main categories) */}
          <div className="flex border-b border-slate-800 bg-[#0f121d]">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = tab.match ? tab.match.includes(activeTab) : activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => {
                    if (!isActive) {
                      if (tab.id === 'transform') setActiveTab(lastVideoSubTabRef.current || 'transform');
                      else if (tab.id === 'transitions') setActiveTab(lastFxSubTabRef.current || 'transitions');
                      else setActiveTab(tab.id);
                    }
                  }}
                  className={`flex-1 min-w-[60px] py-2.5 px-1 flex flex-col items-center justify-center gap-1 text-[10px] font-semibold transition border-b-2 cursor-pointer ${
                    isActive
                      ? 'border-indigo-500 text-indigo-400 bg-indigo-500/10'
                      : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-800/40'
                  }`}
                  title={tab.label}
                >
                  <Icon className={`w-3.5 h-3.5 shrink-0 ${tab.highlight ? 'text-cyan-400' : ''}`} />
                  <span className="truncate w-full text-center tracking-tight">{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Sub-Tabs for Vídeo / Foto */}
          {VIDEO_SUB_TABS.includes(activeTab) && (
            <ScrollableSubTabBar
              items={[
                { id: 'transform', label: 'Escala & Borda', icon: ZoomIn },
                { id: 'animations', label: 'Animações', icon: Wand2 },
                { id: 'trim', label: 'Corte', icon: Scissors },
                { id: 'speed', label: 'Velocidade', icon: Gauge },
                { id: 'enhance', label: 'Melhorar / IA', icon: Sparkles },
                { id: 'eraser', label: 'Apagar Objeto', icon: Eraser }
              ]}
              activeTab={activeTab}
              onSelect={setActiveTab}
            />
          )}

          {/* Sub-Tabs for Camadas & FX */}
          {FX_SUB_TABS.includes(activeTab) && (
            <ScrollableSubTabBar
              items={[
                { id: 'transitions', label: 'Transições', icon: Layers },
                { id: 'elements', label: 'Objetos', icon: Shapes },
                { id: 'overlay', label: 'Logo / Marca', icon: ImageIcon }
              ]}
              activeTab={activeTab}
              onSelect={setActiveTab}
            />
          )}

          {/* Tab Content Panels */}
          <div className="flex-1 p-4 overflow-y-auto">
            {activeTab === 'media' && (
              <MediaPanel
                mediaList={mediaList}
                setMediaList={setMediaList}
                allLibraryMedia={allLibraryMedia}
                setAllLibraryMedia={setAllLibraryMedia}
                onAddClipToTimeline={handleAddClipToTimeline}
                onAddBatchToTimeline={handleAddBatchToTimeline}
                onSetAudioTrack={handleSetAudioTrack}
                onSetLogoOverlay={handleSetLogoOverlay}
                onSetBackgroundLayer={handleSetBackgroundLayer}
                backgroundLayer={backgroundLayer}
                logoOverlay={logoOverlay}
                audioTrack={audioTrack}
                clips={clips}
              />
            )}

            {activeTab === 'elements' && (
              <ElementsPanel
                onInsertElement={handleInsertElement}
                onInsertWallpaper={handleSetBackgroundLayer}
                clips={clips}
                setClips={setClips}
                selectedClipId={selectedClipId}
                setSelectedClipId={setSelectedClipId}
              />
            )}

            {activeTab === 'trim' && (
              <TrimPanel
                clips={clips}
                setClips={setClips}
                selectedClipId={selectedClipId}
                setSelectedClipId={setSelectedClipId}
                duration={duration}
                currentTime={currentTime}
                videoPath={videoPath}
                silences={silences}
                setSilences={setSilences}
                setCurrentTime={setCurrentTime}
                videoRef={videoRef}
              />
            )}

            {activeTab === 'transform' && (
              <TransformPanel
                clips={clips}
                setClips={setClips}
                selectedClipId={selectedClipId}
                selectedClipIds={selectedClipIds}
                currentTime={currentTime}
                setCurrentTime={setCurrentTime}
                videoInfo={videoInfo}
                targetAspect={targetAspect}
                customAspectSize={customAspectSize}
                enhancement={enhancement}
                setEnhancement={setEnhancement}
              />
            )}

            {activeTab === 'animations' && (
              <AnimationsPanel
                clips={clips}
                setClips={setClips}
                selectedClipId={selectedClipId}
                selectedClipIds={selectedClipIds}
                duration={duration}
              />
            )}

            {activeTab === 'overlay' && (
              <OverlayPanel
                logoOverlay={logoOverlay}
                setLogoOverlay={setLogoOverlay}
                clips={clips}
                setClips={setClips}
                selectedClipId={selectedClipId}
                onAddLogoMedia={handleSetLogoOverlay}
              />
            )}

            {activeTab === 'speed' && (
              <SpeedPanel
                clips={clips}
                setClips={setClips}
                selectedClipId={selectedClipId}
                selectedClipIds={selectedClipIds}
                videoRef={videoRef}
              />
            )}

            {activeTab === 'audio' && (
              <AudioPanel
                muteOriginal={muteOriginal}
                setMuteOriginal={setMuteOriginal}
                originalVolume={originalVolume}
                setOriginalVolume={setOriginalVolume}
                audioFadeIn={audioFadeIn}
                setAudioFadeIn={setAudioFadeIn}
                audioFadeOut={audioFadeOut}
                setAudioFadeOut={setAudioFadeOut}
                audioTrack={audioTrack}
                setAudioTrack={setAudioTrack}
                audioTracks={audioTracks}
                setAudioTracks={setAudioTracks}
                audioClips={audioClips}
                setAudioClips={setAudioClips}
                selectedAudioClipId={selectedAudioClipId}
                setSelectedAudioClipId={setSelectedAudioClipId}
                currentTime={currentTime}
                setCurrentTime={setCurrentTime}
                audioVolume={audioVolume}
                setAudioVolume={setAudioVolume}
                audioLoop={audioLoop}
                setAudioLoop={setAudioLoop}
                autoDucking={autoDucking}
                setAutoDucking={setAutoDucking}
                videoPath={videoPath}
                clips={clips}
                setClips={setClips}
                selectedClipId={selectedClipId}
                selectedClipIds={selectedClipIds}
              />
            )}

            {activeTab === 'enhance' && (
              <EnhancePanel
                enhancement={enhancement}
                setEnhancement={setEnhancement}
                verticalAspect={verticalAspect}
                setVerticalAspect={setVerticalAspect}
                videoPath={videoPath}
                currentTime={currentTime}
                clips={clips}
                setClips={setClips}
                selectedClipId={selectedClipId}
                selectedClipIds={selectedClipIds}
                bgAiJob={bgAiJob}
                onStartAiEnhance={handleStartAiEnhanceJob}
              />
            )}

            {activeTab === 'eraser' && (
              <MagicEraserPanel
                clips={clips}
                selectedClipId={selectedClipId}
                onUpdateClip={(clipId, patch) => setClips(prev => prev.map(c => c.id === clipId ? { ...c, ...patch } : c))}
                selectedRegionId={selectedEraseRegionId}
                setSelectedRegionId={setSelectedEraseRegionId}
                currentTime={currentTime}
                bgAiJob={bgAiJob}
                onStartAiErase={handleStartAiEraseJob}
              />
            )}

            {activeTab === 'subtitles' && (
              <SubtitlesPanel
                subtitles={subtitles}
                setSubtitles={setSubtitles}
                selectedSubtitleId={selectedSubtitleId}
                setSelectedSubtitleId={setSelectedSubtitleId}
                subtitleStyle={subtitleStyle}
                setSubtitleStyle={setSubtitleStyle}
                videoPath={videoPath}
                clips={clips}
                selectedClipId={selectedClipId}
                audioClips={audioClips}
                selectedAudioClipId={selectedAudioClipId}
                currentTime={currentTime}
                setCurrentTime={setCurrentTime}
                videoRef={videoRef}
              />
            )}

            {activeTab === 'transitions' && (
              <TransitionsPanel
                transitions={transitions}
                setTransitions={setTransitions}
                duration={duration}
                clips={clips}
                setClips={setClips}
                selectedClipId={selectedClipId}
                selectedClipIds={selectedClipIds}
                setCurrentTime={setCurrentTime}
                videoRef={videoRef}
              />
            )}
          </div>
        </div>
      </div>

      {/* Resizable Divider between Top Area (Player/Inspector) and Bottom Timeline */}
      <div
        onPointerDown={handleTimelineResizeStart}
        className="h-2 cursor-ns-resize bg-[#0b0e17] hover:bg-indigo-600/35 border-t border-slate-800 flex items-center justify-center shrink-0 transition group select-none z-30"
        title="Arraste para cima ou para baixo para redimensionar a linha do tempo"
      >
        <div className="w-12 h-1 rounded-full bg-slate-700 group-hover:bg-indigo-400 transition" />
      </div>

      {/* Bottom Timeline with Smooth Scrubbing & Dynamic Multi-Layer Tracks */}
      <Timeline
        timelineHeight={timelineHeight}
        duration={duration}
        currentTime={currentTime}
        setCurrentTime={setCurrentTime}
        clips={clips}
        setClips={setClips}
        selectedClipId={selectedClipId}
        setSelectedClipId={handleSelectClip}
        selectedClipIds={selectedClipIds}
        setSelectedClipIds={setSelectedClipIds}
        tracks={tracks}
        setTracks={setTracks}
        subtitles={subtitles}
        setSubtitles={setSubtitles}
        selectedSubtitleId={selectedSubtitleId}
        setSelectedSubtitleId={handleSelectSubtitle}
        silences={silences}
        videoRef={videoRef}
        audioTrack={audioTrack}
        setAudioTrack={setAudioTrack}
        audioTracks={audioTracks}
        setAudioTracks={setAudioTracks}
        audioClips={audioClips}
        setAudioClips={setAudioClips}
        selectedAudioClipId={selectedAudioClipId}
        setSelectedAudioClipId={handleSelectAudioClip}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        selectedEraseRegionId={selectedEraseRegionId}
        onDeleteEraseRegion={(regionId) => {
          if (!selectedClipId || !regionId) return;
          setClips(prev => prev.map(c => {
            if (c.id !== selectedClipId) return c;
            const nextRegions = (c.eraseRegions || []).filter(r => r.id !== regionId);
            setSelectedEraseRegionId(nextRegions[0]?.id || null);
            return { ...c, eraseRegions: nextRegions };
          }));
        }}
        onImportToTrack={handleImportForTrack}
        onImportToAudioTrack={handleImportForAudioTrack}
        undo={undo}
        redo={redo}
        canUndo={canUndo}
        canRedo={canRedo}
        pushHistorySnapshot={pushHistorySnapshot}
        mediaList={mediaList}
        setMediaList={setMediaList}
        transitions={transitions}
        setTransitions={setTransitions}
        zoomLevel={zoomLevel}
        setZoomLevel={setZoomLevel}
        onRemixClips={handleRemixClips}
        isRemixing={isRemixing}
      />

      {isRemixing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
          <div className="bg-[#131826] border border-purple-500/50 rounded-2xl px-6 py-5 shadow-2xl flex items-center gap-4 text-slate-100">
            <div className="w-6 h-6 rounded-full border-2 border-purple-400 border-t-transparent animate-spin" />
            <div>
              <div className="text-sm font-bold text-purple-200">Remixando trechos selecionados...</div>
              <div className="text-xs text-slate-400">Unificando vídeo, transições e áudio em um único trecho.</div>
            </div>
          </div>
        </div>
      )}

      {/* Export Modal */}
      <ExportModal
        isOpen={isExportOpen}
        projectName={projectName}
        audioOnlyProject={!(!!videoUrl || clips.length > 0) && (audioClips.length > 0 || !!audioTrack)}
        onClose={() => {
          setIsExportOpen(false);
          if (!isRendering) setRenderedResult(null);
        }}
        onResetResult={() => setRenderedResult(null)}
        onStartRender={startRender}
        isRendering={isRendering}
        renderProgress={renderProgress}
        renderedResult={renderedResult}
        systemInfo={systemInfo}
      />

      {/* Project Save / Open / Recovery Modal */}
      <ProjectModal
        isOpen={isProjectsOpen}
        onClose={() => setIsProjectsOpen(false)}
        currentProjectName={projectName}
        currentProjectId={projectId}
        hasVideo={!!videoUrl || clips.length > 0}
        onSaveProject={handleSaveProject}
        onLoadProject={handleLoadProject}
        onNewProject={handleNewProject}
      />

      {/* Video Import & Hardware Transcode Progress Overlay */}
      {importProgress && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl p-6 space-y-4">
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400 shrink-0">
                {importProgress.stage === 'transcoding' ? (
                  <Cpu className="w-6 h-6 animate-pulse" />
                ) : (
                  <Loader2 className="w-6 h-6 animate-spin" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-bold text-white">
                  {importProgress.stage === 'transcoding'
                    ? 'Decodificando Vídeo pelo Hardware...'
                    : importProgress.stage === 'probing'
                      ? 'Analisando Codec & Formato...'
                      : 'Importando Vídeo...'}
                </h3>
                <p className="text-xs text-slate-400 truncate mt-0.5" title={importProgress.fileName}>
                  {importProgress.fileName}
                </p>
              </div>
              <span className="text-sm font-bold text-indigo-400 tabular-nums shrink-0">
                {importProgress.percent || 0}%
              </span>
            </div>

            <div className="w-full h-2.5 bg-slate-800 rounded-full overflow-hidden border border-slate-700/60">
              <div
                className="h-full bg-gradient-to-r from-indigo-500 via-cyan-400 to-emerald-400 transition-all duration-300"
                style={{ width: `${Math.max(4, importProgress.percent || 0)}%` }}
              />
            </div>

            <div className="bg-slate-950/70 border border-slate-800 rounded-xl px-3.5 py-2.5 space-y-1">
              <p className="text-xs font-medium text-slate-200">
                {importProgress.message || 'Preparando arquivo para reprodução no editor...'}
              </p>
              <p className="text-[11px] text-slate-400">
                {importProgress.stage === 'transcoding'
                  ? 'Este vídeo usa um codec não nativo do navegador. Estamos convertendo via aceleração de hardware para garantir reprodução fluida na timeline.'
                  : 'Aguarde um instante — o vídeo abrirá no player automaticamente.'}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Global Background AI Job Progress Pill (persists across tab switches) */}
      {bgAiJob && (
        <div className="fixed bottom-4 left-4 z-50 w-80 bg-slate-900/95 border border-emerald-500/50 rounded-2xl shadow-2xl p-3.5 backdrop-blur-md space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Loader2 className="w-4 h-4 text-emerald-400 animate-spin shrink-0" />
              <span className="text-xs font-bold text-white truncate">{bgAiJob.title}</span>
            </div>
            <span className="text-xs font-mono font-bold text-emerald-300 shrink-0">{bgAiJob.percent || 0}%</span>
          </div>
          <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden border border-slate-700/70">
            <div
              className="h-full bg-gradient-to-r from-emerald-500 via-cyan-400 to-indigo-500 transition-all duration-300"
              style={{ width: `${Math.max(4, bgAiJob.percent || 0)}%` }}
            />
          </div>
          <p className="text-[10px] text-slate-300 truncate">{bgAiJob.message}</p>
        </div>
      )}

      {/* Lightweight OTA App Update Banner */}
      {appUpdateInfo?.updateAvailable && !dismissUpdateBanner && (
        <div className="fixed bottom-4 right-4 z-50 max-w-sm bg-slate-900/95 border border-cyan-500/40 rounded-2xl shadow-2xl p-4 backdrop-blur-md space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-cyan-300">Nova atualização disponível!</p>
              <p className="text-[11px] text-slate-300 mt-0.5">
                {updateStatusMsg ||
                  `Versão mais recente pronta para baixar (${appUpdateInfo.patchSizeBytes ? (appUpdateInfo.patchSizeBytes / (1024 * 1024)).toFixed(1) + ' MB' : 'atualização leve'}).`}
              </p>
            </div>
            {!isUpdatingApp && (
              <button
                type="button"
                onClick={() => setDismissUpdateBanner(true)}
                className="text-slate-400 hover:text-white text-xs px-1 cursor-pointer"
                title="Fechar"
              >
                ✕
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleApplyAppUpdate}
              disabled={isUpdatingApp}
              className="flex-1 py-1.5 px-3 rounded-lg bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer transition"
            >
              {isUpdatingApp ? 'Atualizando...' : 'Atualizar Agora'}
            </button>
            {!isUpdatingApp && (
              <button
                type="button"
                onClick={() => setDismissUpdateBanner(true)}
                className="py-1.5 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs cursor-pointer"
              >
                Depois
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
