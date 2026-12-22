import React, { useRef, useState, useEffect } from 'react';
import { getTopTransitions } from '../utils/transitionsCatalog.js';
import { formatHMS, formatTimecode } from '../utils/timeFormat.js';
import {
  Scissors,
  Trash2,
  RotateCcw,
  Plus,
  Layers,
  Sparkles,
  ArrowRightLeft,
  Image as ImageIcon,
  Film,
  Music,
  ShieldCheck,
  X,
  Eye,
  EyeOff,
  Volume2,
  VolumeX,
  Lock,
  Unlock,
  ArrowUp,
  ArrowDown,
  Move,
  Undo2,
  Redo2,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Type,
  Copy,
  RefreshCw,
  Clipboard,
  Upload,
  Magnet
} from 'lucide-react';
import { useDialog } from './DialogProvider.jsx';
import { TRANSITIONS_CATALOG } from '../utils/transitionsCatalog.js';
import { extractWaveformPeaks } from '../utils/waveformHelper.js';
import { evaluateKeyframes } from '../utils/keyframeHelper.js';

function AudioClipWaveform({ url, start = 0, end = 0, duration = 0, volume = 1, volumeKeyframes = [], fadeIn = 0, fadeOut = 0, speed = 1, variant = 'audio' }) {
  const [peaks, setPeaks] = useState([]);

  useEffect(() => {
    let active = true;
    if (!url) return;
    const reqBuckets = variant === 'audio' ? 600 : 180;
    extractWaveformPeaks(url, reqBuckets).then((p) => {
      if (active && Array.isArray(p)) setPeaks(p);
    });
    return () => { active = false; };
  }, [url, variant]);

  const totalDur = duration > 0 ? duration : Math.max(end, 1);
  const clipSourceDur = Math.max(0.05, (end > 0 ? end : totalDur) - start);
  const clipTimelineDur = clipSourceDur / (speed || 1);

  const startIdx = peaks.length > 0 ? Math.max(0, Math.floor((start / totalDur) * peaks.length)) : 0;
  const endIdx = peaks.length > 0 ? Math.min(peaks.length, Math.max(startIdx + 1, Math.ceil(((end > 0 ? end : totalDur) / totalDur) * peaks.length))) : 0;
  const visiblePeaks = peaks.slice(startIdx, endIdx);

  const volY = Math.max(6, Math.min(94, 100 - (Math.min(2, Math.max(0, volume)) / 2) * 100));
  const fadeInPct = Math.min(50, (fadeIn / Math.max(0.1, clipTimelineDur)) * 100);
  const fadeOutPct = Math.min(50, (fadeOut / Math.max(0.1, clipTimelineDur)) * 100);

  return (
    <svg
      viewBox="0 0 1000 100"
      preserveAspectRatio="none"
      className="absolute inset-0 w-full h-full pointer-events-none opacity-85"
    >
      {/* Waveform bars */}
      {visiblePeaks.length > 0 && visiblePeaks.map((amp, i) => {
        const barW = 1000 / visiblePeaks.length;
        const x = i * barW;
        const barLocalTime = (i / Math.max(1, visiblePeaks.length - 1)) * clipTimelineDur;
        const barVol = volumeKeyframes.length > 0
          ? evaluateKeyframes(volumeKeyframes, barLocalTime, volume)
          : volume;
        const visualVol = barVol <= 0.01 ? 0.08 : Math.min(1.6, Math.max(0.28, Math.sqrt(barVol)));
        const scaledAmp = Math.min(1, amp * visualVol);
        const maxH = variant === 'video' ? 52 : 88;
        const h = Math.max(4, scaledAmp * maxH);
        const y = 100 - h;
        return (
          <rect
            key={i}
            x={x}
            y={y}
            width={Math.max(2, barW * 0.7)}
            height={h}
            rx={1}
            fill={variant === 'video' ? 'rgba(56, 189, 248, 0.35)' : 'rgba(52, 211, 153, 0.55)'}
          />
        );
      })}

      {/* Fade-in shaded triangle */}
      {variant === 'audio' && fadeInPct > 0.5 && (
        <polygon
          points={`0,100 0,0 ${fadeInPct * 10},0`}
          fill="rgba(15, 23, 42, 0.65)"
        />
      )}

      {/* Fade-out shaded triangle */}
      {variant === 'audio' && fadeOutPct > 0.5 && (
        <polygon
          points={`${1000 - fadeOutPct * 10},0 1000,0 1000,100`}
          fill="rgba(15, 23, 42, 0.65)"
        />
      )}

      {/* Volume horizontal indicator line */}
      {variant === 'audio' && (
        <line
          x1="0"
          y1={volY}
          x2="1000"
          y2={volY}
          stroke="rgba(251, 191, 36, 0.85)"
          strokeWidth="2"
          strokeDasharray="6 4"
        />
      )}
    </svg>
  );
}

export default function Timeline({
  duration,
  currentTime,
  setCurrentTime,
  clips,
  setClips,
  selectedClipId,
  setSelectedClipId,
  selectedClipIds: propSelectedClipIds,
  setSelectedClipIds: propSetSelectedClipIds,
  tracks = [{ id: 'track_1', name: 'Faixa 1', visible: true, muted: false, locked: false }],
  setTracks = () => {},
  subtitles = [],
  setSubtitles = () => {},
  selectedSubtitleId = null,
  setSelectedSubtitleId = () => {},
  silences = [],
  videoRef,
  audioTrack = null,
  setAudioTrack = () => {},
  audioTracks = [{ id: 'atrack_1', name: 'Áudio 1', muted: false, locked: false }],
  setAudioTracks = () => {},
  audioClips = [],
  setAudioClips = () => {},
  selectedAudioClipId = null,
  setSelectedAudioClipId = () => {},
  activeTab = '',
  setActiveTab = () => {},
  selectedEraseRegionId = null,
  onDeleteEraseRegion = () => {},
  onImportToTrack = null,
  onImportToAudioTrack = null,
  undo = () => {},
  redo = () => {},
  canUndo = false,
  canRedo = false,
  pushHistorySnapshot = () => {},
  mediaList = [],
  setMediaList = () => {},
  timelineHeight = 288,
  transitions = { fadeIn: 0, fadeOut: 0 },
  setTransitions = () => {},
  zoomLevel: propZoomLevel,
  setZoomLevel: propSetZoomLevel,
  onRemixClips = null,
  isRemixing = false
}) {
  const containerRef = useRef(null);
  const { showAlert, showConfirm } = useDialog();
  const trackAreaRef = useRef(null);
  const leftHeadersRef = useRef(null);
  const isSyncingScrollRef = useRef(false);
  const timelineContentRef = useRef(null);
  const isDraggingScrubber = useRef(false);
  const isDraggingTrim = useRef(null); // { clipId, edge: 'left' | 'right' }
  const justFinishedMarqueeRef = useRef(false);

  // CapCut Zoom Level (0.5x to 25.0x, default 1.0x fit)
  const [localZoomLevel, setLocalZoomLevel] = useState(1.0);
  const zoomLevel = propZoomLevel !== undefined ? propZoomLevel : localZoomLevel;
  const setZoomLevel = propSetZoomLevel || setLocalZoomLevel;

  // Drag & Drop State for moving clips in time and across tracks
  const [dragClipState, setDragClipState] = useState(null); // { clipId, startX, startY, origStart, origTrackId, currentStart, currentTrackId, deltaY, clipDur }
  const [snapGuideTime, setSnapGuideTime] = useState(null);
  const [lockedViewDuration, setLockedViewDuration] = useState(null);
  const [transitionMenuClipId, setTransitionMenuClipId] = useState(null);
  const [transitionMenuPos, setTransitionMenuPos] = useState({ x: 0, y: 0 });
  const [localSelectedClipIds, setLocalSelectedClipIds] = useState([]);
  const selectedClipIds = propSelectedClipIds !== undefined ? propSelectedClipIds : localSelectedClipIds;
  const setSelectedClipIds = propSetSelectedClipIds || setLocalSelectedClipIds;
  const [multiDurationInput, setMultiDurationInput] = useState('3');
  const [marqueeBox, setMarqueeBox] = useState(null);
  const isResizingTransition = useRef(false);
  const [contextMenu, setContextMenu] = useState(null); // { x, y, clip }
  const [replaceTargetClip, setReplaceTargetClip] = useState(null);
  const [clipboardClips, setClipboardClips] = useState([]);
  const [isReplacingUpload, setIsReplacingUpload] = useState(false);
  const replaceFileInputRef = useRef(null);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKey = (ev) => { if (ev.key === 'Escape') setContextMenu(null); };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [contextMenu]);

  useEffect(() => {
    if (!transitionMenuClipId) return;
    const close = () => setTransitionMenuClipId(null);
    const onKey = (ev) => { if (ev.key === 'Escape') setTransitionMenuClipId(null); };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [transitionMenuClipId]);

  // Keep multi-selection array synced when a clip is inserted or selected externally
  useEffect(() => {
    if (!selectedClipId) {
      setSelectedClipIds([]);
    } else {
      setSelectedClipIds(prev => prev.includes(selectedClipId) ? prev : [selectedClipId]);
    }
  }, [selectedClipId]);

  // Compute layout: ensure each clip has a valid timelineStart
  const clipsWithTimeline = clips.map((c, i) => {
    const clipDur = Math.max(0.1, (c.end - c.start) / (c.speed || 1.0));
    let tStart = c.timelineStart;
    if (tStart === undefined) {
      const priorClipsOnTrack = clips.slice(0, i).filter(prev => (prev.trackId || 'track_1') === (c.trackId || 'track_1'));
      if (priorClipsOnTrack.length > 0) {
        const last = priorClipsOnTrack[priorClipsOnTrack.length - 1];
        const lastDur = (last.end - last.start) / (last.speed || 1.0);
        tStart = (last.timelineStart || 0) + lastDur;
      } else {
        tStart = 0;
      }
    }
    const tEnd = tStart + clipDur;
    return {
      ...c,
      clipDur,
      timelineStart: tStart,
      timelineEnd: tEnd,
      trackId: c.trackId || 'track_1'
    };
  });

  // Organize clips by track
  const tracksClipsMap = {};
  tracks.forEach(t => {
    tracksClipsMap[t.id] = [];
  });
  clipsWithTimeline.forEach(c => {
    if (!tracksClipsMap[c.trackId]) {
      tracksClipsMap[c.trackId] = [];
    }
    tracksClipsMap[c.trackId].push(c);
  });

  // Total project duration (including video, audio, and text tracks)
  const maxClipEnd = clipsWithTimeline.length > 0
    ? Math.max(...clipsWithTimeline.map(c => c.timelineEnd))
    : 0;
  const maxAudioEnd = audioClips.length > 0
    ? Math.max(...audioClips.map(ac => {
        const aDur = Math.max(0.1, ((ac.end || ac.duration || 0) - (ac.start || 0)) / (ac.speed || 1));
        return (ac.timelineStart || 0) + aDur;
      }))
    : 0;
  const maxSubEnd = subtitles.length > 0
    ? Math.max(...subtitles.map(s => Number(s.end) || 0))
    : 0;
  const contentDuration = Math.max(maxClipEnd, maxAudioEnd, maxSubEnd);
  // Real project duration (longest active track across video, audio, and text)
  const projectDuration = contentDuration;

  // Base visible horizon for timeline canvas at 100% zoom
  const MIN_TIMELINE_SPAN = 120; // 2 minutes minimum visible track canvas
  const baseTimelineDuration = Math.max(
    MIN_TIMELINE_SPAN,
    contentDuration > 0 ? contentDuration * 1.15 : MIN_TIMELINE_SPAN
  );
  // Zoom < 1.0 expands the visible time span on screen (e.g. 50% shows 2x more time, 10% shows 10x more time)
  const computedTimelineViewDuration = zoomLevel < 1.0
    ? baseTimelineDuration / Math.max(0.1, zoomLevel)
    : baseTimelineDuration;
  const timelineViewDuration = lockedViewDuration !== null ? lockedViewDuration : computedTimelineViewDuration;

  const selectedClip = clipsWithTimeline.find(c => c.id === selectedClipId) || null;

  const formatTime = (secs) => formatTimecode(secs, true);

  // Ultra-Smooth Scrubbing Engine
  const updateScrubTime = (clientX) => {
    const targetEl = timelineContentRef.current || trackAreaRef.current;
    if (!targetEl || timelineViewDuration <= 0) return;
    const rect = targetEl.getBoundingClientRect();
    const clickX = clientX - rect.left;
    const ratio = Math.max(0, Math.min(1, clickX / rect.width));
    const newTimelineTime = ratio * timelineViewDuration;

    // Clamp to project duration if clips exist, or allow scrubbing on canvas
    const clampedTime = projectDuration > 0
      ? Math.max(0, Math.min(projectDuration, newTimelineTime))
      : Math.max(0, Math.min(timelineViewDuration, newTimelineTime));

    setCurrentTime(clampedTime);

    // Sync HTML5 video element with active clip under needle, preferring the track the user is working on
    const preferredTrackId = selectedClip?.trackId || 'track_1';
    const active =
      clipsWithTimeline.find(c => (c.trackId || 'track_1') === preferredTrackId && clampedTime >= c.timelineStart && clampedTime <= c.timelineEnd) ||
      clipsWithTimeline.find(c => clampedTime >= c.timelineStart && clampedTime <= c.timelineEnd) ||
      clipsWithTimeline[0];
    if (active && videoRef?.current) {
      const localTime = active.start + (clampedTime - active.timelineStart) * (active.speed || 1.0);
      if (active.videoUrl && !videoRef.current.src.endsWith(active.videoUrl)) {
        videoRef.current.src = active.videoUrl;
      }
      videoRef.current.currentTime = Math.max(0, localTime);
    }
  };

  const handleAddAudioTrack = () => {
    const existingNums = audioTracks.map(t => {
      const m = String(t.name || '').match(/(\d+)/);
      return m ? parseInt(m[1], 10) : 0;
    });
    const nextNum = Math.max(audioTracks.length, ...existingNums, 0) + 1;
    const newTrack = {
      id: `atrack_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: `Áudio ${nextNum}`,
      muted: false,
      locked: false
    };
    setAudioTracks(prev => [...prev, newTrack]);
    return newTrack;
  };

  const toggleAudioTrackMute = (trackId) => {
    setAudioTracks(prev => prev.map(t => t.id === trackId ? { ...t, muted: !t.muted } : t));
  };

  const handleDeleteAudioTrack = async (trackId) => {
    if (audioTracks.length <= 1) {
      showAlert('Mantenha pelo menos 1 faixa de áudio.');
      return;
    }
    const targetTrack = audioTracks.find(t => t.id === trackId);
    if (!targetTrack) return;
    const fallbackTrackId = audioTracks[0]?.id;
    const clipsInTrack = audioClips.filter(ac => (ac.audioTrackId || fallbackTrackId) === trackId);
    if (clipsInTrack.length > 0) {
      const ok = await showConfirm(
        `Excluir a faixa "${targetTrack.name || 'Áudio'}" e os ${clipsInTrack.length} trecho(s) de áudio nela?`
      );
      if (!ok) return;
    }
    const nextTracks = audioTracks.filter(t => t.id !== trackId);
    const nextFallbackId = nextTracks[0]?.id || 'atrack_1';
    const nextAudioClips = audioClips
      .filter(ac => (ac.audioTrackId || fallbackTrackId) !== trackId)
      .map(ac => (ac.audioTrackId ? ac : { ...ac, audioTrackId: nextFallbackId }));
    setAudioTracks(nextTracks);
    setAudioClips(nextAudioClips);
    pushHistorySnapshot(clips, tracks, selectedClipId, {
      audioTracks: nextTracks,
      audioClips: nextAudioClips
    });
  };

  // Universal Magnetic Snap Points across all Video/Object clips, Subtitles, Audio clips & Playhead
  const getSnapPoints = (excludeId = null) => {
    const pts = [0, currentTime];
    clipsWithTimeline.forEach(c => {
      if (c.id === excludeId) return;
      pts.push(c.timelineStart, c.timelineEnd);
    });
    subtitles.forEach(s => {
      if (s.id === excludeId) return;
      pts.push(s.start || 0, s.end || 0);
    });
    audioClips.forEach(a => {
      if (a.id === excludeId) return;
      const aStart = a.timelineStart || 0;
      const aDur = Math.max(0.1, ((a.end || a.duration || 10) - (a.start || 0)) / (a.speed || 1));
      pts.push(aStart, aStart + aDur);
    });
    return pts;
  };

  // Drag horizontally (timelineStart) and vertically (between audioTracks) for audio clips
  const handleAudioClipDragStart = (e, ac) => {
    if (e.button !== 0 || isDraggingTrim.current) return;
    e.preventDefault();
    e.stopPropagation();
    setSelectedClipId(null);
    setSelectedSubtitleId(null);
    setSelectedAudioClipId(ac.id);
    setActiveTab('audio');

    const startX = e.clientX;
    const origStart = ac.timelineStart || 0;
    const origTrackId = ac.audioTrackId || audioTracks[0]?.id || 'atrack_1';
    let targetAudioTrackId = origTrackId;
    const contentEl = timelineContentRef.current || trackAreaRef.current;
    const rect = contentEl ? contentEl.getBoundingClientRect() : { width: 1000 };
    const pxPerSec = rect.width / timelineViewDuration;
    const snapThresholdSec = 10 / Math.max(1, pxPerSec);
    const acDur = Math.max(0.1, ((ac.end || ac.duration || 10) - (ac.start || 0)) / (ac.speed || 1));
    const snapTargets = getSnapPoints(ac.id);

    const onPointerMove = (moveEvent) => {
      const deltaSec = (moveEvent.clientX - startX) / pxPerSec;
      let nextStart = Math.max(0, origStart + deltaSec);
      let snapped = null;
      for (const target of snapTargets) {
        if (Math.abs(nextStart - target) < snapThresholdSec) {
          nextStart = target;
          snapped = target;
          break;
        } else if (Math.abs((nextStart + acDur) - target) < snapThresholdSec) {
          nextStart = Math.max(0, target - acDur);
          snapped = target;
          break;
        }
      }
      setSnapGuideTime(snapped);

      const audioRowEls = Array.from(document.querySelectorAll('[data-audio-track-id]'));
      targetAudioTrackId = origTrackId;
      for (const el of audioRowEls) {
        const r = el.getBoundingClientRect();
        if (moveEvent.clientY >= r.top && moveEvent.clientY <= r.bottom) {
          targetAudioTrackId = el.getAttribute('data-audio-track-id');
          break;
        }
      }
      if (audioRowEls.length > 0 && moveEvent.clientY > audioRowEls[audioRowEls.length - 1].getBoundingClientRect().bottom + 4) {
        targetAudioTrackId = '__new_audio_track__';
      }

      setAudioClips(prev => prev.map(item =>
        item.id === ac.id
          ? { ...item, timelineStart: nextStart, ...(targetAudioTrackId !== '__new_audio_track__' ? { audioTrackId: targetAudioTrackId } : {}) }
          : item
      ));
    };

    const onPointerUp = () => {
      setSnapGuideTime(null);
      if (targetAudioTrackId === '__new_audio_track__') {
        const created = handleAddAudioTrack();
        setAudioClips(prev => prev.map(item => item.id === ac.id ? { ...item, audioTrackId: created.id } : item));
      }
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  };

  // Trim left/right edges of an audio clip
  const handleAudioTrimStart = (e, ac, edge) => {
    e.preventDefault();
    e.stopPropagation();
    setSelectedClipId(null);
    setSelectedSubtitleId(null);
    setSelectedAudioClipId(ac.id);
    setActiveTab('audio');
    isDraggingTrim.current = { clipId: ac.id, edge };

    const startX = e.clientX;
    const origStart = ac.start || 0;
    const origEnd = ac.end || ac.duration || 10;
    const origTimelineStart = ac.timelineStart || 0;
    const mediaMatch = (mediaList || []).find(
      m => (ac.url && m.url === ac.url) || (ac.path && m.path === ac.path)
    );
    let maxDur = Math.max(Number(ac.duration) || 0, Number(mediaMatch?.duration) || 0);
    if (maxDur <= origEnd && (ac.url || ac.path)) {
      // Allow expanding freely while probing real audio duration in background
      maxDur = Infinity;
      const probe = new Audio();
      probe.preload = 'metadata';
      probe.onloadedmetadata = () => {
        if (Number.isFinite(probe.duration) && probe.duration > 0) {
          maxDur = probe.duration;
          setAudioClips(prev => prev.map(item =>
            item.id === ac.id ? { ...item, duration: probe.duration } : item
          ));
        }
      };
      probe.src = ac.url || ac.path;
    }
    const speed = ac.speed || 1;

    const contentEl = timelineContentRef.current || trackAreaRef.current;
    const rect = contentEl ? contentEl.getBoundingClientRect() : { width: 1000 };
    const pxPerSec = rect.width / timelineViewDuration;
    const snapThresholdSec = 10 / Math.max(1, pxPerSec);
    const snapTargets = getSnapPoints(ac.id);
    const scrollEl = trackAreaRef.current;
    const startScrollLeft = scrollEl ? scrollEl.scrollLeft : 0;
    setLockedViewDuration(timelineViewDuration);

    const onPointerMove = (moveEvent) => {
      if (scrollEl && scrollEl.scrollWidth > scrollEl.clientWidth) {
        const sRect = scrollEl.getBoundingClientRect();
        if (moveEvent.clientX < sRect.left + 40) scrollEl.scrollLeft = Math.max(0, scrollEl.scrollLeft - 18);
        else if (moveEvent.clientX > sRect.right - 40) scrollEl.scrollLeft += 18;
      }
      const scrollDelta = scrollEl ? (scrollEl.scrollLeft - startScrollLeft) : 0;
      const deltaTimelineSec = ((moveEvent.clientX - startX) + scrollDelta) / pxPerSec;
      const deltaSourceSec = deltaTimelineSec * speed;

      if (edge === 'left') {
        let nextTimelineStart = Math.max(0, origTimelineStart + deltaTimelineSec);
        let snapped = null;
        for (const t of snapTargets) {
          if (Math.abs(nextTimelineStart - t) <= snapThresholdSec) {
            nextTimelineStart = t;
            snapped = t;
            break;
          }
        }
        setSnapGuideTime(snapped);
        const snappedDeltaSource = (nextTimelineStart - origTimelineStart) * speed;
        const clampedStart = Math.max(0, Math.min(origEnd - 0.2 * speed, origStart + snappedDeltaSource));
        const actualDeltaTimeline = (clampedStart - origStart) / speed;
        const finalTimelineStart = Math.max(0, origTimelineStart + actualDeltaTimeline);
        setAudioClips(prev => prev.map(item => item.id === ac.id ? { ...item, start: clampedStart, timelineStart: finalTimelineStart } : item));
      } else {
        const origTimelineEnd = origTimelineStart + (origEnd - origStart) / speed;
        let nextTimelineEnd = Math.max(origTimelineStart + 0.2, origTimelineEnd + deltaTimelineSec);
        let snapped = null;
        for (const t of snapTargets) {
          if (Math.abs(nextTimelineEnd - t) <= snapThresholdSec) {
            nextTimelineEnd = t;
            snapped = t;
            break;
          }
        }
        setSnapGuideTime(snapped);
        const clampedEnd = Math.min(maxDur, Math.max(origStart + 0.2 * speed, origStart + (nextTimelineEnd - origTimelineStart) * speed));
        setAudioClips(prev => prev.map(item => item.id === ac.id ? { ...item, end: clampedEnd } : item));
      }
    };

    const onPointerUp = () => {
      isDraggingTrim.current = null;
      setSnapGuideTime(null);
      setLockedViewDuration(null);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  };

  // Scrub playhead ONLY when clicking/dragging the top Time Ruler
  const handlePointerDown = (e) => {
    if (e.button !== 0 || isDraggingTrim.current || dragClipState) return;
    e.stopPropagation();
    isDraggingScrubber.current = true;
    updateScrubTime(e.clientX);

    const onPointerMove = (moveEvent) => {
      if (isDraggingScrubber.current) {
        updateScrubTime(moveEvent.clientX);
      }
    };

    const onPointerUp = () => {
      isDraggingScrubber.current = false;
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  };

  // Marquee rectangle selection when dragging in empty track space (does NOT move playhead needle)
  const handleMarqueeStart = (e) => {
    if (e.button !== 0 || isDraggingTrim.current || dragClipState || isDraggingScrubber.current) return;
    const contentEl = timelineContentRef.current;
    if (!contentEl) return;

    const startX = e.clientX;
    const startY = e.clientY;
    const additive = e.ctrlKey || e.metaKey || e.shiftKey;
    const baseSelection = additive ? [...selectedClipIds] : [];
    let moved = false;

    const onPointerMove = (ev) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      moved = true;

      const selL = Math.min(startX, ev.clientX);
      const selR = Math.max(startX, ev.clientX);
      const selT = Math.min(startY, ev.clientY);
      const selB = Math.max(startY, ev.clientY);

      const cRect = contentEl.getBoundingClientRect();
      setMarqueeBox({
        left: selL - cRect.left,
        top: selT - cRect.top,
        width: Math.max(2, selR - selL),
        height: Math.max(2, selB - selT)
      });

      const hitIds = [];
      contentEl.querySelectorAll('[data-clip-id]').forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.left < selR && r.right > selL && r.top < selB && r.bottom > selT) {
          const cid = el.getAttribute('data-clip-id');
          if (cid) hitIds.push(cid);
        }
      });

      const merged = additive ? Array.from(new Set([...baseSelection, ...hitIds])) : hitIds;
      setSelectedClipIds(merged);
      if (merged.length > 0) {
        setSelectedAudioClipId(null);
        setSelectedSubtitleId(null);
        setSelectedClipId(merged[0], true);
      }
    };

    const onPointerUp = () => {
      setMarqueeBox(null);
      if (moved) {
        justFinishedMarqueeRef.current = true;
        setTimeout(() => { justFinishedMarqueeRef.current = false; }, 80);
      } else if (!additive) {
        setSelectedClipIds([]);
      }
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  };

  // Drag and Drop Engine for moving clips in time and across tracks (with auto-create new layer on drag up)
  const handleClipDragStart = (e, clip) => {
    if (e.button !== 0 || isDraggingTrim.current || isResizingTransition.current) return;
    if (e.altKey) {
      // Allow Alt+Drag anywhere (even starting over a clip) to draw a marquee selection box
      handleMarqueeStart(e);
      return;
    }
    e.stopPropagation();

    setSelectedAudioClipId(null);
    setSelectedSubtitleId(null);

    const contentEl = timelineContentRef.current || trackAreaRef.current;
    const rect = contentEl ? contentEl.getBoundingClientRect() : { left: 0, width: 1000 };
    const clickRatio = rect.width > 0 ? Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) : 0;
    const exactClickTime = Math.max(
      clip.timelineStart || 0,
      Math.min((clip.timelineStart || 0) + clip.clipDur, clickRatio * timelineViewDuration)
    );

    if (e.ctrlKey || e.metaKey) {
      setCurrentTime(Number(exactClickTime.toFixed(3)));
      setSelectedClipIds(prev => {
        const base = prev.length > 0 ? prev : (selectedClipId ? [selectedClipId] : []);
        const exists = base.includes(clip.id);
        const next = exists ? base.filter(id => id !== clip.id) : [...base, clip.id];
        setSelectedClipId(next[next.length - 1] || null, true);
        return next;
      });
      return;
    }

    if (e.shiftKey && selectedClipId) {
      setCurrentTime(Number(exactClickTime.toFixed(3)));
      const sameTrack = [...(tracksClipsMap[clip.trackId || 'track_1'] || [])]
        .sort((a, b) => (a.timelineStart || 0) - (b.timelineStart || 0));
      const idxA = sameTrack.findIndex(c => c.id === selectedClipId);
      const idxB = sameTrack.findIndex(c => c.id === clip.id);
      if (idxA >= 0 && idxB >= 0) {
        const [lo, hi] = [Math.min(idxA, idxB), Math.max(idxA, idxB)];
        const rangeIds = sameTrack.slice(lo, hi + 1).map(c => c.id);
        setSelectedClipIds(rangeIds);
        setSelectedClipId(clip.id, true);
        return;
      }
    }

    const isGroupDrag = selectedClipIds.length > 1 && selectedClipIds.includes(clip.id);
    const groupIds = isGroupDrag ? [...selectedClipIds] : [clip.id];
    if (!isGroupDrag) {
      setSelectedClipIds([clip.id]);
    }
    setSelectedClipId(clip.id, isGroupDrag);

    const startX = e.clientX;
    const startY = e.clientY;
    const origStart = clip.timelineStart || 0;
    const origTrackId = clip.trackId || 'track_1';
    const clipDur = clip.clipDur;
    const groupMinOrigStart = isGroupDrag
      ? Math.min(...clipsWithTimeline.filter(c => groupIds.includes(c.id)).map(c => c.timelineStart || 0))
      : origStart;
    let moved = false;

    const pxPerSec = rect.width / timelineViewDuration;
    const initialScrollLeft = trackAreaRef.current?.scrollLeft || 0;
    let lastClientX = startX;
    let lastClientY = startY;
    let isDraggingClip = true;
    let rafId = null;

    setDragClipState({
      clipId: clip.id,
      groupIds,
      startX,
      startY,
      origStart,
      origTrackId,
      currentStart: origStart,
      deltaSec: 0,
      currentTrackId: origTrackId,
      deltaY: 0,
      clipDur
    });

    const updateDragAt = (clientX, clientY) => {
      const currentScrollLeft = trackAreaRef.current?.scrollLeft || 0;
      const scrollDelta = currentScrollLeft - initialScrollLeft;
      const deltaX = (clientX - startX) + scrollDelta;
      const deltaY = clientY - startY;
      if (!moved && Math.hypot(deltaX, deltaY) >= 4) moved = true;
      const deltaSec = deltaX / pxPerSec;
      let rawStart = Math.max(0, origStart + deltaSec);

      // Detect which track row the cursor is hovering over
      let targetTrackId = origTrackId;
      const trackElements = Array.from(document.querySelectorAll('[data-track-id]'));

      if (trackElements.length > 0) {
        const topTrackRect = trackElements[0].getBoundingClientRect();
        // If cursor Y is above top track by more than 6px
        if (clientY < topTrackRect.top - 2) {
          targetTrackId = '__new_track_above__';
        } else {
          // Check if cursor is still within the original track's height with a 12px margin
          const origEl = trackElements.find(el => el.getAttribute('data-track-id') === origTrackId);
          if (origEl) {
            const origR = origEl.getBoundingClientRect();
            if (clientY >= origR.top - 8 && clientY <= origR.bottom + 8) {
              targetTrackId = origTrackId;
            } else {
              for (const el of trackElements) {
                const r = el.getBoundingClientRect();
                if (clientY >= r.top && clientY <= r.bottom) {
                  targetTrackId = el.getAttribute('data-track-id');
                  break;
                }
              }
            }
          } else {
            for (const el of trackElements) {
              const r = el.getBoundingClientRect();
              if (clientY >= r.top && clientY <= r.bottom) {
                targetTrackId = el.getAttribute('data-track-id');
                break;
              }
            }
          }
        }
      }

      // Snap points across all tracks (clips, subtitles, audio, needle)
      const snapPoints = getSnapPoints(clip.id);

      // Snap threshold: 12 pixels in seconds
      const snapThresholdSec = 12 / pxPerSec;
      let snapped = rawStart;
      let guide = null;

      // Check snap with other clips on this track
      for (const sp of snapPoints) {
        if (Math.abs(rawStart - sp) <= snapThresholdSec) {
          snapped = sp;
          guide = sp;
          break;
        } else if (Math.abs((rawStart + clipDur) - sp) <= snapThresholdSec) {
          snapped = sp - clipDur;
          guide = sp;
          break;
        }
      }
      setSnapGuideTime(guide);

      let clampedDelta = snapped - origStart;
      if (groupMinOrigStart + clampedDelta < 0) {
        clampedDelta = -groupMinOrigStart;
      }
      const finalStart = isGroupDrag ? (origStart + clampedDelta) : snapped;

      setDragClipState({
        clipId: clip.id,
        groupIds,
        startX,
        startY,
        origStart,
        origTrackId,
        currentStart: finalStart,
        deltaSec: clampedDelta,
        currentTrackId: targetTrackId,
        deltaY,
        clipDur
      });
    };

    const autoScrollLoop = () => {
      if (!isDraggingClip) return;
      const scroller = trackAreaRef.current;
      if (scroller) {
        const sRect = scroller.getBoundingClientRect();
        const edgeMargin = 65;
        let scrollStep = 0;
        if (lastClientX > sRect.right - edgeMargin) {
          const intensity = Math.min(1, (lastClientX - (sRect.right - edgeMargin)) / edgeMargin);
          scrollStep = Math.round(6 + intensity * 20);
        } else if (lastClientX < sRect.left + edgeMargin) {
          const intensity = Math.min(1, ((sRect.left + edgeMargin) - lastClientX) / edgeMargin);
          scrollStep = -Math.round(6 + intensity * 20);
        }
        if (scrollStep !== 0) {
          const prevScroll = scroller.scrollLeft;
          scroller.scrollLeft = Math.max(0, prevScroll + scrollStep);
          if (scroller.scrollLeft !== prevScroll) {
            moved = true;
            updateDragAt(lastClientX, lastClientY);
          }
        }
      }
      rafId = requestAnimationFrame(autoScrollLoop);
    };
    rafId = requestAnimationFrame(autoScrollLoop);

    const onPointerMove = (moveEvent) => {
      lastClientX = moveEvent.clientX;
      lastClientY = moveEvent.clientY;
      updateDragAt(lastClientX, lastClientY);
    };

    const onPointerUp = () => {
      isDraggingClip = false;
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      setSnapGuideTime(null);

      if (!moved) {
        setCurrentTime(Number(exactClickTime.toFixed(3)));
      }

      setDragClipState(latest => {
        if (!latest) return null;

        if (latest.currentTrackId === '__new_track_above__') {
          // CREATE NEW TRACK ABOVE AUTOMATICALLY!
          const newTrackId = `track_${Date.now()}`;
          let updatedTracks;
          setTracks(prev => {
            const newTrack = {
              id: newTrackId,
              name: `Faixa ${prev.length + 1}`,
              visible: true,
              muted: false,
              locked: false
            };
            updatedTracks = [...prev, newTrack];
            return updatedTracks;
          });
          setClips(prev => {
            const updatedClips = prev.map(c => {
              if (c.id === latest.clipId) {
                return {
                  ...c,
                  timelineStart: latest.currentStart,
                  trackId: newTrackId
                };
              }
              return c;
            });
            pushHistorySnapshot(updatedClips, updatedTracks || tracks, latest.clipId);
            return updatedClips;
          });
        } else if (latest.groupIds && latest.groupIds.length > 1) {
          // Move all selected clips together by deltaSec
          const groupSet = new Set(latest.groupIds);
          const shift = latest.deltaSec || 0;
          setClips(prev => {
            const updatedClips = prev.map(c => {
              if (!groupSet.has(c.id)) return c;
              const nextStart = Math.max(0, Number(((c.timelineStart || 0) + shift).toFixed(3)));
              return { ...c, timelineStart: nextStart };
            });
            pushHistorySnapshot(updatedClips, tracks, latest.clipId);
            return updatedClips;
          });
        } else {
          // Commit position to existing track, pushing overlapping clips forward (no overlap)
          setClips(prev => {
            const movedClip = prev.find(c => c.id === latest.clipId);
            if (!movedClip) return prev;
            const movedDur = Math.max(0.1, ((movedClip.end || 5) - (movedClip.start || 0)) / (movedClip.speed || 1.0));
            let targetStart = Math.max(0, latest.currentStart);
            const targetTrackId = latest.currentTrackId;

            const othersOnTrack = prev
              .filter(c => c.id !== latest.clipId && (c.trackId || 'track_1') === targetTrackId)
              .sort((a, b) => (a.timelineStart || 0) - (b.timelineStart || 0));

            // If dropped onto the right half of an existing clip, snap right after it; if left half, insert before it
            for (const oc of othersOnTrack) {
              const ocStart = oc.timelineStart || 0;
              const ocDur = Math.max(0.1, ((oc.end || 5) - (oc.start || 0)) / (oc.speed || 1.0));
              const ocEnd = ocStart + ocDur;
              if (targetStart > ocStart + 0.02 && targetStart < ocEnd - 0.02) {
                if (targetStart > ocStart + ocDur * 0.5) {
                  targetStart = ocEnd;
                } else {
                  targetStart = ocStart;
                }
                break;
              }
            }

            const movedEnd = targetStart + movedDur;
            const shiftedMap = new Map();
            let cascadeCursor = movedEnd;

            for (const oc of othersOnTrack) {
              const ocStart = oc.timelineStart || 0;
              const ocDur = Math.max(0.1, ((oc.end || 5) - (oc.start || 0)) / (oc.speed || 1.0));
              const ocEnd = ocStart + ocDur;
              if (ocEnd > targetStart + 0.02 && ocStart < movedEnd - 0.02) {
                const nextStart = Math.max(ocStart, cascadeCursor);
                shiftedMap.set(oc.id, Number(nextStart.toFixed(3)));
                cascadeCursor = nextStart + ocDur;
              } else if (ocStart >= targetStart - 0.02 && ocStart < cascadeCursor - 0.02) {
                shiftedMap.set(oc.id, Number(cascadeCursor.toFixed(3)));
                cascadeCursor = cascadeCursor + ocDur;
              }
            }

            const updatedClips = prev.map(c => {
              if (c.id === latest.clipId) {
                return {
                  ...c,
                  timelineStart: Number(targetStart.toFixed(3)),
                  trackId: targetTrackId
                };
              }
              if (shiftedMap.has(c.id)) {
                return {
                  ...c,
                  timelineStart: shiftedMap.get(c.id)
                };
              }
              return c;
            });
            pushHistorySnapshot(updatedClips, tracks, latest.clipId);
            return updatedClips;
          });
        }
        return null;
      });
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  };

  // Edge Trim Dragging: Left Edge (trim in) / Right Edge (trim out)
  const handleEdgeTrimPointerDown = (e, clip, edge) => {
    e.stopPropagation();
    if (e.button !== 0) return;

    const startX = e.clientX;
    const origStart = clip.start;
    const origEnd = clip.end;
    const origTimelineStart = clip.timelineStart || 0;
    const contentEl = timelineContentRef.current || trackAreaRef.current;
    const pxPerSec = (contentEl?.getBoundingClientRect().width || 1000) / timelineViewDuration;
    const snapThresholdSec = 10 / Math.max(1, pxPerSec);
    const snapTargets = getSnapPoints(clip.id);
    const speed = clip.speed || 1.0;
    const trackId = clip.trackId || 'track_1';
    const magnetic = isTrackMagnetic(trackId);
    const origTimelineEnd = origTimelineStart + (origEnd - origStart) / speed;
    const origSubsequentMap = new Map();
    if (magnetic) {
      clips.forEach(c => {
        if (c.id !== clip.id && (c.trackId || 'track_1') === trackId && (c.timelineStart || 0) >= origTimelineEnd - 0.05) {
          origSubsequentMap.set(c.id, c.timelineStart || 0);
        }
      });
    }

    isDraggingTrim.current = { clipId: clip.id, edge };
    const scrollEl = trackAreaRef.current;
    const startScrollLeft = scrollEl ? scrollEl.scrollLeft : 0;
    setLockedViewDuration(timelineViewDuration);

    const onPointerMove = (moveEvent) => {
      if (scrollEl && scrollEl.scrollWidth > scrollEl.clientWidth) {
        const sRect = scrollEl.getBoundingClientRect();
        if (moveEvent.clientX < sRect.left + 40) scrollEl.scrollLeft = Math.max(0, scrollEl.scrollLeft - 18);
        else if (moveEvent.clientX > sRect.right - 40) scrollEl.scrollLeft += 18;
      }
      const scrollDelta = scrollEl ? (scrollEl.scrollLeft - startScrollLeft) : 0;
      const deltaPx = (moveEvent.clientX - startX) + scrollDelta;
      const deltaTimelineSec = deltaPx / pxPerSec;

      if (edge === 'left') {
        let targetTimelineStart = Math.max(0, origTimelineStart + deltaTimelineSec);
        let snapped = null;
        for (const t of snapTargets) {
          if (Math.abs(targetTimelineStart - t) <= snapThresholdSec) {
            targetTimelineStart = t;
            snapped = t;
            break;
          }
        }
        setSnapGuideTime(snapped);
        const effectiveDeltaSec = (targetTimelineStart - origTimelineStart) * speed;
        const clampedNewStart = Math.max(0, Math.min(origEnd - 0.2, origStart + effectiveDeltaSec));
        const actualShift = (clampedNewStart - origStart) / speed;

        setClips(prev => prev.map(c => {
          if (c.id === clip.id) {
            return {
              ...c,
              start: clampedNewStart,
              timelineStart: magnetic ? origTimelineStart : Math.max(0, origTimelineStart + actualShift)
            };
          }
          if (magnetic && origSubsequentMap.has(c.id)) {
            return {
              ...c,
              timelineStart: Math.max(0, Number((origSubsequentMap.get(c.id) - actualShift).toFixed(3)))
            };
          }
          return c;
        }));
      } else {
        let targetTimelineEnd = Math.max(origTimelineStart + 0.2, origTimelineEnd + deltaTimelineSec);
        let snapped = null;
        for (const t of snapTargets) {
          if (Math.abs(targetTimelineEnd - t) <= snapThresholdSec) {
            targetTimelineEnd = t;
            snapped = t;
            break;
          }
        }
        setSnapGuideTime(snapped);
        const newEnd = Math.max(origStart + 0.2, origStart + (targetTimelineEnd - origTimelineStart) * speed);
        const newTimelineEnd = origTimelineStart + (newEnd - origStart) / speed;
        const deltaEnd = newTimelineEnd - origTimelineEnd;
        setClips(prev => prev.map(c => {
          if (c.id === clip.id) return { ...c, end: newEnd };
          if (magnetic && origSubsequentMap.has(c.id)) {
            return {
              ...c,
              timelineStart: Math.max(0, Number((origSubsequentMap.get(c.id) + deltaEnd).toFixed(3)))
            };
          }
          return c;
        }));
      }
    };

    const onPointerUp = () => {
      isDraggingTrim.current = null;
      setSnapGuideTime(null);
      setLockedViewDuration(null);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      pushHistorySnapshot(clips, tracks, clip.id);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  };

  // Split Clip at current needle (Scissors Action)
  const handleSplit = () => {
    if (projectDuration <= 0 && audioClips.length === 0) return;

    // -1. If a subtitle/text block is selected, split it at currentTime
    const selSub = subtitles.find(s => s.id === selectedSubtitleId);
    if (selSub) {
      const sStart = Number(selSub.start) || 0;
      const sEnd = Number(selSub.end) || sStart + 2;
      if (currentTime > sStart + 0.05 && currentTime < sEnd - 0.05) {
        const firstPart = { ...selSub, end: currentTime };
        const secondPart = {
          ...selSub,
          id: Date.now() + Math.floor(Math.random() * 1000),
          start: currentTime
        };
        setSubtitles(prev => {
          const idx = prev.findIndex(s => s.id === selSub.id);
          if (idx === -1) return prev;
          const next = [...prev];
          next.splice(idx, 1, firstPart, secondPart);
          return next;
        });
        setSelectedSubtitleId(secondPart.id);
      } else {
        showAlert('Posicione a agulha amarela dentro do bloco de texto selecionado para dividir.');
      }
      return;
    }

    // 0. If an audio clip is selected, split it (or warn if needle is outside it)
    const selAudio = audioClips.find(ac => ac.id === selectedAudioClipId);
    if (selAudio) {
      const aStart = selAudio.timelineStart || 0;
      const aSpeed = selAudio.speed || 1;
      const aDur = ((selAudio.end || selAudio.duration || 10) - (selAudio.start || 0)) / aSpeed;
      if (currentTime > aStart + 0.05 && currentTime < aStart + aDur - 0.05) {
        const splitOffset = (currentTime - aStart) * aSpeed;
        const splitPt = (selAudio.start || 0) + splitOffset;
        const firstPart = { ...selAudio, end: splitPt };
        const secondPart = {
          ...selAudio,
          id: `aclip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          start: splitPt,
          timelineStart: currentTime
        };
        setAudioClips(prev => {
          const idx = prev.findIndex(c => c.id === selAudio.id);
          if (idx === -1) return prev;
          const next = [...prev];
          next.splice(idx, 1, firstPart, secondPart);
          return next;
        });
        setSelectedAudioClipId(secondPart.id);
      } else {
        showAlert('Posicione a agulha amarela dentro do trecho de áudio selecionado para dividir.');
      }
      return;
    }

    if (projectDuration <= 0 || clips.length === 0) return;

    // 1. If user has selected a clip and needle is inside it, split that clip!
    let target = clipsWithTimeline.find(c =>
      c.id === selectedClipId &&
      currentTime > c.timelineStart + 0.05 &&
      currentTime < c.timelineEnd - 0.05
    );

    // 2. Otherwise, find the clip on the highest visible track under the needle
    if (!target) {
      const visibleTracks = tracks.filter(t => t.visible !== false);
      const reversedTracks = [...visibleTracks].reverse();
      for (const tr of reversedTracks) {
        target = clipsWithTimeline.find(c =>
          (c.trackId || 'track_1') === tr.id &&
          currentTime > c.timelineStart + 0.05 &&
          currentTime < c.timelineEnd - 0.05
        );
        if (target) break;
      }
    }

    if (!target) {
      showAlert('Posicione a agulha amarela dentro de um trecho para dividir com a tesoura.');
      return;
    }

    const originalClip = clips.find(c => c.id === target.id);
    if (!originalClip) return;

    const splitOffset = (currentTime - target.timelineStart) * (originalClip.speed || 1.0);
    const splitSourceTime = originalClip.start + splitOffset;

    const firstPart = {
      ...originalClip,
      end: splitSourceTime,
      timelineStart: target.timelineStart,
      transitionToNext: 'none'
    };

    const secondPart = {
      ...originalClip,
      id: `clip_${Date.now()}`,
      start: splitSourceTime,
      timelineStart: currentTime,
      transitionToNext: originalClip.transitionToNext
    };

    const targetIdx = clips.findIndex(c => c.id === originalClip.id);
    const newClips = [...clips];
    newClips.splice(targetIdx, 1, firstPart, secondPart);
    setClips(newClips);
    setSelectedClipId(secondPart.id);
    pushHistorySnapshot(newClips, tracks, secondPart.id);
  };

  // Trim Left: Discard everything to the left of the needle in selected clip (video, audio, text, or object)
  const handleTrimLeft = () => {
    if (selectedSubtitleId) {
      const selSub = subtitles.find(s => s.id === selectedSubtitleId);
      if (!selSub || currentTime <= (selSub.start || 0) || currentTime >= (selSub.end || 0) - 0.1) return;
      setSubtitles(prev => prev.map(s => s.id === selSub.id ? { ...s, start: currentTime } : s));
      return;
    }
    if (selectedAudioClipId) {
      const selAudio = audioClips.find(ac => ac.id === selectedAudioClipId);
      if (!selAudio) return;
      const aStart = selAudio.timelineStart || 0;
      const aSpeed = selAudio.speed || 1;
      const aEnd = selAudio.end || selAudio.duration || 10;
      const offset = (currentTime - aStart) * aSpeed;
      const newStart = (selAudio.start || 0) + offset;
      if (offset <= 0 || newStart >= aEnd - 0.1) return;
      const actualShift = offset / aSpeed;
      setAudioClips(prev => prev.map(ac => ac.id === selAudio.id ? {
        ...ac,
        start: newStart,
        timelineStart: aStart + actualShift
      } : ac));
      return;
    }
    if (!selectedClip) return;
    const offset = (currentTime - selectedClip.timelineStart) * (selectedClip.speed || 1.0);
    const newStart = selectedClip.start + offset;
    if (newStart >= selectedClip.end - 0.1 || newStart < 0) return;

    const actualShift = offset / (selectedClip.speed || 1.0);
    const updatedClips = clips.map(c => c.id === selectedClip.id ? {
      ...c,
      start: newStart,
      timelineStart: (c.timelineStart || 0) + actualShift
    } : c);
    setClips(updatedClips);
    pushHistorySnapshot(updatedClips, tracks, selectedClip.id);
  };

  // Trim Right: Discard everything to the right of the needle in selected clip (video, audio, text, or object)
  const handleTrimRight = () => {
    if (selectedSubtitleId) {
      const selSub = subtitles.find(s => s.id === selectedSubtitleId);
      if (!selSub || currentTime <= (selSub.start || 0) + 0.1 || currentTime >= (selSub.end || 0)) return;
      setSubtitles(prev => prev.map(s => s.id === selSub.id ? { ...s, end: currentTime } : s));
      return;
    }
    if (selectedAudioClipId) {
      const selAudio = audioClips.find(ac => ac.id === selectedAudioClipId);
      if (!selAudio) return;
      const aStart = selAudio.timelineStart || 0;
      const aSpeed = selAudio.speed || 1;
      const offset = (currentTime - aStart) * aSpeed;
      const newEnd = (selAudio.start || 0) + offset;
      if (newEnd <= (selAudio.start || 0) + 0.1) return;
      setAudioClips(prev => prev.map(ac => ac.id === selAudio.id ? { ...ac, end: newEnd } : ac));
      return;
    }
    if (!selectedClip) return;
    const offset = (currentTime - selectedClip.timelineStart) * (selectedClip.speed || 1.0);
    const newEnd = selectedClip.start + offset;
    if (newEnd <= selectedClip.start + 0.1) return;

    const updatedClips = clips.map(c => c.id === selectedClip.id ? { ...c, end: newEnd } : c);
    setClips(updatedClips);
    pushHistorySnapshot(updatedClips, tracks, selectedClip.id);
  };

  // Delete selected audio clip
  const handleDeleteSelectedAudio = async (audioId, skipConfirm = false) => {
    if (!audioId) return;
    const targetAudio = audioClips.find(ac => ac.id === audioId);
    if (!targetAudio) return;
    if (!skipConfirm) {
      const confirmed = await showConfirm(
        `Deseja realmente excluir o trecho de áudio "${targetAudio.name || 'Áudio'}"?`
      );
      if (!confirmed) return;
    }
    setAudioClips(prev => {
      const next = prev.filter(item => item.id !== audioId);
      if (next.length === 0) setAudioTrack(null);
      if (selectedAudioClipId === audioId) setSelectedAudioClipId(next[0]?.id || null);
      return next;
    });
  };

  // Delete selected subtitle/text block
  const handleDeleteSelectedSubtitle = async (subId, skipConfirm = false) => {
    if (!subId) return;
    const targetSub = subtitles.find(s => s.id === subId);
    if (!targetSub) return;
    if (!skipConfirm) {
      const confirmed = await showConfirm(
        `Deseja realmente excluir o texto "${targetSub.text || 'Legenda'}"?`
      );
      if (!confirmed) return;
    }
    setSubtitles(prev => {
      const next = prev.filter(s => s.id !== subId);
      if (selectedSubtitleId === subId) setSelectedSubtitleId(next[0]?.id || null);
      return next;
    });
  };

  // Add a text/subtitle block at the current playhead
  const handleAddTextAtCursor = () => {
    const start = Math.max(0, Number(currentTime) || 0);
    const newSub = {
      id: Date.now(),
      start,
      end: start + 4.0,
      text: 'Novo Texto'
    };
    setSubtitles(prev => [...prev, newSub].sort((a, b) => a.start - b.start));
    setSelectedClipId(null);
    setSelectedAudioClipId(null);
    setSelectedSubtitleId(newSub.id);
    setActiveTab('subtitles');
  };

  // Drag & Trim handlers for Subtitle/Text blocks
  const handleSubtitleDragStart = (e, sub) => {
    if (e.button !== 0 || isDraggingTrim.current) return;
    e.stopPropagation();

    setSelectedClipId(null);
    setSelectedAudioClipId(null);
    setSelectedSubtitleId(sub.id);

    const startX = e.clientX;
    const origStart = sub.start || 0;
    const subDur = Math.max(0.2, (sub.end || 0) - origStart);
    const contentEl = timelineContentRef.current || trackAreaRef.current;
    const rect = contentEl ? contentEl.getBoundingClientRect() : { width: 1000 };
    const pxPerSec = rect.width / timelineViewDuration;
    const snapThresholdSec = Math.min(0.6, 8 / Math.max(1, pxPerSec));
    const snapTargets = getSnapPoints(sub.id);

    const onPointerMove = (moveEvent) => {
      const deltaX = moveEvent.clientX - startX;
      let snappedStart = Math.max(0, origStart + deltaX / pxPerSec);
      let guide = null;
      for (const t of snapTargets) {
        if (Math.abs(snappedStart - t) <= snapThresholdSec) {
          snappedStart = t;
          guide = t;
          break;
        } else if (Math.abs((snappedStart + subDur) - t) <= snapThresholdSec) {
          snappedStart = Math.max(0, t - subDur);
          guide = t;
          break;
        }
      }
      setSnapGuideTime(guide);
      setSubtitles(prev =>
        prev.map(s => s.id === sub.id ? { ...s, start: snappedStart, end: snappedStart + subDur } : s)
      );
    };

    const onPointerUp = () => {
      setSnapGuideTime(null);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  };

  const handleSubtitleTrimStart = (e, sub, edge) => {
    e.stopPropagation();
    e.preventDefault();
    isDraggingTrim.current = { subId: sub.id, edge };
    setSelectedClipId(null);
    setSelectedAudioClipId(null);
    setSelectedSubtitleId(sub.id);

    const startX = e.clientX;
    const origStart = sub.start || 0;
    const origEnd = sub.end || origStart + 2.5;
    const contentEl = timelineContentRef.current || trackAreaRef.current;
    const rect = contentEl ? contentEl.getBoundingClientRect() : { width: 1000 };
    const pxPerSec = rect.width / timelineViewDuration;
    const snapThresholdSec = Math.min(0.6, 8 / Math.max(1, pxPerSec));
    const snapTargets = getSnapPoints(sub.id);
    const scrollEl = trackAreaRef.current;
    const startScrollLeft = scrollEl ? scrollEl.scrollLeft : 0;
    setLockedViewDuration(timelineViewDuration);

    const onPointerMove = (moveEvent) => {
      if (scrollEl && scrollEl.scrollWidth > scrollEl.clientWidth) {
        const sRect = scrollEl.getBoundingClientRect();
        if (moveEvent.clientX < sRect.left + 40) scrollEl.scrollLeft = Math.max(0, scrollEl.scrollLeft - 18);
        else if (moveEvent.clientX > sRect.right - 40) scrollEl.scrollLeft += 18;
      }
      const scrollDelta = scrollEl ? (scrollEl.scrollLeft - startScrollLeft) : 0;
      const deltaTime = ((moveEvent.clientX - startX) + scrollDelta) / pxPerSec;
      let guide = null;
      let nextVal = 0;
      if (edge === 'left') {
        nextVal = Math.max(0, Math.min(origEnd - 0.2, origStart + deltaTime));
        for (const t of snapTargets) {
          if (t <= origEnd - 0.5 && Math.abs(nextVal - t) <= snapThresholdSec) {
            nextVal = Math.min(origEnd - 0.2, t);
            guide = t;
            break;
          }
        }
      } else {
        nextVal = Math.max(origStart + 0.2, origEnd + deltaTime);
        for (const t of snapTargets) {
          if (t >= origStart + 0.5 && Math.abs(nextVal - t) <= snapThresholdSec) {
            nextVal = Math.max(origStart + 0.2, t);
            guide = t;
            break;
          }
        }
      }
      setSnapGuideTime(guide);
      setSubtitles(prev =>
        prev.map(s => {
          if (s.id !== sub.id) return s;
          return edge === 'left' ? { ...s, start: nextVal } : { ...s, end: nextVal };
        })
      );
    };

    const onPointerUp = () => {
      isDraggingTrim.current = null;
      setSnapGuideTime(null);
      setLockedViewDuration(null);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  };

  const isTrackMagnetic = (trackId) => {
    const tr = tracks.find(t => t.id === (trackId || 'track_1'));
    if (!tr) return (trackId || 'track_1') === 'track_1';
    return tr.id === 'track_1' ? tr.magnetic !== false : tr.magnetic === true;
  };

  const toggleTrackMagnetic = (trackId) => {
    setTracks(prev => prev.map(t => {
      if (t.id !== trackId) return t;
      const cur = t.id === 'track_1' ? t.magnetic !== false : t.magnetic === true;
      return { ...t, magnetic: !cur };
    }));
  };

  const removeClipsAndRipple = (allClips, idsToRemove) => {
    const idSet = new Set(idsToRemove);
    const removed = allClips.filter(c => idSet.has(c.id));
    let remaining = allClips.filter(c => !idSet.has(c.id));

    // Group removed clips by trackId for tracks that have Magnet (Auto-Ripple) enabled
    const byTrack = new Map();
    for (const rc of removed) {
      const isOverlayRole = rc.layerRole === 'element' || rc.layerRole === 'logo' || rc.shapeConfig || String(rc.id || '').startsWith('elem_');
      if (isOverlayRole) continue;
      const tid = rc.trackId || 'track_1';
      if (!isTrackMagnetic(tid)) continue;
      if (!byTrack.has(tid)) byTrack.set(tid, []);
      const dur = Math.max(0.05, ((rc.end || 5) - (rc.start || 0)) / (rc.speed || 1.0));
      byTrack.get(tid).push({ start: rc.timelineStart || 0, dur });
    }

    for (const [tid, intervals] of byTrack.entries()) {
      // Process from right to left so multiple deletions cascade cleanly
      intervals.sort((a, b) => b.start - a.start);
      for (const iv of intervals) {
        remaining = remaining.map(c => {
          if ((c.trackId || 'track_1') !== tid) return c;
          const cStart = c.timelineStart || 0;
          if (cStart >= iv.start - 0.02) {
            return { ...c, timelineStart: Math.max(0, Number((cStart - iv.dur).toFixed(3))) };
          }
          return c;
        });
      }
    }
    return remaining;
  };

  // Delete active selection (subtitle, audio clip or video/logo clip)
  const handleDeleteActiveSelection = async (skipConfirm = false) => {
    if (selectedSubtitleId) {
      await handleDeleteSelectedSubtitle(selectedSubtitleId, skipConfirm);
      return;
    }
    if (selectedAudioClipId) {
      await handleDeleteSelectedAudio(selectedAudioClipId, skipConfirm);
      return;
    }
    const targetIds = selectedClipIds.length > 0 ? selectedClipIds : (selectedClipId ? [selectedClipId] : []);
    if (targetIds.length === 0) return;
    const targetClip = clips.find(c => c.id === (selectedClipId || targetIds[0]));
    if (!targetClip) return;
    if (!skipConfirm) {
      const confirmed = await showConfirm(
        targetIds.length > 1
          ? `Deseja realmente excluir os ${targetIds.length} trechos selecionados?`
          : `Deseja realmente excluir o trecho "${targetClip?.videoName || 'Trecho'}"?`
      );
      if (!confirmed) return;
    }
    const newClips = removeClipsAndRipple(clips, targetIds);
    const nextSelectedId = newClips[0]?.id || null;
    setClips(newClips);
    setSelectedClipId(nextSelectedId);
    setSelectedClipIds(nextSelectedId ? [nextSelectedId] : []);
    pushHistorySnapshot(newClips, tracks, nextSelectedId);
  };

  // Delete selected clip
  const handleDeleteClip = async (idToDelete, skipConfirm = false) => {
    if (selectedAudioClipId && !idToDelete) {
      await handleDeleteSelectedAudio(selectedAudioClipId, skipConfirm);
      return;
    }
    const targetClip = clips.find(c => c.id === idToDelete);
    if (!targetClip) return;
    if (!skipConfirm) {
      const confirmed = await showConfirm(
        `Deseja realmente excluir o trecho "${targetClip?.videoName || 'Trecho'}"?`
      );
      if (!confirmed) return;
    }
    const newClips = removeClipsAndRipple(clips, [idToDelete]);
    const nextSelectedId = selectedClipId === idToDelete ? (newClips[0]?.id || null) : selectedClipId;
    setClips(newClips);
    if (selectedClipId === idToDelete) {
      setSelectedClipId(nextSelectedId);
    }
    pushHistorySnapshot(newClips, tracks, nextSelectedId);
  };

  // Reset to single full clip
  const handleReset = () => {
    if (clips.length > 0) {
      const first = clips[0];
      setClips([{
        ...first,
        start: 0,
        end: duration,
        timelineStart: 0,
        transitionToNext: 'none'
      }]);
      setSelectedClipId(first.id);
    }
  };

  // Toggle Transition for a clip
  const toggleTransition = (clipId, type) => {
    const targetClip = clipsWithTimeline.find(c => c.id === clipId);
    const trDur = targetClip?.transitionDuration ?? 0.5;
    setClips(prev => prev.map(c => c.id === clipId ? {
      ...c,
      transitionToNext: type,
      transitionDuration: c.transitionDuration ?? 0.5
    } : c));
    if (type !== 'none' && targetClip) {
      const clipStart = targetClip.timelineStart !== undefined ? targetClip.timelineStart : targetClip.start;
      const clipDur = (targetClip.end - targetClip.start) / (targetClip.speed || 1);
      const cutPoint = clipStart + clipDur;
      const halfTr = (Number(trDur) || 0.5) / 2;
      const startSec = Math.max(0, cutPoint - halfTr - 1.0);
      const endSec = duration > 0 ? Math.min(duration, cutPoint + halfTr + 1.0) : cutPoint + halfTr + 1.0;
      window.dispatchEvent(new CustomEvent('studiocut-preview-transition', {
        detail: { startSec, endSec, returnTimeSec: cutPoint }
      }));
    }
  };

  // Select all clips in the active track
  const handleSelectAllInTrack = (trackId) => {
    const tClips = [...(tracksClipsMap[trackId] || [])].sort((a, b) => (a.timelineStart || 0) - (b.timelineStart || 0));
    if (tClips.length === 0) return;
    setSelectedAudioClipId(null);
    setSelectedSubtitleId(null);
    setSelectedClipIds(tClips.map(c => c.id));
    setSelectedClipId(tClips[0].id, true);
  };

  // Close all blank gaps on a track by packing clips sequentially from 0
  const handleCloseGapsOnTrack = (targetTrackId) => {
    const tid = targetTrackId || selectedClip?.trackId || 'track_1';
    const trackClips = clips
      .filter(c => (c.trackId || 'track_1') === tid)
      .sort((a, b) => (a.timelineStart || 0) - (b.timelineStart || 0));
    if (trackClips.length === 0) return;

    let cursor = 0;
    const newStartMap = new Map();
    trackClips.forEach(c => {
      newStartMap.set(c.id, Number(cursor.toFixed(3)));
      const dur = Math.max(0.1, ((c.end || 5) - (c.start || 0)) / (c.speed || 1.0));
      cursor += dur;
    });

    setClips(prev => {
      const updated = prev.map(c =>
        newStartMap.has(c.id) ? { ...c, timelineStart: newStartMap.get(c.id) } : c
      );
      pushHistorySnapshot(updated, tracks, selectedClipId);
      return updated;
    });
  };

  // Apply uniform duration (in seconds) to all selected clips and re-pack sequential clips on each track
  const applyMultiClipDuration = (rawSec) => {
    const targetDur = Math.max(0.2, Math.min(3600, Number(rawSec) || 3));
    const activeIds = selectedClipIds.length > 0 ? selectedClipIds : (selectedClipId ? [selectedClipId] : []);
    if (activeIds.length === 0) return;
    const idSet = new Set(activeIds);

    pushHistorySnapshot(clips, tracks, selectedClipId, {
      subtitles,
      audioClips,
      selectedAudioClipId,
      selectedSubtitleId
    });

    setClips(prev => {
      // First update durations of selected clips
      const updated = prev.map(c => {
        if (!idSet.has(c.id)) return c;
        const speed = c.speed || 1.0;
        return {
          ...c,
          end: (c.start || 0) + targetDur * speed
        };
      });

      // Re-pack sequential clips on tracks that contain selected clips so there are no gaps/overlaps
      const affectedTracks = new Set(updated.filter(c => idSet.has(c.id)).map(c => c.trackId || 'track_1'));
      const resultMap = new Map(updated.map(c => [c.id, { ...c }]));

      affectedTracks.forEach(tId => {
        const trackItems = updated
          .filter(c => (c.trackId || 'track_1') === tId)
          .sort((a, b) => (a.timelineStart ?? a.start ?? 0) - (b.timelineStart ?? b.start ?? 0));

        let cursor = null;
        for (let i = 0; i < trackItems.length; i++) {
          const item = resultMap.get(trackItems[i].id);
          const origItem = prev.find(p => p.id === item.id);
          const dur = Math.max(0.1, (item.end - (item.start || 0)) / (item.speed || 1.0));
          const curStart = item.timelineStart ?? 0;

          if (i === 0) {
            cursor = curStart + dur;
          } else {
            const prevOrig = prev.find(p => p.id === trackItems[i - 1].id);
            const prevOrigEnd = (prevOrig?.timelineStart ?? 0) + Math.max(0.1, ((prevOrig?.end || 0) - (prevOrig?.start || 0)) / (prevOrig?.speed || 1.0));
            const wasSequential = Math.abs((origItem?.timelineStart ?? 0) - prevOrigEnd) < 0.08;
            if (wasSequential || idSet.has(item.id) || idSet.has(trackItems[i - 1].id)) {
              item.timelineStart = Number(cursor.toFixed(3));
              cursor = item.timelineStart + dur;
            } else {
              cursor = curStart + dur;
            }
          }
        }
      });

      return updated.map(c => resultMap.get(c.id) || c);
    });
  };

  // Drag left/right edge of a transition span directly on the timeline to resize transitionDuration
  const handleTransitionResizeStart = (e, clip, nextClip, edge) => {
    e.stopPropagation();
    e.preventDefault();
    isResizingTransition.current = true;

    const contentEl = timelineContentRef.current || trackAreaRef.current;
    const rect = contentEl ? contentEl.getBoundingClientRect() : { width: 1000 };
    const pxPerSec = rect.width / timelineViewDuration;
    const startX = e.clientX;
    const origDur = Number(clip.transitionDuration) || 0.5;
    const maxAllowed = Math.max(0.2, Math.min(clip.clipDur, nextClip ? nextClip.clipDur : clip.clipDur) * 0.85, 3.0);

    const onMove = (ev) => {
      const dx = ev.clientX - startX;
      // Dragging outward from center increases duration
      const sign = edge === 'right' ? 1 : -1;
      const deltaSec = (dx * sign * 2) / pxPerSec;
      const newDur = Math.max(0.1, Math.min(maxAllowed, Number((origDur + deltaSec).toFixed(2))));
      setClips(prev => prev.map(c => c.id === clip.id ? { ...c, transitionDuration: newDur } : c));
    };

    const onUp = () => {
      isResizingTransition.current = false;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Add new track on top
  const handleAddTrackAbove = (targetTrackId) => {
    const newIndex = tracks.length + 1;
    const newTrack = {
      id: `track_${Date.now()}`,
      name: `Faixa ${newIndex}`,
      visible: true,
      muted: false,
      locked: false
    };

    if (targetTrackId) {
      const idx = tracks.findIndex(t => t.id === targetTrackId);
      const updated = [...tracks];
      updated.splice(idx + 1, 0, newTrack);
      setTracks(updated);
    } else {
      setTracks(prev => [...prev, newTrack]);
    }
  };

  // Delete track
  const handleDeleteTrack = async (trackId) => {
    if (tracks.length <= 1) {
      showAlert('O projeto precisa ter pelo menos 1 faixa.');
      return;
    }
    const hasClips = clips.some(c => (c.trackId || 'track_1') === trackId);
    if (hasClips) {
      const confirmed = await showConfirm({
        title: 'Excluir Faixa',
        message: 'Esta faixa contém trechos de vídeo. Deseja realmente excluí-la e remover seus trechos?',
        confirmText: 'Excluir Faixa',
        cancelText: 'Cancelar',
        variant: 'danger'
      });
      if (!confirmed) return;
    }
    setTracks(prev => prev.filter(t => t.id !== trackId));
    setClips(prev => prev.filter(c => (c.trackId || 'track_1') !== trackId));
  };

  // Toggle Track Controls (Lock, Eye, Mute)
  const toggleTrackVisibility = (trackId) => {
    setTracks(prev => prev.map(t => t.id === trackId ? { ...t, visible: t.visible === false ? true : false } : t));
  };
  const toggleTrackMute = (trackId) => {
    setTracks(prev => prev.map(t => t.id === trackId ? { ...t, muted: !t.muted } : t));
  };
  const toggleTrackLock = (trackId) => {
    setTracks(prev => prev.map(t => t.id === trackId ? { ...t, locked: !t.locked } : t));
  };

  // Move clip up or down via buttons
  const handleMoveClipUp = (clip) => {
    const currentTrackIdx = tracks.findIndex(t => t.id === (clip.trackId || 'track_1'));
    if (currentTrackIdx === tracks.length - 1) {
      const newTrackId = `track_${Date.now()}`;
      const newTrack = {
        id: newTrackId,
        name: `Faixa ${tracks.length + 1}`,
        visible: true,
        muted: false,
        locked: false
      };
      const updatedTracks = [...tracks, newTrack];
      const updatedClips = clips.map(c => c.id === clip.id ? { ...c, trackId: newTrackId } : c);
      setTracks(updatedTracks);
      setClips(updatedClips);
      pushHistorySnapshot(updatedClips, updatedTracks, clip.id);
    } else {
      const nextTrack = tracks[currentTrackIdx + 1];
      const updatedClips = clips.map(c => c.id === clip.id ? { ...c, trackId: nextTrack.id } : c);
      setClips(updatedClips);
      pushHistorySnapshot(updatedClips, tracks, clip.id);
    }
  };

  const handleMoveClipDown = (clip) => {
    const currentTrackIdx = tracks.findIndex(t => t.id === (clip.trackId || 'track_1'));
    if (currentTrackIdx > 0) {
      const prevTrack = tracks[currentTrackIdx - 1];
      const updatedClips = clips.map(c => c.id === clip.id ? { ...c, trackId: prevTrack.id } : c);
      setClips(updatedClips);
      pushHistorySnapshot(updatedClips, tracks, clip.id);
    }
  };

  // Clone currently selected Subtitle, Audio Clip, or Video/Photo/Object Clip (without duplicating in Media Bank)
  const handleCloneActiveSelection = () => {
    if (selectedSubtitleId) {
      const orig = subtitles.find(s => s.id === selectedSubtitleId);
      if (!orig) return;
      const dur = Math.max(0.2, (orig.end || 0) - (orig.start || 0));
      const isOutside = currentTime < orig.start - 0.05 || currentTime > orig.end + 0.05;
      const newStart = Number((isOutside ? currentTime : orig.end).toFixed(3));
      const cloned = {
        ...orig,
        id: `sub_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        start: newStart,
        end: Number((newStart + dur).toFixed(3)),
        style: orig.style ? JSON.parse(JSON.stringify(orig.style)) : undefined,
        keyframes: orig.keyframes ? JSON.parse(JSON.stringify(orig.keyframes)) : undefined
      };
      const nextSubs = [...subtitles, cloned];
      setSubtitles(nextSubs);
      setSelectedSubtitleId(cloned.id);
      setCurrentTime(newStart);
      pushHistorySnapshot(clips, tracks, selectedClipId, { subtitles: nextSubs, selectedSubtitleId: cloned.id });
      return;
    }

    if (selectedAudioClipId) {
      const orig = audioClips.find(a => a.id === selectedAudioClipId);
      if (!orig) return;
      const dur = Math.max(0.2, ((orig.end || 10) - (orig.start || 0)) / (orig.speed || 1.0));
      const origStart = orig.timelineStart || 0;
      const isOutside = currentTime < origStart - 0.05 || currentTime > origStart + dur + 0.05;
      const newStart = Number((isOutside ? currentTime : origStart + dur).toFixed(3));
      const cloned = {
        ...orig,
        id: `aclip_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        timelineStart: newStart,
        keyframes: orig.keyframes ? JSON.parse(JSON.stringify(orig.keyframes)) : undefined
      };
      const nextAudio = [...audioClips, cloned];
      setAudioClips(nextAudio);
      setSelectedAudioClipId(cloned.id);
      setCurrentTime(newStart);
      pushHistorySnapshot(clips, tracks, selectedClipId, { audioClips: nextAudio, selectedAudioClipId: cloned.id });
      return;
    }

    if (selectedClipId) {
      const orig = clipsWithTimeline.find(c => c.id === selectedClipId) || clips.find(c => c.id === selectedClipId);
      if (!orig) return;
      const dur = Math.max(0.2, ((orig.end || 5) - (orig.start || 0)) / (orig.speed || 1.0));
      const origStart = orig.timelineStart ?? orig.start ?? 0;
      const isOutside = currentTime < origStart - 0.05 || currentTime > origStart + dur + 0.05;
      const newStart = Number((isOutside ? currentTime : origStart + dur).toFixed(3));
      const { clipDur: _cd, timelineEnd: _te, ...cleanOrig } = orig;
      const cloned = {
        ...cleanOrig,
        id: `clone_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        timelineStart: newStart,
        transitionToNext: 'none',
        keyframes: orig.keyframes ? JSON.parse(JSON.stringify(orig.keyframes)) : undefined,
        shapeConfig: orig.shapeConfig ? JSON.parse(JSON.stringify(orig.shapeConfig)) : undefined
      };
      const nextClips = [...clips, cloned];
      setClips(nextClips);
      setSelectedClipId(cloned.id);
      setSelectedClipIds([cloned.id]);
      setCurrentTime(newStart);
      pushHistorySnapshot(nextClips, tracks, cloned.id);
    }
  };

  const handleCopyClips = (overrideIds = null) => {
    const ids = overrideIds && overrideIds.length > 0
      ? overrideIds
      : (selectedClipIds.length > 0 ? selectedClipIds : (selectedClipId ? [selectedClipId] : []));
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    const items = clipsWithTimeline
      .filter(c => idSet.has(c.id))
      .sort((a, b) => (a.timelineStart || 0) - (b.timelineStart || 0))
      .map(({ clipDur: _cd, timelineEnd: _te, ...rest }) => JSON.parse(JSON.stringify(rest)));
    if (items.length > 0) setClipboardClips(items);
  };

  const handleCutClips = (overrideIds = null) => {
    const ids = overrideIds && overrideIds.length > 0
      ? overrideIds
      : (selectedClipIds.length > 0 ? selectedClipIds : (selectedClipId ? [selectedClipId] : []));
    if (ids.length === 0) return;
    handleCopyClips(ids);
    const nextClips = removeClipsAndRipple(clips, ids);
    setClips(nextClips);
    const nextSel = nextClips[0]?.id || null;
    setSelectedClipId(nextSel);
    setSelectedClipIds(nextSel ? [nextSel] : []);
    pushHistorySnapshot(nextClips, tracks, nextSel);
  };

  const handlePasteClips = () => {
    if (!clipboardClips || clipboardClips.length === 0) return;
    const baseStart = clipboardClips[0].timelineStart || 0;
    const insertAt = Math.max(0, Number(currentTime) || 0);
    const activeClip = clips.find(c => c.id === selectedClipId);
    const targetTrackId = activeClip?.trackId || clipboardClips[0].trackId || 'track_1';

    const pasted = clipboardClips.map((c, idx) => {
      const offset = (c.timelineStart || 0) - baseStart;
      return {
        ...JSON.parse(JSON.stringify(c)),
        id: `paste_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
        trackId: clipboardClips.length === 1 ? targetTrackId : (c.trackId || targetTrackId),
        timelineStart: Number((insertAt + offset).toFixed(3))
      };
    });

    const nextClips = [...clips, ...pasted];
    setClips(nextClips);
    const newIds = pasted.map(p => p.id);
    setSelectedClipId(newIds[0]);
    setSelectedClipIds(newIds);
    pushHistorySnapshot(nextClips, tracks, newIds[0]);
  };

  const applyReplaceClipMedia = (targetClip, mediaItem) => {
    if (!targetClip || !mediaItem) return;
    const isNewImg = mediaItem.type === 'image' || /\.(jpg|jpeg|png|webp|gif)$/i.test(mediaItem.name || mediaItem.path || '');
    const curDur = Math.max(0.2, (targetClip.end || 5) - (targetClip.start || 0));
    const newEnd = isNewImg
      ? curDur
      : Math.max(0.5, Number(mediaItem.duration) || curDur);

    const nextClips = clips.map(c => {
      if (c.id !== targetClip.id) return c;
      return {
        ...c,
        clipType: isNewImg ? 'image' : 'video',
        videoUrl: mediaItem.url,
        videoPath: mediaItem.path,
        videoName: mediaItem.name,
        start: 0,
        end: newEnd,
        muted: isNewImg ? true : c.muted
      };
    });
    setClips(nextClips);
    setSelectedClipId(targetClip.id);
    setSelectedClipIds([targetClip.id]);
    pushHistorySnapshot(nextClips, tracks, targetClip.id);
    setReplaceTargetClip(null);
  };

  const handleUploadReplacementFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !replaceTargetClip) return;
    setIsReplacingUpload(true);
    const formData = new FormData();
    formData.append('file', file);
    try {
      const res = await fetch('/api/upload', { method: 'POST', body: formData });
      const data = await res.json();
      if (data.success) {
        const mediaItem = {
          id: `media_${Date.now()}`,
          name: data.originalName,
          path: data.path,
          url: data.url,
          type: file.type.startsWith('image/') ? 'image' : 'video',
          duration: data.info?.duration || 5
        };
        setMediaList(prev => [mediaItem, ...prev]);
        applyReplaceClipMedia(replaceTargetClip, mediaItem);
      } else {
        showAlert('Erro ao enviar arquivo: ' + (data.error || 'Falha'));
      }
    } catch (err) {
      showAlert('Erro ao enviar mídia substituta: ' + err.message);
    } finally {
      setIsReplacingUpload(false);
      if (e.target) e.target.value = '';
    }
  };

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
        if (selectedClipId || selectedClipIds.length > 0) {
          e.preventDefault();
          handleCopyClips();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'x') {
        if (selectedClipId || selectedClipIds.length > 0) {
          e.preventDefault();
          handleCutClips();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
        if (clipboardClips.length > 0) {
          e.preventDefault();
          handlePasteClips();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        if (selectedSubtitleId || selectedAudioClipId || selectedClipId) {
          e.preventDefault();
          handleCloneActiveSelection();
        }
        return;
      }
      if (e.key === 's' || e.key === 'S' || e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        handleSplit();
      } else if (e.key === 'q' || e.key === 'Q') {
        e.preventDefault();
        handleTrimLeft();
      } else if (e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        handleTrimRight();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (activeTab === 'eraser' && selectedEraseRegionId) {
          e.preventDefault();
          onDeleteEraseRegion(selectedEraseRegionId);
        } else if (selectedSubtitleId || selectedAudioClipId || selectedClipId) {
          e.preventDefault();
          handleDeleteActiveSelection(true);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentTime, clips, selectedClipId, selectedAudioClipId, selectedSubtitleId, audioClips, subtitles, clipsWithTimeline, activeTab, selectedEraseRegionId]);

  // Auto-scroll timeline to follow needle during playback when zoomed in
  useEffect(() => {
    if (zoomLevel <= 1.0 || !trackAreaRef.current || !timelineContentRef.current) return;
    const container = trackAreaRef.current;
    const content = timelineContentRef.current;

    const contentWidth = content.clientWidth;
    const containerWidth = container.clientWidth;
    if (contentWidth <= containerWidth) return;

    const needleX = (currentTime / timelineViewDuration) * contentWidth;
    const currentScroll = container.scrollLeft;

    if (needleX > currentScroll + containerWidth * 0.85 || needleX < currentScroll) {
      container.scrollTo({
        left: Math.max(0, needleX - containerWidth * 0.25),
        behavior: 'smooth'
      });
    }
  }, [currentTime, zoomLevel, timelineViewDuration]);

  // Mouse wheel with Ctrl zooming handler
  const handleTimelineWheel = (e) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      setZoomLevel(prev => {
        const step = prev >= 6 ? 1.5 : prev >= 2 ? 0.5 : 0.25;
        const zoomDelta = e.deltaY < 0 ? step : -step;
        return Math.max(0.1, Math.min(25.0, +(prev + zoomDelta).toFixed(2)));
      });
    }
  };

  // Fit to screen handler (like CapCut desktop "Ajustar à tela")
  const handleFitToScreen = () => {
    if (contentDuration <= 0) {
      setZoomLevel(1.0);
      return;
    }
    const targetZoom = +(baseTimelineDuration / Math.max(2, contentDuration / 0.85)).toFixed(2);
    // If already fitted, reset to 1.0; otherwise zoom to fit
    if (Math.abs(zoomLevel - targetZoom) < 0.15 && zoomLevel !== 1.0) {
      setZoomLevel(1.0);
    } else {
      setZoomLevel(Math.max(0.1, Math.min(25.0, targetZoom)));
    }
    if (trackAreaRef.current) {
      trackAreaRef.current.scrollTo({ left: 0, behavior: 'smooth' });
    }
  };

  const currentPercent = timelineViewDuration > 0 ? (currentTime / timelineViewDuration) * 100 : 0;

  // Intelligent CapCut Ruler Ticks Generator (human-friendly intervals: 10s, 5s, 1s, 0.5s...)
  const visibleDuration = zoomLevel >= 1.0 ? timelineViewDuration / zoomLevel : timelineViewDuration;
  const targetStep = visibleDuration / 12; // Aim for ~12-14 clean markers visible
  const niceSteps = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
  let rulerStep = niceSteps[niceSteps.length - 1];
  for (let i = 0; i < niceSteps.length; i++) {
    if (niceSteps[i] >= targetStep) {
      rulerStep = niceSteps[i];
      break;
    }
  }

  const tickTimes = [];
  for (let t = 0; t <= timelineViewDuration + 0.001; t += rulerStep) {
    tickTimes.push(+t.toFixed(2));
  }

  const formatRulerTime = (secs) => {
    if (isNaN(secs) || secs < 0) return '00:00';
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    if (rulerStep < 1) {
      const ms = Math.floor((secs % 1) * 10);
      return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${ms}`;
    }
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  // Render tracks from Top (Faixa 2) to Bottom (Faixa 1) like CapCut
  const renderedTracks = [...tracks].reverse();

  return (
    <div
      ref={containerRef}
      style={{ height: `${timelineHeight}px` }}
      className="bg-[#0a0c14] flex flex-col justify-between select-none shrink-0"
    >
      {/* Top Toolbar */}
      <div className="flex items-center justify-between text-xs px-3 py-1.5 border-b border-slate-800/80 bg-[#0d101a] shrink-0 gap-2 overflow-x-auto">
        <div className="flex items-center gap-2 shrink-0">
          {/* Undo / Redo in Timeline Toolbar */}
          <div className="flex items-center gap-1 pr-1.5 border-r border-slate-800">
            <button
              type="button"
              onClick={undo}
              disabled={!canUndo}
              className={`p-1.5 rounded-lg flex items-center transition ${
                canUndo
                  ? 'text-slate-200 hover:text-white hover:bg-slate-800 cursor-pointer border border-slate-700'
                  : 'text-slate-600 cursor-not-allowed opacity-35 border border-transparent'
              }`}
              title="Desfazer (Ctrl + Z)"
            >
              <Undo2 className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={redo}
              disabled={!canRedo}
              className={`p-1.5 rounded-lg flex items-center transition ${
                canRedo
                  ? 'text-slate-200 hover:text-white hover:bg-slate-800 cursor-pointer border border-slate-700'
                  : 'text-slate-600 cursor-not-allowed opacity-35 border border-transparent'
              }`}
              title="Refazer (Ctrl + Y ou Ctrl + Shift + Z)"
            >
              <Redo2 className="w-4 h-4" />
            </button>
          </div>

          {/* Big Scissors Button */}
          <button
            type="button"
            onClick={handleSplit}
            disabled={clips.length === 0 && audioClips.length === 0 && subtitles.length === 0}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold transition shadow-md ${
              (clips.length > 0 || audioClips.length > 0 || subtitles.length > 0)
                ? 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-indigo-600/30 cursor-pointer'
                : 'bg-slate-800 text-slate-600 cursor-not-allowed opacity-40'
            }`}
            title={(clips.length > 0 || audioClips.length > 0 || subtitles.length > 0) ? "Dividir a faixa selecionada no ponto da agulha (Atalho: S)" : "Importe uma mídia ou texto para usar a tesoura"}
          >
            <Scissors className="w-4 h-4 text-cyan-200" />
            <span>Dividir (S)</span>
          </button>

          {/* Quick Trim Buttons */}
          <button
            type="button"
            onClick={handleTrimLeft}
            disabled={!selectedClip && !selectedAudioClipId && !selectedSubtitleId}
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-semibold transition border ${
              (selectedClip || selectedAudioClipId || selectedSubtitleId)
                ? 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700 cursor-pointer'
                : 'bg-slate-850 text-slate-600 border-slate-800 cursor-not-allowed opacity-40'
            }`}
            title="Cortar início da faixa selecionada até a agulha (Atalho: Q)"
          >
            <span>« Cortar Início (Q)</span>
          </button>

          <button
            type="button"
            onClick={handleTrimRight}
            disabled={!selectedClip && !selectedAudioClipId && !selectedSubtitleId}
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-semibold transition border ${
              (selectedClip || selectedAudioClipId || selectedSubtitleId)
                ? 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700 cursor-pointer'
                : 'bg-slate-850 text-slate-600 border-slate-800 cursor-not-allowed opacity-40'
            }`}
            title="Cortar do cursor até o fim da faixa selecionada (Atalho: W)"
          >
            <span>Cortar Fim » (W)</span>
          </button>

          {/* Move Layer Buttons for selected clip */}
          {selectedClip && (
            <div className="flex items-center gap-1 border-l border-slate-800 pl-2">
              <button
                type="button"
                onClick={() => handleMoveClipUp(selectedClip)}
                className="flex items-center gap-1 px-2 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 text-[11px] font-semibold cursor-pointer"
                title="Mover trecho selecionado para a camada de cima"
              >
                <ArrowUp className="w-3.5 h-3.5" />
                <span>Camada Acima</span>
              </button>

              <button
                type="button"
                onClick={() => handleMoveClipDown(selectedClip)}
                className="flex items-center gap-1 px-2 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-[11px] font-semibold cursor-pointer"
                title="Mover trecho selecionado para a camada de baixo"
              >
                <ArrowDown className="w-3.5 h-3.5" />
                <span>Camada Abaixo</span>
              </button>
            </div>
          )}

          {selectedClip && (tracksClipsMap[selectedClip.trackId || 'track_1']?.length || 0) > 1 && (
            <>
              <button
                type="button"
                onClick={() => handleSelectAllInTrack(selectedClip.trackId || 'track_1')}
                className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-cyan-950/50 hover:bg-cyan-900/60 text-cyan-300 border border-cyan-500/40 font-semibold transition cursor-pointer ml-1 text-[11px]"
                title="Selecionar todas as mídias desta faixa para ajustar duração em lote (Dica: Ctrl+Clique, Shift+Clique ou Alt+Arrastar também seleciona)"
              >
                <span>Selecionar Faixa ({tracksClipsMap[selectedClip.trackId || 'track_1']?.length})</span>
              </button>
              <button
                type="button"
                onClick={() => handleCloseGapsOnTrack(selectedClip.trackId || 'track_1')}
                className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-emerald-950/50 hover:bg-emerald-900/60 text-emerald-300 border border-emerald-500/40 font-semibold transition cursor-pointer text-[11px]"
                title="Remover todos os espaços em branco entre os trechos desta faixa"
              >
                <span>Juntar Espaços</span>
              </button>
            </>
          )}

          {selectedClipIds.length > 0 && (
            <div className="flex items-center gap-1 bg-indigo-950/60 border border-indigo-500/40 px-2 py-1 rounded-lg ml-1">
              <span className="text-[10px] font-bold text-cyan-300 shrink-0">
                {selectedClipIds.length > 1 ? `${selectedClipIds.length} sel.:` : 'Tempo:'}
              </span>
              {[2, 3, 5].map(sec => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => {
                    setMultiDurationInput(String(sec));
                    applyMultiClipDuration(sec);
                  }}
                  className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-indigo-600 text-slate-200 text-[10px] font-mono font-bold cursor-pointer transition"
                  title={`Definir ${sec}s para ${selectedClipIds.length > 1 ? 'todas as mídias selecionadas' : 'a mídia selecionada'}`}
                >
                  {sec}s
                </button>
              ))}
              <input
                type="number"
                min="0.2"
                max="600"
                step="0.5"
                value={multiDurationInput}
                onChange={(e) => setMultiDurationInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') applyMultiClipDuration(multiDurationInput);
                }}
                className="w-11 bg-slate-900 text-cyan-300 font-mono text-[10px] px-1 py-0.5 rounded border border-slate-700 text-center focus:outline-none focus:border-cyan-400"
                title="Duração em segundos por mídia selecionada"
              />
              <button
                type="button"
                onClick={() => applyMultiClipDuration(multiDurationInput)}
                className="px-2 py-0.5 rounded bg-cyan-600 hover:bg-cyan-500 text-white text-[10px] font-bold cursor-pointer transition"
                title="Aplicar esta duração às mídias selecionadas"
              >
                Aplicar
              </button>
              {selectedClipIds.length > 1 && (
                <button
                  type="button"
                  onClick={() => setSelectedClipIds(selectedClipId ? [selectedClipId] : [])}
                  className="px-1 text-slate-400 hover:text-white text-[10px] cursor-pointer"
                  title="Limpar seleção múltipla"
                >
                  ✕
                </button>
              )}
            </div>
          )}

          {(selectedSubtitleId || selectedAudioClipId || selectedClipId) && (
            <>
              <button
                type="button"
                onClick={handleCloneActiveSelection}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-cyan-950/50 hover:bg-cyan-900/60 text-cyan-300 border border-cyan-500/40 font-semibold transition cursor-pointer ml-1"
                title="Clonar mídia, legenda, áudio ou objeto selecionado (Atalho: Ctrl+D)"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Clonar</span>
              </button>
              <button
                type="button"
                onClick={() => handleDeleteActiveSelection(false)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-950/40 hover:bg-rose-900/60 text-rose-300 border border-rose-500/40 font-semibold transition cursor-pointer ml-1"
                title="Excluir o trecho selecionado (Atalho: Delete)"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Excluir Trecho</span>
              </button>
            </>
          )}

          <div className="hidden xl:flex items-center gap-2 bg-slate-900 px-2.5 py-1 rounded-md border border-slate-800 font-mono text-[11px] ml-1">
            <span className="text-slate-400">Duração:</span>
            <span className="text-emerald-400 font-bold">{formatTime(projectDuration)}</span>
          </div>
        </div>

        {/* Right side: CapCut Zoom Controls & Add Layer */}
        <div className="flex items-center gap-2 shrink-0">
          {/* CapCut Style Timeline Zoom Controls */}
          <div className="flex items-center gap-1 bg-[#141828] px-2 py-1 rounded-lg border border-slate-700/80 text-xs shadow-inner">
            <button
              type="button"
              onClick={handleFitToScreen}
              className={`p-1 rounded transition cursor-pointer ${
                zoomLevel !== 1.0 ? 'text-indigo-400 bg-indigo-950/70' : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Ajustar Timeline ao Vídeo / 100% (Aproximar/Afastar)"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setZoomLevel(prev => {
                const step = prev > 6 ? 1.5 : prev > 2 ? 0.5 : prev <= 1.0 ? 0.1 : 0.25;
                return Math.max(0.1, +(prev - step).toFixed(2));
              })}
              className="p-1 rounded text-slate-400 hover:text-white transition cursor-pointer"
              title="Afastar Zoom (Zoom Out — ver mais tempo na timeline)"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>

            <input
              type="range"
              min="0.1"
              max="25.0"
              step="0.1"
              value={zoomLevel}
              onChange={(e) => setZoomLevel(parseFloat(e.target.value))}
              className="w-16 sm:w-20 lg:w-24 h-1.5 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-500 hover:accent-cyan-400 transition"
              title={`Zoom da Timeline: ${Math.round(zoomLevel * 100)}% (Dica: Ctrl + Scroll do Mouse)`}
            />

            <button
              type="button"
              onClick={() => setZoomLevel(prev => {
                const step = prev >= 6 ? 1.5 : prev >= 2 ? 0.5 : 0.25;
                return Math.min(25.0, +(prev + step).toFixed(2));
              })}
              className="p-1 rounded text-slate-400 hover:text-white transition cursor-pointer"
              title="Aproximar Zoom (Zoom In — até 2500% para trechos curtos)"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>

            <span className="text-[10px] text-slate-400 font-mono w-10 text-right select-none">
              {Math.round(zoomLevel * 100)}%
            </span>
          </div>

          {/* Add Layer Above Button */}
          <button
            type="button"
            onClick={() => handleAddTrackAbove()}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-indigo-950/80 hover:bg-indigo-900 text-indigo-200 border border-indigo-500/40 text-[11px] font-bold cursor-pointer transition shadow"
            title="Adicionar uma nova faixa de camada acima"
          >
            <Plus className="w-3.5 h-3.5 text-cyan-300" />
            <span className="hidden sm:inline">+ Nova Faixa</span>
          </button>

          <button
            type="button"
            onClick={handleReset}
            className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-slate-200 border border-slate-700 transition cursor-pointer"
            title="Restaurar trecho completo"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline text-[11px]">Restaurar</span>
          </button>
        </div>
      </div>

      {/* Main Multi-Track Workspace */}
      <div className="relative flex-1 flex overflow-hidden">
        {/* Left Column: Track Headers with CapCut Icons (Scroll synced with right area) */}
        <div
          ref={leftHeadersRef}
          onScroll={(e) => {
            if (isSyncingScrollRef.current || !trackAreaRef.current) return;
            isSyncingScrollRef.current = true;
            trackAreaRef.current.scrollTop = e.currentTarget.scrollTop;
            requestAnimationFrame(() => { isSyncingScrollRef.current = false; });
          }}
          className="w-52 border-r border-slate-800/80 bg-[#0d0f18] flex flex-col shrink-0 select-none overflow-y-auto no-scrollbar"
        >
          <div className="sticky top-0 z-20 h-6 border-b border-slate-800/80 px-2 flex items-center justify-between text-[10px] text-slate-500 font-mono font-bold shrink-0 bg-[#0d0f18]">
            <span>FAIXAS & CAMADAS</span>
            <span>CONTROLE</span>
          </div>

          {/* Text / Subtitles Track Header (Top layer - overlays everything below) */}
          <div className="h-12 px-2 flex items-center justify-between border-b border-slate-800/80 bg-purple-950/20 shrink-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <Type className="w-3.5 h-3.5 text-purple-400 shrink-0" />
              <span className="text-[10px] font-bold text-purple-200 truncate">Texto</span>
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleAddTextAtCursor();
              }}
              className="p-1 rounded text-purple-300 hover:bg-purple-900/40 transition cursor-pointer"
              title="Adicionar texto no cursor"
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>

          {/* Track Header Drop Zone / New Track Button */}
          <div
            onClick={() => handleAddTrackAbove()}
            className={`border-b px-2 flex items-center justify-between text-xs font-bold transition shrink-0 cursor-pointer ${
              dragClipState?.currentTrackId === '__new_track_above__'
                ? 'h-9 bg-indigo-950/90 border-cyan-400 text-cyan-300 border-l-4 border-l-cyan-400 shadow'
                : dragClipState
                ? 'h-8 bg-slate-900/80 border-slate-800 text-indigo-300'
                : 'h-7 bg-slate-950/40 border-slate-800/80 hover:bg-slate-900 text-slate-500 hover:text-slate-300'
            }`}
            title="Clique para adicionar uma nova faixa ou arraste um trecho para cima"
          >
            <span className="flex items-center gap-1 text-[10px]">
              <Plus className="w-3 h-3 text-cyan-400" />
              <span>Nova Faixa {tracks.length + 1}</span>
            </span>
            <span className="text-[9px] text-cyan-400 font-mono">
              {dragClipState?.currentTrackId === '__new_track_above__' ? 'SOLTAR' : '+'}
            </span>
          </div>

          {renderedTracks.map(track => {
            const trackClipsCount = (tracksClipsMap[track.id] || []).length;
            const isVisible = track.visible !== false;
            const isMuted = track.muted === true;
            const isLocked = track.locked === true;
            const isMagnetic = isTrackMagnetic(track.id);
            const isDragTarget = dragClipState?.currentTrackId === track.id;

            return (
              <div
                key={track.id}
                className={`h-12 border-b border-slate-800/60 px-2 flex items-center justify-between transition group shrink-0 ${
                  isDragTarget
                    ? 'bg-indigo-900/50 border-l-4 border-l-cyan-400'
                    : isVisible ? 'bg-[#0f121e]/90 hover:bg-[#151928]' : 'bg-[#090b12] opacity-60'
                }`}
              >
                <div className="flex items-center gap-1.5 min-w-0 pr-1">
                  <Film className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                  <div className="min-w-0">
                    <span className="text-[11px] font-bold text-slate-200 block truncate leading-tight">
                      {track.name}
                    </span>
                    <span className="text-[9px] text-slate-500 block truncate font-mono">
                      {trackClipsCount} {trackClipsCount === 1 ? 'trecho' : 'trechos'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => toggleTrackLock(track.id)}
                    className={`p-1 rounded transition cursor-pointer ${
                      isLocked ? 'text-amber-400 bg-amber-950/40' : 'text-slate-500 hover:text-slate-300'
                    }`}
                    title={isLocked ? 'Desbloquear faixa' : 'Bloquear faixa'}
                  >
                    {isLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => toggleTrackVisibility(track.id)}
                    className={`p-1 rounded transition cursor-pointer ${
                      isVisible ? 'text-slate-400 hover:text-white' : 'text-rose-400 bg-rose-950/40'
                    }`}
                    title={isVisible ? 'Ocultar camada' : 'Exibir camada'}
                  >
                    {isVisible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => toggleTrackMute(track.id)}
                    className={`p-1 rounded transition cursor-pointer ${
                      isMuted ? 'text-rose-400 bg-rose-950/40' : 'text-slate-400 hover:text-white'
                    }`}
                    title={isMuted ? 'Desmutar áudio da faixa' : 'Mutar áudio da faixa'}
                  >
                    {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => toggleTrackMagnetic(track.id)}
                    className={`p-1 rounded transition cursor-pointer ${
                      isMagnetic ? 'text-cyan-400 bg-cyan-950/50' : 'text-slate-600 hover:text-slate-300'
                    }`}
                    title={isMagnetic ? 'Ímã da Faixa ATIVO (ao excluir, junta os trechos seguintes automaticamente)' : 'Ímã da Faixa DESATIVADO (ao excluir, mantém o espaço em branco)'}
                  >
                    <Magnet className="w-3 h-3" />
                  </button>

                  {tracks.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleDeleteTrack(track.id)}
                      className="p-1 rounded text-slate-600 hover:text-rose-400 cursor-pointer"
                      title="Excluir esta faixa"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {/* Audio Track Headers (Multi-track CapCut style) */}
          {(audioTracks.length > 0 ? audioTracks : [{ id: 'atrack_1', name: 'Áudio 1', muted: false }]).map((aTrack, aIdx) => {
            const countInTrack = audioClips.filter(ac => (ac.audioTrackId || (audioTracks[0]?.id || 'atrack_1')) === aTrack.id || (aIdx === 0 && !ac.audioTrackId)).length;
            return (
              <div
                key={aTrack.id}
                onClick={() => setActiveTab('audio')}
                className={`h-14 px-2 flex items-center justify-between hover:bg-slate-800/30 transition cursor-pointer border-t border-slate-800/80 shrink-0 ${
                  aTrack.muted ? 'opacity-60' : ''
                }`}
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <Music className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <div className="min-w-0">
                    <span className="text-[11px] font-bold text-emerald-300 block truncate leading-tight">
                      {aTrack.name || `Áudio ${aIdx + 1}`}
                    </span>
                    <span className="text-[9px] text-slate-400 block truncate font-mono">
                      {countInTrack > 0 ? `${countInTrack} trecho(s)` : (aIdx === 0 && audioTrack?.url ? 'Áudio Ativo' : 'Livre')}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleAudioTrackMute(aTrack.id);
                    }}
                    className={`p-1 rounded transition cursor-pointer ${
                      aTrack.muted ? 'text-rose-400 bg-rose-950/40' : 'text-slate-400 hover:text-emerald-300'
                    }`}
                    title={aTrack.muted ? 'Ativar som da faixa' : 'Mutar faixa de áudio'}
                  >
                    {aTrack.muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                  </button>
                  {audioTracks.length > 1 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteAudioTrack(aTrack.id);
                      }}
                      className="p-1 rounded text-slate-500 hover:text-rose-400 cursor-pointer"
                      title={`Excluir ${aTrack.name || `Áudio ${aIdx + 1}`}`}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          <button
            type="button"
            onClick={handleAddAudioTrack}
            className="h-7 px-2 border-t border-slate-800/60 flex items-center justify-between text-[10px] font-semibold bg-slate-950/40 hover:bg-slate-900 text-emerald-400/80 hover:text-emerald-300 transition cursor-pointer shrink-0"
            title="Adicionar nova faixa de áudio para sobrepor voz, música ou efeitos"
          >
            <span className="flex items-center gap-1">
              <Plus className="w-3 h-3" />
              <span>Nova Faixa de Áudio</span>
            </span>
            <span>+</span>
          </button>
        </div>

        {/* Right Area: Time Ruler & Track Lanes */}
        <div
          ref={trackAreaRef}
          onPointerDown={handleMarqueeStart}
          onWheel={handleTimelineWheel}
          onScroll={(e) => {
            if (isSyncingScrollRef.current || !leftHeadersRef.current) return;
            isSyncingScrollRef.current = true;
            leftHeadersRef.current.scrollTop = e.currentTarget.scrollTop;
            requestAnimationFrame(() => { isSyncingScrollRef.current = false; });
          }}
          className="relative flex-1 flex flex-col bg-[#07090f] overflow-x-auto cursor-default select-none overflow-y-auto"
        >
          {/* Zoomable Content Canvas */}
          <div
            ref={timelineContentRef}
            style={{
              width: `${zoomLevel > 1.0 ? zoomLevel * 100 : 100}%`,
              minWidth: '100%'
            }}
            className="relative flex-1 flex flex-col min-h-full h-max"
          >
          {/* Marquee Selection Rectangle */}
          {marqueeBox && (
            <div
              style={{
                left: `${marqueeBox.left}px`,
                top: `${marqueeBox.top}px`,
                width: `${marqueeBox.width}px`,
                height: `${marqueeBox.height}px`
              }}
              className="absolute border border-cyan-400 bg-cyan-500/15 rounded-sm pointer-events-none z-50 shadow-[0_0_12px_rgba(34,211,238,0.25)]"
            />
          )}
          {/* Time Ruler (Sticky Top - Scrub playhead ONLY here) */}
          <div
            onPointerDown={handlePointerDown}
            className="sticky top-0 z-30 h-6 border-b border-slate-800/80 relative font-mono text-[9px] text-slate-500 select-none bg-[#090b12] shrink-0 overflow-hidden cursor-ew-resize"
            title="Clique ou arraste na régua de tempo para mover a agulha"
          >
            {tickTimes.map((t, idx) => {
              const leftPct = (t / timelineViewDuration) * 100;
              return (
                <div
                  key={idx}
                  className="absolute top-0 bottom-0 flex flex-col items-center pointer-events-none"
                  style={{
                    left: idx === 0 ? '4px' : `${leftPct}%`,
                    transform: idx === 0 ? 'none' : leftPct > 98 ? 'translateX(-100%)' : 'translateX(-50%)'
                  }}
                >
                  <span className="leading-none pt-1 select-none font-semibold text-slate-400">
                    {formatRulerTime(t)}
                  </span>
                  <div className="w-px h-2 bg-slate-700 mt-auto mb-0.5" />
                </div>
              );
            })}
          </div>

          {/* Text / Subtitles Track Lane (Top layer - overlays everything below) */}
          <div className="h-12 relative px-1 py-1 flex items-center bg-purple-950/10 border-b border-slate-800/80 shrink-0">
            {subtitles.length === 0 ? (
              <div
                onClick={(e) => {
                  e.stopPropagation();
                  if (justFinishedMarqueeRef.current) return;
                  handleAddTextAtCursor();
                }}
                className="w-full h-full rounded border border-dashed border-purple-800/50 flex items-center justify-center text-[10px] text-purple-300/60 hover:text-purple-200 hover:border-purple-500/60 cursor-pointer transition"
              >
                + Texto / Legenda — Clique para adicionar no cursor
              </div>
            ) : (() => {
              // Stack overlapping subtitles into visual sub-lanes so none hide each other
              const sortedSubs = [...subtitles].sort((a, b) => (a.start || 0) - (b.start || 0));
              const laneEnds = [];
              const laneMap = new Map();
              sortedSubs.forEach(s => {
                const st = s.start || 0;
                const en = s.end || st + 2;
                let lane = laneEnds.findIndex(endT => st >= endT - 0.05);
                if (lane === -1) {
                  lane = laneEnds.length;
                  laneEnds.push(en);
                } else {
                  laneEnds[lane] = en;
                }
                laneMap.set(s.id, lane);
              });
              const totalLanes = Math.max(1, laneEnds.length);

              return subtitles.map((sub) => {
                const sStart = Math.max(0, sub.start || 0);
                const sDur = Math.max(0.2, (sub.end || sStart + 2) - sStart);
                const leftPct = Math.max(0, Math.min(100, (sStart / timelineViewDuration) * 100));
                const widthPct = Math.max(0.15, Math.min(100 - leftPct, (sDur / timelineViewDuration) * 100));
                const plainSubText = (sub.text || 'Texto').replace(/<\/?[biu]>/gi, '');
                const isSelected = sub.id === selectedSubtitleId;
                const lane = laneMap.get(sub.id) || 0;
                const laneHeightPct = 100 / Math.min(2, totalLanes);
                const topPct = (lane % 2) * laneHeightPct;

                return (
                  <div
                    key={sub.id}
                    onPointerDown={(e) => handleSubtitleDragStart(e, sub)}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedClipId(null);
                      setSelectedAudioClipId(null);
                      setSelectedSubtitleId(sub.id);
                      setActiveTab('subtitles');
                    }}
                    style={{
                      left: `${leftPct}%`,
                      width: `${widthPct}%`,
                      minWidth: '12px',
                      top: totalLanes > 1 ? `calc(${topPct}% + 2px)` : '4px',
                      height: totalLanes > 1 ? `calc(${laneHeightPct}% - 4px)` : 'calc(100% - 8px)'
                    }}
                    className={`absolute rounded-md overflow-hidden select-none cursor-grab active:cursor-grabbing group transition-shadow flex items-center ${
                      isSelected
                        ? 'bg-purple-900/90 border-2 border-purple-400 shadow-[0_0_12px_rgba(192,132,252,0.45)] z-20'
                        : 'bg-gradient-to-r from-purple-900/75 to-indigo-900/75 border border-purple-500/50 hover:border-purple-400 z-10'
                    }`}
                    title={`${plainSubText} (${sStart.toFixed(1)}s - ${(sStart + sDur).toFixed(1)}s)`}
                  >
                    {/* Left trim handle */}
                    <div
                      onPointerDown={(e) => handleSubtitleTrimStart(e, sub, 'left')}
                      className="w-2 h-full bg-purple-300/35 hover:bg-purple-300 cursor-ew-resize shrink-0"
                    />
                    <div className="flex-1 px-1.5 flex items-center justify-between gap-1 min-w-0">
                      <span className="text-[10px] font-bold text-purple-100 truncate">
                        {plainSubText}
                      </span>
                      <span className="text-[9px] font-mono text-purple-200/80 shrink-0 hidden sm:inline">
                        {sDur.toFixed(1)}s
                      </span>
                    </div>
                    {/* Right trim handle */}
                    <div
                      onPointerDown={(e) => handleSubtitleTrimStart(e, sub, 'right')}
                      className="w-2 h-full bg-purple-300/35 hover:bg-purple-300 cursor-ew-resize shrink-0"
                    />
                  </div>
                );
              });
            })()}
          </div>

          {/* Drop Zone: Soltar aqui para criar nova camada acima */}
          <div
            data-drop-new-track="above"
            className={`mx-1 my-0.5 rounded-lg border-2 border-dashed flex items-center justify-center text-xs font-bold transition-all duration-150 shrink-0 relative overflow-hidden ${
              dragClipState?.currentTrackId === '__new_track_above__'
                ? 'h-9 bg-indigo-600/40 border-cyan-400 text-cyan-200 shadow-xl shadow-cyan-500/30 scale-[1.01]'
                : dragClipState
                ? 'h-8 bg-slate-900/80 border-indigo-500/50 text-indigo-300'
                : 'h-7 bg-slate-900/40 border-slate-800/80 text-slate-500'
            }`}
          >
            {dragClipState?.currentTrackId === '__new_track_above__' ? (
              /* Ghost preview of the clip in the new top track */
              <div
                className="absolute top-1 bottom-1 rounded bg-cyan-500/80 border border-cyan-200 text-white font-bold flex items-center justify-center px-2 text-[10px] shadow-lg animate-pulse"
                style={{
                  left: `${(dragClipState.currentStart / timelineViewDuration) * 100}%`,
                  width: `${(dragClipState.clipDur / timelineViewDuration) * 100}%`,
                  minWidth: '22px'
                }}
              >
                <span className="truncate">✨ Solte para criar Faixa {tracks.length + 1}</span>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 text-[11px] pointer-events-none select-none">
                <Plus className={`w-3.5 h-3.5 ${dragClipState ? 'text-cyan-400 animate-pulse' : 'text-slate-500'}`} />
                <span>
                  {dragClipState
                    ? `Arraste até aqui para criar Faixa ${tracks.length + 1} acima`
                    : `Arraste um trecho aqui para criar Faixa ${tracks.length + 1} (ou use + à esquerda)`}
                </span>
              </div>
            )}
          </div>

          {/* Dynamic Track Lanes */}
          {renderedTracks.map(track => {
            const trackClips = tracksClipsMap[track.id] || [];
            const isVisible = track.visible !== false;
            const isDragTarget = dragClipState?.currentTrackId === track.id;

            return (
              <div
                key={track.id}
                data-track-id={track.id}
                className={`h-12 border-b border-slate-800/50 relative px-1 py-1 flex items-center transition shrink-0 ${
                  isDragTarget
                    ? 'bg-indigo-950/80 ring-1 ring-cyan-400/50'
                    : isVisible ? 'bg-slate-950/60' : 'bg-slate-950/30 opacity-40'
                }`}
              >
                <div className="relative w-full h-full">
                  {/* Empty Track Placeholder (Click to import media directly into this track) */}
                  {trackClips.length === 0 && (
                    <div
                      onClick={(e) => {
                        e.stopPropagation();
                        if (justFinishedMarqueeRef.current) return;
                        if (onImportToTrack) {
                          onImportToTrack(track.id);
                        } else {
                          const input = document.querySelector('input[type="file"]');
                          if (input) input.click();
                        }
                      }}
                      className="absolute inset-0 m-0.5 rounded-lg border border-dashed border-slate-700/80 bg-slate-900/40 hover:bg-slate-900/70 hover:border-indigo-500/50 flex items-center justify-center text-slate-400 hover:text-indigo-300 transition cursor-pointer"
                    >
                      <div className="flex items-center gap-2 text-xs font-semibold">
                        <Film className="w-4 h-4 text-indigo-400" />
                        <span>
                          {clips.length === 0 && track.id === 'track_1'
                            ? 'Arraste o material aqui ou clique para importar e começar a criar'
                            : `+ Clique para importar vídeo/imagem na ${track.name}`}
                        </span>
                      </div>
                    </div>
                  )}

                  {trackClips.map((clip, idx) => {
                    const isGroupMember = dragClipState?.groupIds?.includes(clip.id);
                    const isBeingDragged = dragClipState?.clipId === clip.id || isGroupMember;
                    const effectiveStart = isBeingDragged
                      ? (dragClipState.clipId === clip.id
                          ? dragClipState.currentStart
                          : Math.max(0, (clip.timelineStart || 0) + (dragClipState.deltaSec || 0)))
                      : (clip.timelineStart || 0);

                    const leftPercent = timelineViewDuration > 0 ? (effectiveStart / timelineViewDuration) * 100 : 0;
                    const widthPercent = timelineViewDuration > 0 ? (clip.clipDur / timelineViewDuration) * 100 : 100;
                    const isSelected = clip.id === selectedClipId || selectedClipIds.includes(clip.id);
                    const isMultiSelected = selectedClipIds.length > 1 && selectedClipIds.includes(clip.id);
                    const speed = clip.speed || 1.0;
                    const scale = clip.scale || 100;

                    return (
                      <React.Fragment key={clip.id}>
                        {/* Ghost at original position while dragging */}
                        {isBeingDragged && (
                          <div
                            className="absolute top-0 bottom-0 rounded-md border-2 border-dashed border-indigo-500/40 bg-indigo-950/20 pointer-events-none"
                            style={{
                              left: `${((clip.timelineStart || 0) / timelineViewDuration) * 100}%`,
                              width: `${(clip.clipDur / timelineViewDuration) * 100}%`,
                              minWidth: '22px'
                            }}
                          />
                        )}

                        {/* Clip Block: Click/Drag Body moves position in time & between tracks */}
                        <div
                          data-clip-id={clip.id}
                          onPointerDown={(e) => handleClipDragStart(e, clip)}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            if (!selectedClipIds.includes(clip.id)) {
                              setSelectedClipIds([clip.id]);
                              setSelectedClipId(clip.id);
                            } else {
                              setSelectedClipId(clip.id, true);
                            }
                            const menuW = 230;
                            const menuH = 240;
                            const x = Math.min(e.clientX, window.innerWidth - menuW - 12);
                            const y = Math.min(e.clientY, window.innerHeight - menuH - 12);
                            setContextMenu({ x, y, clip });
                          }}
                          className={`group absolute top-0 bottom-0 rounded-md flex items-center justify-between transition pointer-events-auto cursor-grab active:cursor-grabbing ${
                            isBeingDragged
                              ? 'bg-gradient-to-r from-cyan-600 via-indigo-600 to-cyan-600 border-2 border-cyan-300 shadow-2xl opacity-95 scale-[1.02]'
                              : clip.layerRole === 'logo'
                              ? (isSelected
                                  ? 'bg-gradient-to-r from-fuchsia-700 via-purple-600 to-fuchsia-700 border-2 border-fuchsia-300 shadow-lg shadow-fuchsia-600/40 z-20'
                                  : 'bg-purple-900/70 hover:bg-purple-900/90 border border-fuchsia-500/60')
                              : clip.layerRole === 'background'
                              ? (isSelected
                                  ? 'bg-gradient-to-r from-amber-700 via-orange-600 to-amber-700 border-2 border-amber-300 shadow-lg shadow-amber-600/40 z-20'
                                  : 'bg-amber-950/70 hover:bg-amber-950/90 border border-amber-500/50')
                              : (clip.layerRole === 'element' || clip.shapeConfig || String(clip.id || '').startsWith('elem_'))
                              ? (isSelected
                                  ? 'bg-gradient-to-r from-teal-700 via-cyan-600 to-teal-700 border-2 border-cyan-300 shadow-lg shadow-cyan-500/40 z-20'
                                  : 'bg-teal-950/80 hover:bg-teal-900/90 border border-cyan-500/60')
                              : isSelected
                              ? `bg-gradient-to-r from-indigo-700 via-indigo-600 to-indigo-700 border-2 ${isMultiSelected ? 'border-cyan-400 ring-1 ring-cyan-400/70' : 'border-indigo-400'} shadow-lg shadow-indigo-600/40 z-20`
                              : 'bg-slate-800 hover:bg-slate-750 border border-slate-650'
                          }`}
                          style={{
                            left: `${leftPercent}%`,
                            width: `${widthPercent}%`,
                            minWidth: '4px',
                            transform: isBeingDragged ? `translateY(${dragClipState.deltaY || 0}px)` : undefined,
                            zIndex: isBeingDragged ? 9999 : isSelected ? 20 : 10
                          }}
                        >
                          {/* Left Trim Handle (arrastar para encurtar/esticar início) */}
                          <div
                            onPointerDown={(e) => handleEdgeTrimPointerDown(e, clip, 'left')}
                            className="w-2.5 h-full rounded-l bg-indigo-500/30 hover:bg-cyan-400 group-hover:bg-indigo-400/80 cursor-ew-resize flex items-center justify-center shrink-0 z-30 transition"
                            title="Arrastar borda inicial para ajustar corte do início"
                          >
                            <div className="w-0.5 h-3 bg-white/70 rounded-full" />
                          </div>

                          {/* Clip Body Content (Drag handle indicator) */}
                          <div className="relative flex-1 px-1.5 flex flex-col justify-between h-full py-1 min-w-0 pointer-events-none overflow-hidden">
                            {clip.clipType !== 'image' && !clip.layerRole && !clip.shapeConfig && !clip.muted && !clip.audioExtracted && clip.videoUrl && (
                              <AudioClipWaveform
                                url={clip.videoUrl}
                                start={clip.start || 0}
                                end={clip.end || 0}
                                duration={0}
                                volume={clip.volume ?? 1}
                                volumeKeyframes={clip.keyframes?.volume || []}
                                speed={clip.speed || 1}
                                variant="video"
                              />
                            )}
                            <div className="flex items-center justify-between text-[10px]">
                              <div className="flex items-center gap-1 min-w-0">
                                <Move className="w-2.5 h-2.5 text-slate-400 opacity-60 shrink-0" />
                                {clip.layerRole === 'logo' && (
                                  <span className="px-1 rounded bg-fuchsia-500/40 text-fuchsia-100 font-bold text-[8px] shrink-0">
                                    Logo
                                  </span>
                                )}
                                {(clip.layerRole === 'element' || clip.shapeConfig || String(clip.id || '').startsWith('elem_')) && (
                                  <span className="px-1 rounded bg-cyan-500/40 text-cyan-100 font-bold text-[8px] shrink-0">
                                    Objeto
                                  </span>
                                )}
                                {clip.layerRole === 'background' && (
                                  <span className="px-1 rounded bg-amber-500/40 text-amber-100 font-bold text-[8px] shrink-0">
                                    Fundo
                                  </span>
                                )}
                                <span className="font-bold text-white truncate text-[10px]">
                                  {clip.videoName ? clip.videoName.slice(0, 16) : `Trecho`}
                                </span>
                                {speed !== 1.0 && (
                                  <span className="px-1 rounded bg-amber-500/40 text-amber-200 font-bold text-[8px]">
                                    {speed}x
                                  </span>
                                )}
                                {scale !== 100 && (
                                  <span className="px-1 rounded bg-cyan-500/40 text-cyan-200 font-bold text-[8px]">
                                    {scale}%
                                  </span>
                                )}
                                {clip.enhancement && clip.enhancement !== 'none' && (
                                  <span className="px-1 rounded bg-emerald-500/40 text-emerald-200 font-bold text-[8px]">
                                    ✨
                                  </span>
                                )}
                              </div>
                              <span className="font-mono text-indigo-200 font-semibold truncate ml-1 text-[9px]">
                                {formatHMS(clip.clipDur)}
                              </span>
                            </div>

                            <div className="flex items-center justify-between font-mono text-[8px] text-slate-300 opacity-80">
                              <span>{formatTime(effectiveStart)}</span>
                              <span>{formatTime(effectiveStart + clip.clipDur)}</span>
                            </div>
                          </div>

                          {/* Right Trim Handle (arrastar para encurtar/esticar fim) */}
                          <div
                            onPointerDown={(e) => handleEdgeTrimPointerDown(e, clip, 'right')}
                            className="w-2.5 h-full rounded-r bg-indigo-500/30 hover:bg-cyan-400 group-hover:bg-indigo-400/80 cursor-ew-resize flex items-center justify-center shrink-0 z-30 transition"
                            title="Arrastar borda final para ajustar corte do fim"
                          >
                            <div className="w-0.5 h-3 bg-white/70 rounded-full" />
                          </div>
                        </div>

                        {/* Transition Span Between Consecutive Clips OR End-of-Video Outro on Last Clip of Main Track */}
                        {(idx < trackClips.length - 1 || ((track.id || 'track_1') === 'track_1' && idx === trackClips.length - 1)) && (() => {
                          const isEndOutro = idx === trackClips.length - 1;
                          const nextClip = !isEndOutro ? trackClips[idx + 1] : null;
                          const hasTr = isEndOutro
                            ? Boolean(transitions?.outroEffect && transitions.outroEffect !== 'none')
                            : Boolean(clip.transitionToNext && clip.transitionToNext !== 'none');
                          const trDur = isEndOutro
                            ? (Number(transitions?.outroDuration) || 1.5)
                            : (Number(clip.transitionDuration) || 0.5);
                          const cutPct = ((clip.timelineStart + clip.clipDur) / timelineViewDuration) * 100;
                          const trWidthPct = timelineViewDuration > 0 ? (trDur / timelineViewDuration) * 100 : 0;
                          const menuKey = isEndOutro ? '__outro__' : clip.id;
                          const isMenuOpen = transitionMenuClipId === menuKey;

                          return (
                            <div
                              onPointerDown={(e) => e.stopPropagation()}
                              className="absolute top-1/2 pointer-events-auto flex items-center justify-center"
                              style={{
                                left: `${cutPct}%`,
                                width: hasTr ? `${trWidthPct}%` : undefined,
                                minWidth: hasTr ? '26px' : undefined,
                                transform: 'translate(-50%, -50%)',
                                zIndex: isMenuOpen ? 50 : 30
                              }}
                            >
                              {hasTr ? (
                                <div className="relative w-full h-5 rounded-md bg-amber-500/90 hover:bg-amber-400 border border-amber-200 shadow-md flex items-center justify-between px-0.5 text-slate-950 transition">
                                  {/* Left resize handle */}
                                  {!isEndOutro && (
                                    <div
                                      onPointerDown={(e) => handleTransitionResizeStart(e, clip, nextClip, 'left')}
                                      className="w-1 h-3.5 rounded-sm bg-slate-950/35 hover:bg-slate-950/80 cursor-ew-resize shrink-0"
                                      title="Arraste para ajustar duração da transição"
                                    />
                                  )}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedClipId(clip.id);
                                      if (isMenuOpen) {
                                        setTransitionMenuClipId(null);
                                      } else {
                                        const r = e.currentTarget.getBoundingClientRect();
                                        setTransitionMenuPos({
                                          x: Math.max(12, Math.min(window.innerWidth - 236, r.left + r.width / 2 - 112)),
                                          y: Math.max(12, r.top - 8)
                                        });
                                        setTransitionMenuClipId(menuKey);
                                      }
                                    }}
                                    className="flex-1 flex items-center justify-center gap-0.5 text-[8px] font-extrabold cursor-pointer truncate px-0.5"
                                    title={isEndOutro ? `Fim de Vídeo: ${transitions.outroEffect} (${trDur.toFixed(1)}s)` : `Transição: ${clip.transitionToNext} (${trDur.toFixed(1)}s) — Clique para editar ou remover`}
                                  >
                                    <span>{trDur.toFixed(1)}s</span>
                                  </button>
                                  {/* Right resize handle */}
                                  {!isEndOutro && (
                                    <div
                                      onPointerDown={(e) => handleTransitionResizeStart(e, clip, nextClip, 'right')}
                                      className="w-1 h-3.5 rounded-sm bg-slate-950/35 hover:bg-slate-950/80 cursor-ew-resize shrink-0"
                                      title="Arraste para ajustar duração da transição"
                                    />
                                  )}
                                </div>
                              ) : (() => {
                                const effectiveScreenPct = widthPercent * (zoomLevel > 1 ? zoomLevel : 1);
                                const isCompact = !isEndOutro && effectiveScreenPct < 2.4;
                                return (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedClipId(clip.id);
                                      if (isMenuOpen) {
                                        setTransitionMenuClipId(null);
                                      } else {
                                        const r = e.currentTarget.getBoundingClientRect();
                                        setTransitionMenuPos({
                                          x: Math.max(12, Math.min(window.innerWidth - 236, r.left + r.width / 2 - 112)),
                                          y: Math.max(12, r.top - 8)
                                        });
                                        setTransitionMenuClipId(menuKey);
                                      }
                                    }}
                                    className={
                                      isCompact
                                        ? 'w-2 h-4 rounded-full bg-slate-700/80 hover:bg-cyan-500 border border-slate-500/70 transition cursor-pointer'
                                        : 'w-5 h-5 rounded-full flex items-center justify-center border shadow-lg transition cursor-pointer bg-slate-800 hover:bg-slate-700 border-slate-600 text-slate-300'
                                    }
                                    title={isEndOutro ? 'Adicionar transição de saída (fim de vídeo)' : 'Clique para adicionar ou editar transição (dica: dê zoom para ampliar trechos curtos)'}
                                  >
                                    {!isCompact && <ArrowRightLeft className="w-2.5 h-2.5" />}
                                  </button>
                                );
                              })()}

                            </div>
                          );
                        })()}
                      </React.Fragment>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {/* Audio Track Lanes (Multi-track CapCut style) */}
          {(audioTracks.length > 0 ? audioTracks : [{ id: 'atrack_1', name: 'Áudio 1', muted: false }]).map((aTrack, aIdx) => {
            const trackAudioClips = audioClips.length > 0
              ? audioClips.filter(ac => (ac.audioTrackId || (audioTracks[0]?.id || 'atrack_1')) === aTrack.id || (aIdx === 0 && !ac.audioTrackId))
              : (aIdx === 0 && audioTrack?.url ? [{
                  id: 'legacy_audio',
                  audioTrackId: aTrack.id,
                  name: audioTrack.name || 'Trilha Sonora',
                  url: audioTrack.url,
                  path: audioTrack.path,
                  duration: audioTrack.duration || projectDuration || 10,
                  start: 0,
                  end: audioTrack.duration || projectDuration || 10,
                  timelineStart: audioTrack.timelineStart || 0,
                  volume: 1,
                  speed: 1,
                  fadeIn: 0,
                  fadeOut: 0,
                  muted: false
                }] : []);

            return (
              <div
                key={aTrack.id}
                data-audio-track-id={aTrack.id}
                className={`h-14 relative px-1 py-1 flex items-center bg-slate-950/40 border-t border-slate-800/80 shrink-0 ${
                  aTrack.muted ? 'opacity-50' : ''
                }`}
              >
                {trackAudioClips.length === 0 ? (
                  <div
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (onImportToAudioTrack) {
                        onImportToAudioTrack(aTrack.id);
                      } else {
                        setActiveTab('audio');
                      }
                    }}
                    className="w-full h-full rounded border border-dashed border-slate-800/80 flex items-center justify-center text-[10px] text-slate-400 hover:text-emerald-300 hover:border-emerald-500/50 cursor-pointer transition"
                  >
                    + {aTrack.name || `Áudio ${aIdx + 1}`} — Clique para importar áudio ou música
                  </div>
                ) : (
                  trackAudioClips.map((ac) => {
                    const aStart = ac.timelineStart || 0;
                    const aSpeed = ac.speed || 1;
                    const aSourceDur = Math.max(0.1, (ac.end || ac.duration || projectDuration || 10) - (ac.start || 0));
                    const aDur = aSourceDur / aSpeed;
                    const leftPct = Math.max(0, (aStart / timelineViewDuration) * 100);
                    const widthPct = Math.max(2, Math.min(100 - leftPct, (aDur / timelineViewDuration) * 100));
                    const isSelected = ac.id === selectedAudioClipId;

                    return (
                      <div
                        key={ac.id}
                        onPointerDown={(e) => handleAudioClipDragStart(e, ac)}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedClipId(null);
                          setSelectedSubtitleId(null);
                          setSelectedAudioClipId(ac.id);
                          setActiveTab('audio');
                        }}
                        style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                        className={`absolute top-1 bottom-1 rounded-md overflow-hidden select-none cursor-grab active:cursor-grabbing group transition-shadow ${
                          isSelected
                            ? 'bg-emerald-950/90 border-2 border-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.4)] z-10'
                            : 'bg-gradient-to-r from-emerald-900/80 to-emerald-950/80 border border-emerald-500/60 hover:border-emerald-400'
                        }`}
                      >
                        <AudioClipWaveform
                          url={ac.url || ac.path}
                          start={ac.start || 0}
                          end={ac.end || ac.duration || aSourceDur}
                          duration={ac.duration || aSourceDur}
                          volume={ac.muted ? 0 : (ac.volume ?? 1)}
                          volumeKeyframes={ac.muted ? [] : (ac.keyframes?.volume || [])}
                          fadeIn={ac.fadeIn || 0}
                          fadeOut={ac.fadeOut || 0}
                          speed={aSpeed}
                        />

                        <div
                          onPointerDown={(e) => handleAudioTrimStart(e, ac, 'left')}
                          title="Ajustar início do áudio"
                          className="absolute left-0 top-0 bottom-0 w-2.5 bg-emerald-400/25 hover:bg-emerald-400/80 border-l-2 border-emerald-300/70 cursor-ew-resize z-20 transition"
                        />

                        <div
                          onPointerDown={(e) => handleAudioTrimStart(e, ac, 'right')}
                          title="Ajustar fim do áudio"
                          className="absolute right-0 top-0 bottom-0 w-2.5 bg-emerald-400/25 hover:bg-emerald-400/80 border-r-2 border-emerald-300/70 cursor-ew-resize z-20 transition"
                        />

                        <div className="relative z-10 h-full px-2.5 flex items-center justify-between gap-1 text-[10px] text-emerald-100 font-semibold pointer-events-none">
                          <div className="flex items-center gap-1.5 truncate min-w-0">
                            <Music className="w-3 h-3 text-emerald-300 shrink-0" />
                            <span className="truncate drop-shadow">{ac.name || 'Áudio'}</span>
                          </div>

                          <div className="flex items-center gap-1 shrink-0 pointer-events-auto">
                            <span className="px-1 py-0.5 rounded bg-slate-950/75 text-amber-300 font-mono text-[8px]">
                              {ac.muted
                                ? '0%'
                                : ac.keyframes?.volume?.length > 0
                                ? `◆ ${Math.round(evaluateKeyframes(ac.keyframes.volume, Math.max(0, currentTime - aStart), ac.volume ?? 1) * 100)}%`
                                : `${Math.round((ac.volume ?? 1) * 100)}%`}
                            </span>
                            {Math.abs(aSpeed - 1) > 0.01 && (
                              <span className="px-1 py-0.5 rounded bg-slate-950/75 text-cyan-300 font-mono text-[8px]">
                                {aSpeed.toFixed(1)}x
                              </span>
                            )}
                            {(ac.fadeIn > 0 || ac.fadeOut > 0) && (
                              <span className="px-1 py-0.5 rounded bg-slate-950/75 text-emerald-300 font-mono text-[8px]">
                                F
                              </span>
                            )}
                            <span className="font-mono text-emerald-300 text-[9px] hidden sm:inline">
                              {formatHMS(aDur)}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            );
          })}
          <div
            onClick={handleAddAudioTrack}
            className="h-7 border-t border-slate-800/50 bg-slate-950/20 hover:bg-slate-900/40 flex items-center justify-center text-[10px] text-slate-500 hover:text-emerald-300 cursor-pointer transition shrink-0"
          >
            + Clique ou arraste um áudio para baixo para criar nova faixa de áudio
          </div>

          {/* Magnetic Snap Guide Vertical Line */}
          {snapGuideTime !== null && timelineViewDuration > 0 && (
            <div
              className="absolute top-0 bottom-0 pointer-events-none z-35 w-[1.5px] bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.9)]"
              style={{ left: `${(snapGuideTime / timelineViewDuration) * 100}%` }}
            />
          )}

          {/* GLOBAL NEEDLE / SCRUBBER (Agulha Amarela atravessando todas as camadas) */}
          {timelineViewDuration > 0 && (
            <div
              className="absolute top-0 bottom-0 -translate-x-1/2 pointer-events-none z-40 transition-none flex flex-col items-center"
              style={{ left: `${currentPercent}%` }}
            >
              {/* Needle Head */}
              <div className="w-3.5 h-3.5 -mt-0.5 bg-amber-400 rounded-sm shadow-md border border-amber-200 rotate-45 shrink-0" />
              {/* Needle Line down across all tracks */}
              <div className="w-[2px] flex-1 bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.9)]" />
            </div>
          )}
          </div>
        </div>
      </div>

      {/* Bottom helper text */}
      <div className="px-4 py-1 bg-[#090b12] border-t border-slate-800/80 flex items-center justify-between text-[10px] text-slate-500 shrink-0">
        <span className="truncate">
          💡 <strong>Arraste para cima</strong> para criar nova camada automaticamente. <strong>Arraste para os lados</strong> para posicionar no tempo.
        </span>
        <span className="font-mono text-slate-400 shrink-0 ml-2">
          Cursor: <strong className="text-amber-400">{formatTime(currentTime)}</strong> / {formatTime(projectDuration)}
        </span>
      </div>

      {/* Floating Fixed Transition Popover (never clipped by timeline scrollbars) */}
      {transitionMenuClipId && (() => {
        const isOutroMenu = transitionMenuClipId === '__outro__';
        const trClip = isOutroMenu ? null : clipsWithTimeline.find(c => c.id === transitionMenuClipId);
        if (!isOutroMenu && !trClip) return null;
        const hasTr = isOutroMenu
          ? (transitions?.outroEffect && transitions.outroEffect !== 'none')
          : (trClip.transitionToNext && trClip.transitionToNext !== 'none');
        const trDur = isOutroMenu
          ? (Number(transitions?.outroDuration) || 1.5)
          : (Number(trClip.transitionDuration) || 0.5);
        return (
          <div
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              left: `${transitionMenuPos.x}px`,
              bottom: `${Math.max(12, window.innerHeight - transitionMenuPos.y)}px`
            }}
            className="fixed w-56 bg-slate-900 border border-amber-500/60 rounded-xl shadow-2xl p-2.5 z-50 space-y-2 text-xs"
          >
            <div className="flex items-center justify-between">
              <span className="font-bold text-amber-300 text-[11px]">
                {isOutroMenu ? 'Fim de Vídeo (Saída)' : 'Editar Transição'}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setTransitionMenuClipId(null);
                    setActiveTab('transitions');
                  }}
                  className="text-[10px] text-cyan-300 hover:underline cursor-pointer"
                >
                  Mais efeitos →
                </button>
                <button
                  type="button"
                  onClick={() => setTransitionMenuClipId(null)}
                  className="text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1">
              {(isOutroMenu
                ? [
                    { id: 'fade_black', label: 'Fade Preto' },
                    { id: 'fade_white', label: 'Fade Branco' },
                    { id: 'zoom_out', label: 'Zoom Out' },
                    { id: 'vignette_close', label: 'Cinema' },
                    { id: 'none', label: 'Nenhuma' }
                  ]
                : [
                    ...getTopTransitions(5).map(t => ({
                      id: t.id,
                      label: t.name.split(' (')[0]
                    })),
                    { id: 'none', label: 'Nenhuma' }
                  ]
              ).map(opt => {
                const isSelectedOpt = isOutroMenu
                  ? (transitions?.outroEffect || 'none') === opt.id
                  : (trClip.transitionToNext || 'none') === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    title={opt.label}
                    onClick={() => {
                      if (isOutroMenu) {
                        setTransitions(prev => ({
                          ...prev,
                          outroEffect: opt.id,
                          outroDuration: prev?.outroDuration ?? 1.5
                        }));
                        if (opt.id === 'none') setTransitionMenuClipId(null);
                      } else {
                        toggleTransition(trClip.id, opt.id);
                        if (opt.id === 'none') setTransitionMenuClipId(null);
                      }
                    }}
                    className={`px-1.5 py-1 rounded text-[10px] font-semibold border cursor-pointer transition truncate ${
                      isSelectedOpt
                        ? 'bg-amber-500 text-slate-950 border-amber-300 font-bold'
                        : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {hasTr && (
              <div className="space-y-1.5 pt-1 border-t border-slate-800">
                <div className="flex items-center justify-between text-[10px] text-slate-300">
                  <span>Duração</span>
                  <span className="font-mono text-amber-300 font-bold">{trDur.toFixed(1)}s</span>
                </div>
                <input
                  type="range"
                  min="0.1"
                  max="5.0"
                  step="0.1"
                  value={trDur}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (isOutroMenu) {
                      setTransitions(prev => ({ ...prev, outroDuration: v }));
                    } else {
                      setClips(prev => prev.map(c => c.id === trClip.id ? { ...c, transitionDuration: v } : c));
                    }
                  }}
                  className="w-full h-1.5 bg-slate-800 rounded-lg cursor-pointer accent-amber-400"
                />
                <div className="flex items-center gap-1">
                  {[0.5, 1.0, 1.5, 2.5].map(sec => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => {
                        if (isOutroMenu) {
                          setTransitions(prev => ({ ...prev, outroDuration: sec }));
                        } else {
                          setClips(prev => prev.map(c => c.id === trClip.id ? { ...c, transitionDuration: sec } : c));
                        }
                      }}
                      className={`flex-1 py-0.5 rounded text-[9px] font-mono border cursor-pointer ${
                        Math.abs(trDur - sec) < 0.05
                          ? 'bg-amber-500/30 border-amber-400 text-amber-200 font-bold'
                          : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white'
                      }`}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* Right-click Clip Context Menu */}
      {contextMenu && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }}
          className="fixed z-50 w-56 bg-[#131826] border border-slate-700/90 rounded-xl shadow-2xl py-1.5 text-xs text-slate-200 backdrop-blur-md"
        >
          <button
            type="button"
            onClick={() => {
              const target = contextMenu.clip;
              setContextMenu(null);
              setReplaceTargetClip(target);
            }}
            className="w-full px-3 py-2 text-left hover:bg-indigo-600/30 hover:text-white flex items-center gap-2.5 cursor-pointer font-semibold text-cyan-300"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Substituir Mídia...</span>
          </button>

          {selectedClipIds.length >= 2 && onRemixClips && (
            <button
              type="button"
              disabled={isRemixing}
              onClick={() => {
                const ids = [...selectedClipIds];
                setContextMenu(null);
                onRemixClips(ids);
              }}
              className="w-full px-3 py-2 text-left hover:bg-purple-600/30 hover:text-white flex items-center gap-2.5 cursor-pointer font-semibold text-purple-300 disabled:opacity-50"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>{isRemixing ? 'Remixando...' : `Remixar / Juntar (${selectedClipIds.length})`}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              const tid = contextMenu.clip?.trackId || 'track_1';
              setContextMenu(null);
              handleCloseGapsOnTrack(tid);
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-emerald-950/60 text-emerald-300 flex items-center gap-2.5 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Juntar Espaços da Faixa</span>
          </button>

          <div className="my-1 border-t border-slate-800" />

          <button
            type="button"
            onClick={() => {
              setContextMenu(null);
              handleCloneActiveSelection();
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-slate-800 flex items-center justify-between cursor-pointer"
          >
            <span className="flex items-center gap-2.5"><Copy className="w-3.5 h-3.5 text-slate-400" />Clonar</span>
            <span className="text-[10px] font-mono text-slate-500">Ctrl+D</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const ids = selectedClipIds.length > 1 ? selectedClipIds : [contextMenu.clip.id];
              setContextMenu(null);
              handleCopyClips(ids);
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-slate-800 flex items-center justify-between cursor-pointer"
          >
            <span className="flex items-center gap-2.5"><Copy className="w-3.5 h-3.5 text-slate-400" />Copiar</span>
            <span className="text-[10px] font-mono text-slate-500">Ctrl+C</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const ids = selectedClipIds.length > 1 ? selectedClipIds : [contextMenu.clip.id];
              setContextMenu(null);
              handleCutClips(ids);
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-slate-800 flex items-center justify-between cursor-pointer"
          >
            <span className="flex items-center gap-2.5"><Scissors className="w-3.5 h-3.5 text-slate-400" />Recortar</span>
            <span className="text-[10px] font-mono text-slate-500">Ctrl+X</span>
          </button>

          <button
            type="button"
            disabled={clipboardClips.length === 0}
            onClick={() => {
              setContextMenu(null);
              handlePasteClips();
            }}
            className={`w-full px-3 py-1.5 text-left flex items-center justify-between ${
              clipboardClips.length > 0 ? 'hover:bg-slate-800 cursor-pointer' : 'opacity-40 cursor-not-allowed'
            }`}
          >
            <span className="flex items-center gap-2.5"><Clipboard className="w-3.5 h-3.5 text-slate-400" />Colar na Agulha</span>
            <span className="text-[10px] font-mono text-slate-500">Ctrl+V</span>
          </button>

          <div className="my-1 border-t border-slate-800" />

          <button
            type="button"
            onClick={() => {
              setContextMenu(null);
              handleDeleteActiveSelection(true);
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-rose-950/60 text-rose-400 flex items-center justify-between cursor-pointer"
          >
            <span className="flex items-center gap-2.5"><Trash2 className="w-3.5 h-3.5" />Excluir</span>
            <span className="text-[10px] font-mono text-rose-500/70">Del</span>
          </button>
        </div>
      )}

      {/* Replace Media Modal (Preserves Scale, Blur, Borders, Transitions & Position) */}
      {replaceTargetClip && (
        <div
          onClick={() => !isReplacingUpload && setReplaceTargetClip(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-[#141824] border border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[80vh]"
          >
            <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <RefreshCw className="w-4 h-4 text-cyan-400" />
                  Substituir Mídia
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Mantém posição, escala, bordas, desfoque de fundo e transições de{' '}
                  <strong className="text-slate-200">{replaceTargetClip.videoName || 'trecho'}</strong>.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReplaceTargetClip(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 overflow-y-auto">
              <input
                ref={replaceFileInputRef}
                type="file"
                accept="video/*,image/*"
                className="hidden"
                onChange={handleUploadReplacementFile}
              />
              <button
                type="button"
                disabled={isReplacingUpload}
                onClick={() => replaceFileInputRef.current?.click()}
                className="w-full py-2.5 px-3 rounded-xl border-2 border-dashed border-cyan-500/40 hover:border-cyan-400 bg-cyan-950/20 text-cyan-200 font-bold text-xs flex items-center justify-center gap-2 cursor-pointer transition"
              >
                <Upload className="w-4 h-4" />
                <span>{isReplacingUpload ? 'Enviando arquivo...' : 'Enviar Nova Foto/Vídeo do Computador'}</span>
              </button>

              {mediaList.filter(m => m.type === 'image' || m.type === 'video').length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold text-slate-400">Ou escolha uma mídia já carregada no projeto:</p>
                  <div className="grid grid-cols-2 gap-2 max-h-60 overflow-y-auto pr-1">
                    {mediaList
                      .filter(m => m.type === 'image' || m.type === 'video')
                      .map((m, i) => (
                        <button
                          key={m.id || i}
                          type="button"
                          onClick={() => applyReplaceClipMedia(replaceTargetClip, m)}
                          className="p-2 rounded-lg bg-slate-900/90 hover:bg-indigo-950/60 border border-slate-800 hover:border-indigo-500/60 flex items-center gap-2 text-left cursor-pointer transition"
                        >
                          {m.type === 'image' ? (
                            <img src={m.url} alt={m.name} className="w-10 h-10 object-cover rounded bg-black shrink-0" />
                          ) : (
                            <div className="w-10 h-10 rounded bg-slate-800 flex items-center justify-center shrink-0">
                              <Film className="w-4 h-4 text-indigo-400" />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="text-[11px] font-semibold text-slate-200 truncate">{m.name}</p>
                            <p className="text-[9px] text-slate-500">{m.type === 'image' ? 'Foto' : 'Vídeo'}</p>
                          </div>
                        </button>
                      ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
