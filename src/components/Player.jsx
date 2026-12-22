import React, { useRef, useState, useEffect } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  Maximize2,
  Check,
  ChevronDown,
  Monitor,
  Eye,
  EyeOff,
  Layers,
  Music
} from 'lucide-react';
import { evaluateKeyframes } from '../utils/keyframeHelper.js';
import { computeClipAnimationFrame } from '../utils/animationsCatalog.js';
import { formatTimecode } from '../utils/timeFormat.js';

function isImageClip(clip) {
  if (!clip) return false;
  if (clip.clipType === 'image') return true;
  const target = clip.videoUrl || clip.videoName || '';
  return /\.(jpg|jpeg|png|webp|gif)(\?.*)?$/i.test(target);
}

// Shared Web Audio API context & decoded AudioBuffer cache for sample-accurate playback
let sharedAudioCtx = null;
const decodedAudioCache = new Map(); // url -> Promise<AudioBuffer> | AudioBuffer

function getSharedAudioContext() {
  if (!sharedAudioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) sharedAudioCtx = new Ctx();
  }
  return sharedAudioCtx;
}

function loadDecodedAudioBuffer(url) {
  if (!url) return Promise.resolve(null);
  const cached = decodedAudioCache.get(url);
  if (cached) return Promise.resolve(cached);

  const ctx = getSharedAudioContext();
  if (!ctx) return Promise.resolve(null);

  const promise = fetch(url)
    .then(res => res.arrayBuffer())
    .then(buf => ctx.decodeAudioData(buf))
    .then(audioBuf => {
      decodedAudioCache.set(url, audioBuf);
      return audioBuf;
    })
    .catch(() => {
      decodedAudioCache.delete(url);
      return null;
    });
  decodedAudioCache.set(url, promise);
  return promise;
}

function AudioTrackChannel({ track, clips, currentTime, isPlaying, audioVolume, duckFactor = 1.0 }) {
  const audioRef = useRef(null);
  const prevAudioClipIdRef = useRef(null);
  const lastAudioSeekTimeRef = useRef(0);
  const pendingAudioSyncRef = useRef(null);
  const [bufferVersion, setBufferVersion] = useState(0);
  const webNodeRef = useRef(null); // { source, gain, clipId, url, startCtxTime, startTimelineTime, startSrcTime, speed }

  const stopWebAudioNode = () => {
    if (webNodeRef.current) {
      try { webNodeRef.current.source.stop(); } catch {}
      try { webNodeRef.current.source.disconnect(); } catch {}
      try { webNodeRef.current.gain.disconnect(); } catch {}
      webNodeRef.current = null;
    }
  };

  useEffect(() => {
    return () => stopWebAudioNode();
  }, []);

  useEffect(() => {
    const audioEl = audioRef.current;

    if (track?.muted) {
      stopWebAudioNode();
      if (audioEl && !audioEl.paused) audioEl.pause();
      prevAudioClipIdRef.current = null;
      return;
    }

    const activeAudio = clips.find((ac) => {
      if (!ac?.url || ac.muted) return false;
      const aStart = ac.timelineStart ?? 0;
      const aDur = Math.max(0.05, (ac.end - ac.start) / (ac.speed || 1.0));
      return currentTime >= aStart - 0.02 && currentTime <= aStart + aDur;
    });

    if (!activeAudio) {
      stopWebAudioNode();
      if (audioEl && !audioEl.paused) audioEl.pause();
      prevAudioClipIdRef.current = null;
      return;
    }

    const speed = activeAudio.speed || 1.0;
    const aStart = activeAudio.timelineStart ?? 0;
    const aDur = Math.max(0.05, (activeAudio.end - activeAudio.start) / speed);
    const elapsedInClip = Math.max(0, currentTime - aStart);
    const targetSrcTime = activeAudio.start + elapsedInClip * speed;

    const baseVol = activeAudio.volume !== undefined ? activeAudio.volume : audioVolume;
    let vol = evaluateKeyframes(activeAudio.keyframes?.volume, elapsedInClip, baseVol);
    const fIn = activeAudio.fadeIn || 0;
    const fOut = activeAudio.fadeOut || 0;
    if (fIn > 0 && elapsedInClip < fIn) {
      vol *= Math.max(0, elapsedInClip / fIn);
    }
    const remainingInClip = Math.max(0, aDur - elapsedInClip);
    if (fOut > 0 && remainingInClip < fOut) {
      vol *= Math.max(0, remainingInClip / fOut);
    }
    const clampedGain = Math.min(2, Math.max(0, vol * duckFactor));

    // Check if decoded AudioBuffer is ready for sample-accurate Web Audio playback
    const cached = decodedAudioCache.get(activeAudio.url);
    const decodedBuf = cached && typeof cached.getChannelData === 'function' ? cached : null;
    if (!cached) {
      loadDecodedAudioBuffer(activeAudio.url).then(buf => {
        if (buf) setBufferVersion(v => v + 1);
      });
    }

    if (decodedBuf) {
      // Web Audio sample-accurate mode: pause fallback <audio> if active
      if (audioEl && !audioEl.paused) audioEl.pause();

      if (!isPlaying) {
        stopWebAudioNode();
        prevAudioClipIdRef.current = activeAudio.id;
        return;
      }

      const ctx = getSharedAudioContext();
      if (ctx && ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      const curNode = webNodeRef.current;
      let needRestart = !curNode || curNode.url !== activeAudio.url || Math.abs(curNode.speed - speed) > 0.01;
      if (!needRestart && curNode) {
        const expectedSrcTime = curNode.startSrcTime + (ctx.currentTime - curNode.startCtxTime) * curNode.speed;
        const drift = Math.abs(expectedSrcTime - targetSrcTime);
        if (drift > 0.06) {
          needRestart = true;
        }
      }

      if (needRestart && ctx) {
        stopWebAudioNode();
        const source = ctx.createBufferSource();
        source.buffer = decodedBuf;
        source.playbackRate.value = speed;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(clampedGain, ctx.currentTime);
        source.connect(gain);
        gain.connect(ctx.destination);
        const safeOffset = Math.max(0, Math.min(decodedBuf.duration - 0.01, targetSrcTime));
        try {
          source.start(0, safeOffset);
          webNodeRef.current = {
            source,
            gain,
            clipId: activeAudio.id,
            url: activeAudio.url,
            startCtxTime: ctx.currentTime,
            startTimelineTime: currentTime,
            startSrcTime: safeOffset,
            speed
          };
        } catch {}
      } else if (curNode && ctx) {
        curNode.clipId = activeAudio.id;
        try {
          curNode.gain.gain.setValueAtTime(clampedGain, ctx.currentTime);
        } catch {
          curNode.gain.gain.value = clampedGain;
        }
      }

      prevAudioClipIdRef.current = activeAudio.id;
      return;
    }

    // Fallback HTML5 <audio> while AudioBuffer is still decoding
    stopWebAudioNode();
    if (!audioEl) return;

    if (audioEl.dataset.srcUrl !== activeAudio.url) {
      audioEl.dataset.srcUrl = activeAudio.url;
      audioEl.src = activeAudio.url;
      audioEl.load();
    }

    audioEl.preservesPitch = true;
    if (Math.abs(audioEl.playbackRate - speed) > 0.01) {
      audioEl.playbackRate = speed;
    }

    const drift = Math.abs(audioEl.currentTime - targetSrcTime);
    const isNewAudio = prevAudioClipIdRef.current !== activeAudio.id;
    prevAudioClipIdRef.current = activeAudio.id;
    pendingAudioSyncRef.current = { targetSrcTime, speed };

    const nowMs = Date.now();
    const shouldSeek = !isPlaying || (isNewAudio && drift > 0.06) || (drift > 0.08 && nowMs - lastAudioSeekTimeRef.current > 250);
    if (audioEl.readyState >= 1 && shouldSeek && (!audioEl.seeking || isNewAudio)) {
      try {
        if (Math.abs(audioEl.currentTime - targetSrcTime) > 0.02) {
          audioEl.currentTime = targetSrcTime;
          lastAudioSeekTimeRef.current = nowMs;
        }
      } catch (e) { }
    }

    audioEl.volume = Math.min(1, clampedGain);

    if (isPlaying && audioEl.paused) {
      if (!audioEl.seeking) {
        audioEl.play().catch(() => { });
      }
    } else if (!isPlaying && !audioEl.paused) {
      audioEl.pause();
    }
  }, [currentTime, isPlaying, clips, track?.muted, audioVolume, bufferVersion, duckFactor]);

  return (
    <audio
      ref={audioRef}
      data-track-audio="true"
      className="hidden"
      preload="auto"
      onSeeked={(e) => {
        if (isPlaying && e.currentTarget.paused) {
          e.currentTarget.play().catch(() => { });
        }
      }}
      onLoadedMetadata={(e) => {
        const el = e.currentTarget;
        const pending = pendingAudioSyncRef.current;
        if (pending) {
          el.preservesPitch = true;
          el.playbackRate = pending.speed || 1.0;
          try {
            el.currentTime = pending.targetSrcTime || 0;
            lastAudioSeekTimeRef.current = Date.now();
          } catch (err) { }
        }
      }}
    />
  );
}

// Synchronized video layer for upper-track simultaneous clips (PiP / Split-screen)
function OverlayVideoLayer({
  clip,
  currentTime,
  isPlaying,
  muteOriginal,
  trackMuted,
  zIndex,
  isSelected,
  stageAspectRatio = 16 / 9,
  onPointerDown,
  onResizeStart
}) {
  const elRef = useRef(null);
  const lastSeekRef = useRef(0);
  const [mediaAspect, setMediaAspect] = useState(null);

  useEffect(() => {
    setMediaAspect(null);
  }, [clip?.videoUrl]);

  useEffect(() => {
    const el = elRef.current;
    if (!el || !clip) return;
    if (clip.videoUrl && !el.src.endsWith(clip.videoUrl)) {
      el.src = clip.videoUrl;
    }
    const clipTimelineStart = clip.timelineStart !== undefined ? clip.timelineStart : (clip.start || 0);
    const localElapsed = Math.max(0, currentTime - clipTimelineStart);
    const speed = clip.speed || 1.0;
    el.playbackRate = speed;
    const isMuted = muteOriginal || trackMuted || clip.muted || clip.audioExtracted;
    el.muted = Boolean(isMuted);
    const evalVol = evaluateKeyframes(clip.keyframes?.volume, localElapsed, clip.volume ?? 1);
    el.volume = isMuted ? 0 : Math.min(1, Math.max(0, evalVol));

    const targetSrcTime = Math.min(clip.end || 9999, (clip.start || 0) + localElapsed * speed);
    const drift = Math.abs(el.currentTime - targetSrcTime);
    const now = performance.now();
    if (!isPlaying || (drift > 0.3 && now - lastSeekRef.current > 250)) {
      el.currentTime = targetSrcTime;
      lastSeekRef.current = now;
    }

    if (isPlaying && el.paused) {
      el.play().catch(() => { });
    } else if (!isPlaying && !el.paused) {
      el.pause();
    }
  }, [clip, currentTime, isPlaying, muteOriginal, trackMuted]);

  const ovLocalTime = Math.max(0, currentTime - (clip.timelineStart !== undefined ? clip.timelineStart : (clip.start || 0)));
  const ovDur = Math.max(0.1, ((clip.end || 5) - (clip.start || 0)) / (clip.speed || 1.0));
  const scaleRatio = evaluateKeyframes(clip.keyframes?.scale, ovLocalTime, clip.scale || 100) / 100;
  const ovScaleX = clip.scaleX !== undefined ? clip.scaleX : 1;
  const ovScaleY = clip.scaleY !== undefined ? clip.scaleY : 1;
  const transX = evaluateKeyframes(clip.keyframes?.posX, ovLocalTime, clip.posX || 0);
  const transY = evaluateKeyframes(clip.keyframes?.posY, ovLocalTime, clip.posY || 0);

  // Entry / Exit animation for Object / Overlay clip
  const ovAnimIn = clip.animIn || 'none';
  const ovAnimOut = clip.animOut || 'none';
  const ovMaxSide = (ovAnimIn !== 'none' && ovAnimOut !== 'none') ? ovDur / 2 : ovDur;
  const ovAnimDur = Math.max(0.05, Math.min(ovMaxSide, clip.animDuration ?? 0.4));
  const ovInP = Math.min(1, ovLocalTime / ovAnimDur);
  const ovOutP = Math.min(1, Math.max(0, ovDur - ovLocalTime) / ovAnimDur);
  let animOpacity = 1;
  let animScale = 1;
  let animTx = 0;
  let animTy = 0;
  if (ovAnimIn !== 'none' && ovInP < 1) {
    if (ovAnimIn === 'fade') animOpacity *= ovInP;
    else if (ovAnimIn === 'pop') {
      const ease = 1 - Math.pow(1 - ovInP, 3);
      animScale *= 0.4 + 0.6 * ease + Math.sin(ovInP * Math.PI) * 0.08;
      animOpacity *= Math.min(1, ovInP * 2);
    } else if (ovAnimIn === 'slide-up') { animTy += (1 - ovInP) * 20; animOpacity *= ovInP; }
    else if (ovAnimIn === 'slide-down') { animTy -= (1 - ovInP) * 20; animOpacity *= ovInP; }
    else if (ovAnimIn === 'slide-left') { animTx += (1 - ovInP) * 25; animOpacity *= ovInP; }
    else if (ovAnimIn === 'slide-right') { animTx -= (1 - ovInP) * 25; animOpacity *= ovInP; }
  }
  if (ovAnimOut !== 'none' && ovOutP < 1) {
    if (ovAnimOut === 'fade') animOpacity *= ovOutP;
    else if (ovAnimOut === 'pop') { animScale *= 0.45 + 0.55 * ovOutP; animOpacity *= ovOutP; }
    else if (ovAnimOut === 'slide-up') { animTy -= (1 - ovOutP) * 20; animOpacity *= ovOutP; }
    else if (ovAnimOut === 'slide-down') { animTy += (1 - ovOutP) * 20; animOpacity *= ovOutP; }
  }

  const isImg = isImageClip(clip);
  const bw = clip.borderWidth || 0;
  const bc = clip.borderColor || '#FFFFFF';
  const frameStyle = {
    border: bw > 0 ? `${bw}px solid ${bc}` : undefined,
    boxShadow: clip.shadowEnabled ? '0 14px 36px rgba(0,0,0,0.65)' : undefined
  };

  return (
    <>
      {clip.blurBg && (
        <div className="absolute inset-0 overflow-hidden pointer-events-none" style={{ zIndex: zIndex - 1 }}>
          {isImg ? (
            <img
              src={clip.videoUrl}
              alt=""
              className="w-full h-full object-cover scale-110 brightness-75"
              style={{ filter: `blur(${clip.blurAmount ?? 25}px)` }}
            />
          ) : (
            <video
              src={clip.videoUrl}
              data-sync-play="true"
              muted
              loop
              playsInline
              className="w-full h-full object-cover scale-110 brightness-75"
              style={{ filter: `blur(${clip.blurAmount ?? 25}px)` }}
            />
          )}
        </div>
      )}
      <div
        style={{
          zIndex,
          opacity: animOpacity,
          transform: `translate(${transX + animTx}%, ${transY + animTy}%) scale(${scaleRatio * animScale * ovScaleX}, ${scaleRatio * animScale * ovScaleY})`
        }}
        className="absolute inset-0 flex items-center justify-center pointer-events-none select-none"
      >
        <div
          onPointerDown={(e) => onPointerDown(e, clip, true)}
          style={{
            ...(mediaAspect
              ? {
                  aspectRatio: `${mediaAspect}`,
                  width: mediaAspect < stageAspectRatio ? 'auto' : '100%',
                  height: mediaAspect < stageAspectRatio ? '100%' : 'auto',
                  maxWidth: '100%',
                  maxHeight: '100%'
                }
              : {
                  width: '100%',
                  height: '100%'
                }),
            ...frameStyle,
            ...(isSelected && !isPlaying
              ? {
                  outline: `${(1.5 / Math.max(0.05, Math.min(scaleRatio * animScale * ovScaleX, scaleRatio * animScale * ovScaleY))).toFixed(2)}px dashed rgba(34, 211, 238, 0.85)`,
                  outlineOffset: `${(4 / Math.max(0.05, Math.min(scaleRatio * animScale * ovScaleX, scaleRatio * animScale * ovScaleY))).toFixed(2)}px`
                }
              : {})
          }}
          className="relative flex items-center justify-center cursor-move pointer-events-auto box-border"
        >
          {isImg ? (
            <img
              src={clip.videoUrl}
              alt={clip.videoName || 'Imagem'}
              onLoad={(e) => {
                const { naturalWidth, naturalHeight } = e.currentTarget;
                if (naturalWidth && naturalHeight) setMediaAspect(naturalWidth / naturalHeight);
              }}
              className="w-full h-full object-contain pointer-events-none block"
            />
          ) : (
            <video
              ref={elRef}
              src={clip.videoUrl}
              playsInline
              onLoadedMetadata={(e) => {
                const { videoWidth, videoHeight } = e.currentTarget;
                if (videoWidth && videoHeight) setMediaAspect(videoWidth / videoHeight);
              }}
              className="w-full h-full object-contain pointer-events-none block"
            />
          )}
          {isSelected && !isPlaying && (
            <>
              {['nw', 'n', 'ne', 'w', 'e', 'sw', 's', 'se'].map(corner => {
                const effX = Math.max(0.05, scaleRatio * animScale * ovScaleX);
                const effY = Math.max(0.05, scaleRatio * animScale * ovScaleY);
                const posCls =
                  corner === 'nw' ? '-top-2.5 -left-2.5 cursor-nwse-resize' :
                    corner === 'n' ? '-top-2.5 left-1/2 cursor-ns-resize' :
                      corner === 'ne' ? '-top-2.5 -right-2.5 cursor-nesw-resize' :
                        corner === 'w' ? 'top-1/2 -left-2.5 cursor-ew-resize' :
                          corner === 'e' ? 'top-1/2 -right-2.5 cursor-ew-resize' :
                            corner === 'sw' ? '-bottom-2.5 -left-2.5 cursor-nesw-resize' :
                              corner === 's' ? '-bottom-2.5 left-1/2 cursor-ns-resize' :
                                '-bottom-2.5 -right-2.5 cursor-nwse-resize';
                const tx = (corner === 'n' || corner === 's') ? 'translate(-50%, 0) ' : (corner === 'w' || corner === 'e') ? 'translate(0, -50%) ' : '';
                return (
                  <div
                    key={corner}
                    onPointerDown={(e) => onResizeStart(e, clip, corner)}
                    style={{ transform: `${tx}scale(${(1 / effX).toFixed(4)}, ${(1 / effY).toFixed(4)})` }}
                    className={`absolute ${posCls} w-2.5 h-2.5 rounded-sm bg-cyan-400 border border-slate-950 shadow-md z-30`}
                    title={corner === 'w' || corner === 'e' ? 'Arraste para ajustar largura' : corner === 'n' || corner === 's' ? 'Arraste para ajustar altura' : 'Arraste para redimensionar'}
                  />
                );
              })}
            </>
          )}
        </div>
      </div>
    </>
  );
}

// Fast 60fps real-time 4-border interpolation (delogo) canvas for live playback & scrubbing
function LiveDelogoCanvas({ videoRef, region, isPlaying, currentTime }) {
  const canvasRef = useRef(null);
  const offscreenRef = useRef(null);
  const prevOutRef = useRef(null);
  const regionRef = useRef(region);
  regionRef.current = region;

  const drawFrame = () => {
    const video = videoRef?.current;
    const canvas = canvasRef.current;
    const r = regionRef.current;
    if (!video || !canvas || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;

    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const rx = Math.max(0.01, Math.min(0.98, Number(r.x) || 0));
    const ry = Math.max(0.01, Math.min(0.98, Number(r.y) || 0));
    const rw = Math.max(0.02, Math.min(0.99 - rx, Number(r.w) || 0.2));
    const rh = Math.max(0.02, Math.min(0.99 - ry, Number(r.h) || 0.2));

    const pad = 4;
    const sx = Math.max(0, Math.floor(rx * vw) - pad);
    const sy = Math.max(0, Math.floor(ry * vh) - pad);
    const sw = Math.min(vw - sx, Math.ceil(rw * vw) + pad * 2);
    const sh = Math.min(vh - sy, Math.ceil(rh * vh) + pad * 2);
    if (sw < 8 || sh < 8) return;

    const cw = Math.min(72, sw);
    const ch = Math.min(72, sh);
    if (canvas.width !== cw) {
      canvas.width = cw;
      prevOutRef.current = null;
    }
    if (canvas.height !== ch) {
      canvas.height = ch;
      prevOutRef.current = null;
    }

    if (!offscreenRef.current) offscreenRef.current = document.createElement('canvas');
    const off = offscreenRef.current;
    if (off.width !== cw) off.width = cw;
    if (off.height !== ch) off.height = ch;

    const octx = off.getContext('2d', { willReadFrequently: true });
    octx.drawImage(video, sx, sy, sw, sh, 0, 0, cw, ch);
    const d = octx.getImageData(0, 0, cw, ch).data;
    const out = octx.createImageData(cw, ch);
    const od = out.data;

    // Average a 3px border band on each edge so single moving pixels don't cause flickering streaks
    const band = 3;
    const topEdge = new Float32Array(cw * 3);
    const botEdge = new Float32Array(cw * 3);
    const leftEdge = new Float32Array(ch * 3);
    const rightEdge = new Float32Array(ch * 3);

    for (let x = 0; x < cw; x++) {
      let rt = 0, gt = 0, bt = 0, rb = 0, gb = 0, bb = 0;
      for (let b = 0; b < band; b++) {
        const it = (b * cw + x) * 4;
        const ib = ((ch - 1 - b) * cw + x) * 4;
        rt += d[it]; gt += d[it + 1]; bt += d[it + 2];
        rb += d[ib]; gb += d[ib + 1]; bb += d[ib + 2];
      }
      topEdge[x * 3] = rt / band; topEdge[x * 3 + 1] = gt / band; topEdge[x * 3 + 2] = bt / band;
      botEdge[x * 3] = rb / band; botEdge[x * 3 + 1] = gb / band; botEdge[x * 3 + 2] = bb / band;
    }
    for (let y = 0; y < ch; y++) {
      let rl = 0, gl = 0, bl = 0, rr = 0, gr = 0, brr = 0;
      for (let b = 0; b < band; b++) {
        const il = (y * cw + b) * 4;
        const ir = (y * cw + (cw - 1 - b)) * 4;
        rl += d[il]; gl += d[il + 1]; bl += d[il + 2];
        rr += d[ir]; gr += d[ir + 1]; brr += d[ir + 2];
      }
      leftEdge[y * 3] = rl / band; leftEdge[y * 3 + 1] = gl / band; leftEdge[y * 3 + 2] = bl / band;
      rightEdge[y * 3] = rr / band; rightEdge[y * 3 + 1] = gr / band; rightEdge[y * 3 + 2] = brr / band;
    }

    const prev = prevOutRef.current;
    const useTemporal = prev && prev.length === od.length;

    for (let y = 0; y < ch; y++) {
      const dyTop = y + 1;
      const dyBot = ch - y;
      const wTop = 1 / (dyTop * dyTop);
      const wBot = 1 / (dyBot * dyBot);
      const lIdx = y * 3;
      for (let x = 0; x < cw; x++) {
        const dxLeft = x + 1;
        const dxRight = cw - x;
        const wLeft = 1 / (dxLeft * dxLeft);
        const wRight = 1 / (dxRight * dxRight);
        const wSum = wTop + wBot + wLeft + wRight;
        const tIdx = x * 3;
        const idx = (y * cw + x) * 4;

        const rVal = (topEdge[tIdx] * wTop + botEdge[tIdx] * wBot + leftEdge[lIdx] * wLeft + rightEdge[lIdx] * wRight) / wSum;
        const gVal = (topEdge[tIdx + 1] * wTop + botEdge[tIdx + 1] * wBot + leftEdge[lIdx + 1] * wLeft + rightEdge[lIdx + 1] * wRight) / wSum;
        const bVal = (topEdge[tIdx + 2] * wTop + botEdge[tIdx + 2] * wBot + leftEdge[lIdx + 2] * wLeft + rightEdge[lIdx + 2] * wRight) / wSum;

        if (useTemporal) {
          od[idx] = prev[idx] * 0.6 + rVal * 0.4;
          od[idx + 1] = prev[idx + 1] * 0.6 + gVal * 0.4;
          od[idx + 2] = prev[idx + 2] * 0.6 + bVal * 0.4;
        } else {
          od[idx] = rVal;
          od[idx + 1] = gVal;
          od[idx + 2] = bVal;
        }
        od[idx + 3] = 255;
      }
    }
    prevOutRef.current = new Uint8ClampedArray(od);
    canvas.getContext('2d').putImageData(out, 0, 0);
  };

  useEffect(() => {
    if (!isPlaying) {
      prevOutRef.current = null;
      drawFrame();
      return;
    }
    let rafId = null;
    const tick = () => {
      drawFrame();
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [isPlaying]);

  useEffect(() => {
    if (!isPlaying) drawFrame();
  }, [currentTime, region.x, region.y, region.w, region.h, region.shape]);

  const br = region.shape === 'ellipse' ? '9999px' : region.shape === 'roundrect' ? '14px' : '2px';
  return (
    <canvas
      ref={canvasRef}
      style={{
        left: `${(region.x || 0) * 100}%`,
        top: `${(region.y || 0) * 100}%`,
        width: `${(region.w || 0.2) * 100}%`,
        height: `${(region.h || 0.2) * 100}%`,
        borderRadius: br
      }}
      className="absolute pointer-events-none"
    />
  );
}

export default function Player({
  videoUrl,
  currentTime,
  setCurrentTime,
  duration,
  subtitles = [],
  setSubtitles = () => { },
  selectedSubtitleId = null,
  setSelectedSubtitleId = () => { },
  subtitleStyle = {},
  setSubtitleStyle = () => { },
  muteOriginal = false,
  enhancement = 'none',
  targetAspect = 'auto',
  setTargetAspect = () => { },
  customAspectSize = { width: 1080, height: 1080 },
  setCustomAspectSize = () => { },
  videoInfo = null,
  videoRef,
  clips = [],
  setClips = () => { },
  selectedClipId = null,
  setSelectedClipId = () => { },
  tracks = [{ id: 'track_1', name: 'Faixa 1', visible: true, muted: false, locked: false }],
  logoOverlay = null,
  backgroundLayer = null,
  audioClips = [],
  audioTracks = [{ id: 'atrack_1', name: 'Áudio 1', muted: false, locked: false }],
  audioTrack = null,
  audioVolume = 1.0,
  autoDucking = 0,
  setSelectedAudioClipId = () => {},
  transitions = { fadeIn: 0, fadeOut: 0 },
  activeTab = '',
  selectedEraseRegionId = null,
  setSelectedEraseRegionId = () => {}
}) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [aspectMenuOpen, setAspectMenuOpen] = useState(false);
  const [transformHud, setTransformHud] = useState(null);
  const [mediaAspectMap, setMediaAspectMap] = useState({});
  const containerRef = useRef(null);
  const videoStageRef = useRef(null);
  const prevClipIdRef = useRef(null);

  // Auto-detect aspect ratio from video dimensions
  const isVideoVertical = videoInfo?.height > videoInfo?.width;
  const effectiveAspect = targetAspect === 'auto'
    ? (isVideoVertical ? '9:16' : '16:9')
    : targetAspect;
  const stageAspectRatio =
    effectiveAspect === '9:16' ? 9 / 16 :
    effectiveAspect === '1:1' ? 1 :
    effectiveAspect === '4:5' ? 4 / 5 :
    effectiveAspect === 'custom' ? ((customAspectSize?.width || 1080) / (customAspectSize?.height || 1080)) :
    16 / 9;

  // Find ALL active main video/object clips at current project time (bottom-to-top, supports multiple simultaneous objects on same track)
  const visibleTracks = tracks.filter(t => t.visible !== false);
  const activeVideoLayers = [];
  for (const t of visibleTracks) {
      const matches = clips.filter(clip => {
        if ((clip.trackId || 'track_1') !== t.id) return false;
        if (clip.layerRole === 'background' || clip.layerRole === 'logo') return false;
        const s = clip.timelineStart !== undefined ? clip.timelineStart : clip.start;
        const dur = (clip.end - clip.start) / (clip.speed || 1.0);
        return currentTime >= s && currentTime < (s + dur);
      });
      activeVideoLayers.push(...matches);
    }

  const mainClipsFallback = clips.filter(c => c.layerRole !== 'background' && c.layerRole !== 'logo');
    const activeClip = activeVideoLayers[0] || mainClipsFallback[0] || clips[0];
    const overlayVideoLayers = activeVideoLayers.slice(1);

    const isClipActiveAtNow = (clip) => {
      const s = clip.timelineStart !== undefined ? clip.timelineStart : (clip.start || 0);
      const dur = (clip.end - clip.start) / (clip.speed || 1.0);
      return currentTime >= s && currentTime < (s + dur);
    };

    // Live full-player preview for Magic Eraser (inpaint via debounced LaMa AI + instant CSS blur)
    const [liveErasePreviewUrl, setLiveErasePreviewUrl] = useState(null);
    const [isErasePreviewLoading, setIsErasePreviewLoading] = useState(false);
    const erasePreviewCacheRef = useRef(new Map());
    const activeEraseSourceTime = activeClip
      ? (activeClip.start || 0) + Math.max(0, (currentTime - (activeClip.timelineStart || 0)) * (activeClip.speed || 1.0))
      : 0;
    const activeEraseRegionsNow = (activeClip?.eraseRegions || []).filter((r) => {
      if (r.startTime === null || r.startTime === undefined || r.endTime === null || r.endTime === undefined) return true;
      return activeEraseSourceTime >= Number(r.startTime) && activeEraseSourceTime <= Number(r.endTime);
    });
    const activeInpaintRegions = activeEraseRegionsNow.filter(r => (r.mode || 'inpaint') === 'inpaint');
    const inpaintSig = JSON.stringify({
      p: activeClip?.videoPath || '',
      t: Number(activeEraseSourceTime.toFixed(2)),
      r: activeInpaintRegions
    });

    useEffect(() => {
      if (isPlaying || activeInpaintRegions.length === 0 || !activeClip?.videoPath) {
        setLiveErasePreviewUrl(null);
        setIsErasePreviewLoading(false);
        return;
      }
      const cached = erasePreviewCacheRef.current.get(inpaintSig);
      if (cached) {
        setLiveErasePreviewUrl(cached);
        setIsErasePreviewLoading(false);
        return;
      }
      let cancelled = false;
      const ac = new AbortController();
      const timer = setTimeout(async () => {
        setIsErasePreviewLoading(true);
        const reqTimeout = setTimeout(() => ac.abort(), 35000);
        try {
          const res = await fetch('/api/erase-preview', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: ac.signal,
            body: JSON.stringify({
              videoPath: activeClip.videoPath,
              timeSec: activeEraseSourceTime,
              regions: activeInpaintRegions
            })
          });
          if (!res.ok) return;
          const data = await res.json();
          if (!cancelled && data?.previewUrl) {
            const url = `${data.previewUrl}?t=${Date.now()}`;
            if (erasePreviewCacheRef.current.size > 40) {
              const firstKey = erasePreviewCacheRef.current.keys().next().value;
              erasePreviewCacheRef.current.delete(firstKey);
            }
            erasePreviewCacheRef.current.set(inpaintSig, url);
            setLiveErasePreviewUrl(url);
          }
        } catch {
        } finally {
          clearTimeout(reqTimeout);
          if (!cancelled) setIsErasePreviewLoading(false);
        }
      }, 250);
      return () => {
        cancelled = true;
        ac.abort();
        clearTimeout(timer);
      };
    }, [inpaintSig, isPlaying]);

    const visibleTrackIds = new Set(visibleTracks.map(t => t.id));
    const activeBgClip = clips.find(c =>
      c.layerRole === 'background' &&
      visibleTrackIds.has(c.trackId || 'track_1') &&
      isClipActiveAtNow(c)
    ) || null;

    const activeLogoClips = clips.filter(c =>
      c.layerRole === 'logo' &&
      visibleTrackIds.has(c.trackId || 'track_1') &&
      isClipActiveAtNow(c)
    );

    // All active subtitles at currentTime (supports multiple simultaneous texts/subtitles)
    const activeSubs = subtitles.filter(
      s => currentTime >= s.start && currentTime <= s.end
    );

    // Stop playback automatically if project becomes empty
    useEffect(() => {
      if (clips.length === 0 && audioClips.length === 0 && duration <= 0) {
        setIsPlaying(false);
      }
    }, [clips.length, audioClips.length, duration]);

    const previewWindowRef = useRef(null);
    const pendingSeekRef = useRef(null);
    const videoAudioNodesRef = useRef(null);
    const activeVideoGainRef = useRef(1.0);

    // Real-time CapCut-style Web Audio Noise Reduction + Voice Clarity + Volume Gain (>100% up to 400%)
    useEffect(() => {
      const denoise = activeClip?.denoiseLevel || 'none';
      const voiceEnh = activeClip?.voiceEnhance || 'none';
      const desiredGain = activeVideoGainRef.current;
      const el = videoRef?.current;
      if (!el) return;

      if (!videoAudioNodesRef.current && denoise === 'none' && voiceEnh === 'none' && desiredGain <= 1.0) return;

      try {
        if (!videoAudioNodesRef.current) {
          const AudioCtx = window.AudioContext || window.webkitAudioContext;
          if (!AudioCtx) return;
          const ctx = new AudioCtx();
          const source = ctx.createMediaElementSource(el);
          const highpass = ctx.createBiquadFilter();
          highpass.type = 'highpass';
          const lowpass = ctx.createBiquadFilter();
          lowpass.type = 'lowpass';
          const warmth = ctx.createBiquadFilter();
          warmth.type = 'peaking';
          warmth.frequency.value = 240;
          warmth.Q.value = 1.2;
          const presence = ctx.createBiquadFilter();
          presence.type = 'peaking';
          presence.Q.value = 1.2;
          const comp = ctx.createDynamicsCompressor();
          const gainNode = ctx.createGain();

          source.connect(highpass);
          highpass.connect(lowpass);
          lowpass.connect(warmth);
          warmth.connect(presence);
          presence.connect(comp);
          comp.connect(gainNode);
          gainNode.connect(ctx.destination);
          videoAudioNodesRef.current = { ctx, highpass, lowpass, warmth, presence, comp, gainNode };
        }

        const { ctx, highpass, lowpass, warmth, presence, comp, gainNode } = videoAudioNodesRef.current;
        if (isPlaying && ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }
        highpass.frequency.value =
          denoise === 'strong' ? 155 : denoise === 'medium' ? 125 : denoise === 'light' ? 95 : (voiceEnh !== 'none' ? 85 : 20);
        lowpass.frequency.value =
          denoise === 'strong' ? 7800 : denoise === 'medium' ? 9500 : denoise === 'light' ? 12000 : 20000;

        warmth.gain.value = voiceEnh === 'studio' ? 2.5 : voiceEnh === 'natural' ? 1.5 : 0;

        let presGain = denoise === 'strong' ? 5 : denoise === 'medium' ? 3.5 : denoise === 'light' ? 2 : 0;
        if (voiceEnh === 'studio') presGain = Math.max(presGain, 5.5);
        else if (voiceEnh === 'natural') presGain = Math.max(presGain, 3);
        presence.frequency.value = 2800;
        presence.gain.value = presGain;

        comp.threshold.value = voiceEnh === 'studio' ? -22 : voiceEnh === 'natural' ? -16 : -6;
        comp.ratio.value = voiceEnh === 'studio' ? 4 : voiceEnh === 'natural' ? 2.5 : 1;
        gainNode.gain.value = desiredGain;
      } catch (e) {}
    }, [activeClip?.denoiseLevel, activeClip?.voiceEnhance, activeClip?.volume, currentTime, isPlaying]);

    useEffect(() => {
      const onPreviewTransition = (e) => {
        const { startSec, endSec, returnTimeSec } = e.detail || {};
        if (typeof startSec !== 'number' || typeof endSec !== 'number') return;
        previewWindowRef.current = { endSec, returnTimeSec };
        setCurrentTime(Math.max(0, startSec));
        setIsPlaying(true);
      };
      window.addEventListener('studiocut-preview-transition', onPreviewTransition);
      return () => window.removeEventListener('studiocut-preview-transition', onPreviewTransition);
    }, []);

    useEffect(() => {
      if (!isPlaying) {
        previewWindowRef.current = null;
      }
    }, [isPlaying]);

    // MASTER TIMELINE PLAYBACK ENGINE (Prevents any loop/stutter at clip junctions!)
    useEffect(() => {
      if (!isPlaying) return;
      if (duration <= 0) {
        setIsPlaying(false);
        return;
      }

      let animId;
      let lastTime = performance.now();

      const loop = (now) => {
        const dt = (now - lastTime) / 1000;
        lastTime = now;

        setCurrentTime(prev => {
          const nextTime = prev + dt;
          const pw = previewWindowRef.current;
          if (pw && nextTime >= pw.endSec) {
            const ret = typeof pw.returnTimeSec === 'number' ? pw.returnTimeSec : pw.endSec;
            previewWindowRef.current = null;
            setIsPlaying(false);
            if (videoRef?.current) videoRef.current.pause();
            return Math.max(0, Math.min(duration, ret));
          }
          if (nextTime >= duration && duration > 0) {
            previewWindowRef.current = null;
            setIsPlaying(false);
            if (videoRef?.current) videoRef.current.pause();
            return duration;
          }
          return nextTime;
        });

        animId = requestAnimationFrame(loop);
      };

      animId = requestAnimationFrame(loop);
      return () => cancelAnimationFrame(animId);
    }, [isPlaying, duration]);

    // Sync video element's source and playback position with current project time
    useEffect(() => {
      if (!videoRef?.current || !activeClip) return;

      // Change source if different video
      if (activeClip.videoUrl && !videoRef.current.src.endsWith(activeClip.videoUrl)) {
        videoRef.current.src = activeClip.videoUrl;
      }

      // Set playback rate
      videoRef.current.playbackRate = activeClip.speed || 1.0;

      // Calculate source time for this active clip
      const s = activeClip.timelineStart !== undefined ? activeClip.timelineStart : activeClip.start;
      const dur = (activeClip.end - activeClip.start) / (activeClip.speed || 1.0);
      const inRange = currentTime >= s && currentTime <= (s + dur);

      // Imperatively enforce mute/volume (React's muted prop only sets defaultMuted)
      // When clip has embedded audio, per-clip fadeIn/fadeOut controls its audio volume.
      const clipMuted = muteOriginal || activeClipTrack?.muted === true || activeClip?.muted === true || activeClip?.audioExtracted === true;
      const vFadeIn = activeClip?.fadeIn || 0;
      const vFadeOut = activeClip?.fadeOut || 0;
      const elapsedClip = Math.max(0, currentTime - s);
      const remainingClip = Math.max(0, dur - elapsedClip);
      let vFadeFactor = 1.0;
      if (!clipMuted) {
        if (vFadeIn > 0 && elapsedClip < vFadeIn) {
          vFadeFactor *= Math.max(0, elapsedClip / vFadeIn);
        }
        if (vFadeOut > 0 && remainingClip < vFadeOut) {
          vFadeFactor *= Math.max(0, remainingClip / vFadeOut);
        }
      }
      const rawClipVol = activeClip?.volume !== undefined ? activeClip.volume : 1.0;
      const baseClipVol = evaluateKeyframes(activeClip?.keyframes?.volume, elapsedClip, rawClipVol);
      const targetClipGain = clipMuted ? 0 : Math.min(4.0, Math.max(0, baseClipVol * vFadeFactor));
      activeVideoGainRef.current = targetClipGain > 1.0 ? targetClipGain : 1.0;
      if (videoAudioNodesRef.current?.gainNode) {
        videoAudioNodesRef.current.gainNode.gain.value = activeVideoGainRef.current;
      }
      videoRef.current.muted = clipMuted;
      videoRef.current.volume = clipMuted
        ? 0
        : Math.min(1, Math.max(0, targetClipGain));

      const isNewClip = prevClipIdRef.current !== activeClip.id;
      prevClipIdRef.current = activeClip.id;

      if (inRange) {
        const targetSourceTime = activeClip.start + (currentTime - s) * (activeClip.speed || 1.0);
        const el = videoRef.current;
        const drift = Math.abs(el.currentTime - targetSourceTime);

        if (el.readyState < 1) {
          // Video metadata not loaded yet (src just switched) — defer seek & play until loadedmetadata/canplay
          pendingSeekRef.current = { clipId: activeClip.id, targetTime: targetSourceTime };
        } else {
          if (isNewClip || !isPlaying || (!el.seeking && el.readyState >= 3 && drift > 0.55)) {
            el.currentTime = targetSourceTime;
            pendingSeekRef.current = null;
          }
          if (isPlaying && el.paused && el.readyState >= 2) {
            el.play().catch(() => { });
          } else if (!isPlaying && !el.paused) {
            el.pause();
          }
        }
      } else {
        pendingSeekRef.current = null;
        // In gap between clips
        if (!videoRef.current.paused) {
          videoRef.current.pause();
        }
      }

      // Sync any background / blurBg video elements with isPlaying state
      if (videoStageRef.current) {
        videoStageRef.current.querySelectorAll('video[data-sync-play="true"]').forEach(el => {
          if (isPlaying && el.paused) {
            el.play().catch(() => {});
          } else if (!isPlaying && !el.paused) {
            el.pause();
          }
        });
      }
    }, [currentTime, isPlaying, activeClip?.id, activeClip?.videoUrl, activeClip?.muted, activeClip?.audioExtracted, activeClip?.volume, activeClip?.fadeIn, activeClip?.fadeOut, muteOriginal]);

    const effectiveAudioList = audioClips.length > 0
      ? audioClips
      : (audioTrack?.url ? [{
        id: 'legacy_audio_track',
        audioTrackId: audioTracks[0]?.id || 'atrack_1',
        url: audioTrack.url,
        start: 0,
        end: audioTrack.duration || duration || 10,
        timelineStart: audioTrack.timelineStart || 0,
        speed: 1.0,
        volume: audioVolume,
        fadeIn: 0,
        fadeOut: 0,
        muted: false
      }] : []);

    const togglePlay = (e) => {
      if (e) e.stopPropagation();

      if (isPlaying) {
        setIsPlaying(false);
        videoRef?.current?.pause();
        document.querySelectorAll('audio[data-track-audio="true"]').forEach(el => {
          try { el.pause(); } catch { }
        });
      } else {
        if (duration <= 0 && clips.length === 0 && audioClips.length === 0) {
          return;
        }
        if (currentTime >= duration - 0.1 && duration > 0) {
          setCurrentTime(0);
        }
        setIsPlaying(true);
        videoRef?.current?.play().catch(() => { });
        document.querySelectorAll('audio[data-track-audio="true"]').forEach(el => {
          if (el.src) {
            try { el.play().catch(() => { }); } catch { }
          }
        });
      }
    };

    const skipTime = (delta) => {
      const newT = Math.max(0, Math.min(duration, currentTime + delta));
      setCurrentTime(newT);
    };

    const formatTime = (secs) => formatTimecode(secs, true);

    const [isFullscreen, setIsFullscreen] = useState(false);

    useEffect(() => {
      const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
      document.addEventListener('fullscreenchange', onFsChange);
      return () => document.removeEventListener('fullscreenchange', onFsChange);
    }, []);

    const toggleFullscreen = () => {
      if (!containerRef.current) return;
      if (!document.fullscreenElement) {
        containerRef.current.requestFullscreen().catch(() => { });
      } else {
        document.exitFullscreen().catch(() => { });
      }
    };

    useEffect(() => {
      const handleKeyDown = (e) => {
        if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
        if (e.code === 'Space') {
          e.preventDefault();
          togglePlay();
        } else if (e.code === 'ArrowLeft') {
          e.preventDefault();
          skipTime(-2);
        } else if (e.code === 'ArrowRight') {
          e.preventDefault();
          skipTime(2);
        }
      };
      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isPlaying, clips, audioClips, duration, currentTime]);

    const activeClipLocalTime = activeClip
      ? Math.max(0, currentTime - (activeClip.timelineStart !== undefined ? activeClip.timelineStart : (activeClip.start || 0)))
      : 0;
    const scaleRatio = evaluateKeyframes(activeClip?.keyframes?.scale, activeClipLocalTime, activeClip?.scale || 100) / 100;
    const activeScaleX = activeClip?.scaleX !== undefined ? activeClip.scaleX : 1;
    const activeScaleY = activeClip?.scaleY !== undefined ? activeClip.scaleY : 1;
    const transX = evaluateKeyframes(activeClip?.keyframes?.posX, activeClipLocalTime, activeClip?.posX || 0);
    const transY = evaluateKeyframes(activeClip?.keyframes?.posY, activeClipLocalTime, activeClip?.posY || 0);

    // Interactive drag & 4-corner resize for Magic Eraser regions
    const handleEraseRegionPointerDown = (e, region, mediaBoxEl) => {
      e.stopPropagation();
      e.preventDefault();
      if (!activeClip || !mediaBoxEl) return;
      setSelectedEraseRegionId(region.id);
      const rect = mediaBoxEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const startX = e.clientX;
      const startY = e.clientY;
      const initX = Number(region.x) || 0;
      const initY = Number(region.y) || 0;
      const w = Number(region.w) || 0.2;
      const h = Number(region.h) || 0.2;

      const onMove = (ev) => {
        const dx = (ev.clientX - startX) / rect.width;
        const dy = (ev.clientY - startY) / rect.height;
        const nx = Math.max(0, Math.min(1 - w, initX + dx));
        const ny = Math.max(0, Math.min(1 - h, initY + dy));
        setClips(prev => prev.map(c => c.id === activeClip.id ? {
          ...c,
          eraseRegions: (c.eraseRegions || []).map(r => r.id === region.id ? { ...r, x: nx, y: ny } : r)
        } : c));
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    };

    const handleEraseRegionResizeStart = (e, region, corner, mediaBoxEl) => {
      e.stopPropagation();
      e.preventDefault();
      if (!activeClip || !mediaBoxEl) return;
      setSelectedEraseRegionId(region.id);
      const rect = mediaBoxEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const startX = e.clientX;
      const startY = e.clientY;
      const initX = Number(region.x) || 0;
      const initY = Number(region.y) || 0;
      const initW = Number(region.w) || 0.2;
      const initH = Number(region.h) || 0.2;
      const minSize = 0.03;

      const onMove = (ev) => {
        const dx = (ev.clientX - startX) / rect.width;
        const dy = (ev.clientY - startY) / rect.height;
        let nx = initX;
        let ny = initY;
        let nw = initW;
        let nh = initH;

        if (corner.includes('e')) nw = Math.max(minSize, Math.min(1 - initX, initW + dx));
        if (corner.includes('s')) nh = Math.max(minSize, Math.min(1 - initY, initH + dy));
        if (corner.includes('w')) {
          const maxShift = initW - minSize;
          const shift = Math.max(-initX, Math.min(maxShift, dx));
          nx = initX + shift;
          nw = initW - shift;
        }
        if (corner.includes('n')) {
          const maxShift = initH - minSize;
          const shift = Math.max(-initY, Math.min(maxShift, dy));
          ny = initY + shift;
          nh = initH - shift;
        }

        setClips(prev => prev.map(c => c.id === activeClip.id ? {
          ...c,
          eraseRegions: (c.eraseRegions || []).map(r => r.id === region.id ? { ...r, x: nx, y: ny, w: nw, h: nh } : r)
        } : c));
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    };

    // Interactive drag & resize handlers directly on the Player canvas
    const handleStageClipPointerDown = (e, targetClip, isOverlay = false) => {
      if (e.button !== 0 || !targetClip) return;
      e.stopPropagation();

      setSelectedSubtitleId(null);
      setSelectedAudioClipId(null);
      setSelectedClipId(targetClip.id);
      const stageEl = videoStageRef.current;
      if (!stageEl) return;
      const rect = stageEl.getBoundingClientRect();
      const startX = e.clientX;
      const startY = e.clientY;
      const origPosX = targetClip.posX || 0;
      const origPosY = targetClip.posY || 0;
      let moved = false;

      const onMove = (ev) => {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        if (!moved && Math.hypot(dx, dy) < 4) return;
        moved = true;
        const newPosX = Math.max(-150, Math.min(150, Math.round(origPosX + (dx / rect.width) * 100)));
        const newPosY = Math.max(-150, Math.min(150, Math.round(origPosY + (dy / rect.height) * 100)));
        setClips(prev => prev.map(c => c.id === targetClip.id ? { ...c, posX: newPosX, posY: newPosY } : c));
        setTransformHud(`Posição X: ${newPosX}% | Y: ${newPosY}%`);
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        setTransformHud(null);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    };

    const handleStageClipResizeStart = (e, targetClip, corner) => {
      e.stopPropagation();
      e.preventDefault();
      if (!targetClip) return;
      setSelectedClipId(targetClip.id);

      const stageEl = videoStageRef.current;
      if (!stageEl) return;
      const rect = stageEl.getBoundingClientRect();
      const startX = e.clientX;
      const startY = e.clientY;
      const origScale = targetClip.scale || 100;
      const origScaleX = targetClip.scaleX !== undefined ? targetClip.scaleX : 1;
      const origScaleY = targetClip.scaleY !== undefined ? targetClip.scaleY : 1;
      const dirX = corner.includes('e') ? 1 : corner.includes('w') ? -1 : 0;
      const dirY = corner.includes('s') ? 1 : corner.includes('n') ? -1 : 0;

      const onMove = (ev) => {
        const dx = (ev.clientX - startX) * dirX;
        const dy = (ev.clientY - startY) * dirY;
        if (dirX !== 0 && dirY === 0) {
          const deltaX = (dx / rect.width) * 2.2;
          const newScaleX = Math.max(0.15, Math.min(4.0, Number((origScaleX + deltaX).toFixed(2))));
          setClips(prev => prev.map(c => c.id === targetClip.id ? { ...c, scaleX: newScaleX } : c));
          setTransformHud(`Largura: ${Math.round(newScaleX * 100)}%`);
        } else if (dirY !== 0 && dirX === 0) {
          const deltaY = (dy / rect.height) * 2.2;
          const newScaleY = Math.max(0.15, Math.min(4.0, Number((origScaleY + deltaY).toFixed(2))));
          setClips(prev => prev.map(c => c.id === targetClip.id ? { ...c, scaleY: newScaleY } : c));
          setTransformHud(`Altura: ${Math.round(newScaleY * 100)}%`);
        } else {
          const deltaPct = ((dx / rect.width) + (dy / rect.height)) * 100;
          const newScale = Math.max(5, Math.min(800, Math.round(origScale + deltaPct)));
          setClips(prev => prev.map(c => c.id === targetClip.id ? { ...c, scale: newScale } : c));
          setTransformHud(`Escala: ${newScale}%`);
        }
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        setTransformHud(null);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    };

    // Interactive drag & 6-point resize handlers for Subtitle/Text directly in Player
    const handleSubtitlePointerDown = (e, targetSub) => {
      if (e.button !== 0 || !targetSub) return;
      e.stopPropagation();
      setSelectedSubtitleId(targetSub.id);
      setSelectedClipId(null);

      const stageEl = videoStageRef.current;
      if (!stageEl) return;
      const rect = stageEl.getBoundingClientRect();
      const startX = e.clientX;
      const startY = e.clientY;
      const origX = targetSub.posX ?? targetSub.style?.posX ?? subtitleStyle.posX ?? 0;
      const origY = targetSub.posY ?? targetSub.style?.posY ?? subtitleStyle.posY ?? 82;

      const onMove = (ev) => {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        const newX = Math.max(-50, Math.min(50, Math.round(origX + (dx / rect.width) * 100)));
        const newY = Math.max(1, Math.min(99, Math.round(origY + (dy / rect.height) * 100)));
        setSubtitles(prev => prev.map(s => s.id === targetSub.id ? { ...s, posX: newX, posY: newY } : s));
        setTransformHud(`Texto X: ${newX}% | Y: ${newY}%`);
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        setTransformHud(null);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    };

    const handleSubtitleResizeStart = (e, targetSub, corner) => {
      e.stopPropagation();
      e.preventDefault();
      if (!targetSub) return;
      setSelectedSubtitleId(targetSub.id);

      const startX = e.clientX;
      const startY = e.clientY;
      const origFontSize = targetSub.style?.fontSize ?? subtitleStyle.fontSize ?? 24;
      const dirX = corner.includes('e') ? 1 : corner.includes('w') ? -1 : 0;
      const dirY = corner.includes('s') ? 1 : corner.includes('n') ? -1 : 0;

      const onMove = (ev) => {
        const dx = (ev.clientX - startX) * dirX;
        const dy = (ev.clientY - startY) * dirY;
        const delta = (dx + dy) * 0.25;
        const newSize = Math.max(6, Math.min(160, Math.round(origFontSize + delta)));
        setSubtitles(prev => prev.map(s => s.id === targetSub.id ? {
          ...s,
          style: { ...subtitleStyle, ...(s.style || {}), fontSize: newSize }
        } : s));
        setTransformHud(`Fonte: ${newSize}px`);
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        setTransformHud(null);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    };

    const handleLogoPointerDown = (e, targetLogoClip) => {
      if (isPlaying || !targetLogoClip) return;
      e.stopPropagation();
      e.preventDefault();
      if (setSelectedClipId) setSelectedClipId(targetLogoClip.id);

      const stageEl = stageRef.current;
      if (!stageEl) return;
      const rect = stageEl.getBoundingClientRect();
      const startX = e.clientX;
      const startY = e.clientY;
      const fallbackPos = {
        'top-left': { x: 12, y: 8 },
        'top-right': { x: 88, y: 8 },
        'center': { x: 50, y: 50 },
        'bottom-left': { x: 12, y: 90 },
        'bottom-right': { x: 88, y: 90 }
      }[targetLogoClip.position || 'top-right'] || { x: 88, y: 8 };
      const origX = targetLogoClip.posX ?? fallbackPos.x;
      const origY = targetLogoClip.posY ?? fallbackPos.y;

      const onMove = (ev) => {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        const newX = Math.max(0, Math.min(100, Math.round((origX + (dx / rect.width) * 100) * 2) / 2));
        const newY = Math.max(0, Math.min(100, Math.round((origY + (dy / rect.height) * 100) * 2) / 2));
        setClips(prev => prev.map(c => c.id === targetLogoClip.id ? { ...c, posX: newX, posY: newY, position: 'custom' } : c));
        setTransformHud(`Logo X: ${newX}% | Y: ${newY}%`);
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        setTransformHud(null);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    };

    // Aspect box style with aspect-ratio CSS property
    let aspectStyle = { aspectRatio: '16/9' };
    if (effectiveAspect === '9:16') {
      aspectStyle = { aspectRatio: '9/16' };
    } else if (effectiveAspect === '1:1') {
      aspectStyle = { aspectRatio: '1/1' };
    } else if (effectiveAspect === '4:5') {
      aspectStyle = { aspectRatio: '4/5' };
    } else if (effectiveAspect === 'custom') {
      aspectStyle = { aspectRatio: `${customAspectSize?.width || 1080}/${customAspectSize?.height || 1080}` };
    }

    // Logo position calculation
    let logoPosClass = 'top-4 right-4';
    if (logoOverlay?.position === 'top-left') logoPosClass = 'top-4 left-4';
    else if (logoOverlay?.position === 'bottom-right') logoPosClass = 'bottom-6 right-4';
    else if (logoOverlay?.position === 'bottom-left') logoPosClass = 'bottom-6 left-4';
    else if (logoOverlay?.position === 'center') logoPosClass = 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2';

    const aspectOptions = [
      { id: 'auto', label: `Original (${isVideoVertical ? '9:16 Retrato' : '16:9'})` },
      { id: '9:16', label: '9:16 (Reels / TikTok / Shorts / Status)' },
      { id: '16:9', label: '16:9 (YouTube / TV / Horizontal)' },
      { id: '1:1', label: '1:1 (Instagram Quadrado)' },
      { id: '4:5', label: '4:5 (Instagram Feed Retrato)' },
      { id: 'custom', label: `Personalizada (${customAspectSize?.width || 1080}×${customAspectSize?.height || 1080})` }
    ];

    // Active track for current active clip
    const activeClipTrack = tracks.find(t => t.id === (activeClip?.trackId || 'track_1')) || tracks[0];
    const isCurrentTrackVisible = activeClipTrack?.visible !== false;
    const isCurrentTrackMuted = muteOriginal || activeClipTrack?.muted === true || (activeClip?.muted === true && !activeClip?.audioExtracted);

    const activeEnhancement = activeClip?.enhancement || enhancement || 'none';
    const isCasActive = activeEnhancement === 'cas_rtx' || activeEnhancement === 'sharpen';
    const isTurboActive = activeEnhancement === 'whatsapp_turbo';
    const isSuperActive = activeEnhancement === 'super_1080p';

    const colorAdj = activeClip?.colorAdjust || null;
    const colorCssFilters = [];
    if (colorAdj) {
      const bright = Math.max(0.2, 1 + ((colorAdj.brightness || 0) * 0.45 + (colorAdj.highlights || 0) * 0.16 + (colorAdj.shadows || 0) * 0.18 + (colorAdj.whites || 0) * 0.12 + (colorAdj.blacks || 0) * 0.12) / 100);
      const contr = Math.max(0.25, 1 + ((colorAdj.contrast || 0) * 0.65 + (colorAdj.clarity || 0) * 0.22 + ((colorAdj.whites || 0) - (colorAdj.blacks || 0)) * 0.14) / 100);
      const sat = Math.max(0, 1 + ((colorAdj.saturation || 0) * 0.95 + (colorAdj.vibrance || 0) * 0.5) / 100);
      const temp = colorAdj.temperature || 0;
      const tint = colorAdj.tint || 0;
      const sharp = colorAdj.sharpness || 0;
      if (Math.abs(bright - 1) > 0.005) colorCssFilters.push(`brightness(${bright.toFixed(3)})`);
      if (Math.abs(contr - 1) > 0.005) colorCssFilters.push(`contrast(${contr.toFixed(3)})`);
      if (Math.abs(sat - 1) > 0.005) colorCssFilters.push(`saturate(${sat.toFixed(3)})`);
      if (temp > 0) colorCssFilters.push(`sepia(${Math.min(0.45, temp * 0.0035).toFixed(3)})`);
      const hueDeg = (tint * 0.9) + (temp * -0.14);
      if (Math.abs(hueDeg) > 0.4) colorCssFilters.push(`hue-rotate(${hueDeg.toFixed(1)}deg)`);
      if (sharp >= 15 && !isCasActive && !isTurboActive) colorCssFilters.push('url(#video-cas-sharp)');
    }
    const colorCssFilterStr = colorCssFilters.join(' ');
    const vignetteStrength = Math.max(0, Math.min(100, colorAdj?.vignette || 0));

    // Live Transition Preview Calculation (runs smoothly during playback & scrubbing)
    let trOpacity = 1;
    let trTranslateX = 0;
    let trTranslateY = 0;
    let trScale = 1;
    let trClipPath = undefined;
    let trFlashColor = null;
    let trFlashOpacity = 0;
    let trBlur = 0;
    let trIsActive = false;

    if (activeClip && clips.length > 1) {
      const orderedClips = [...clips]
        .filter(c => c.end > c.start)
        .sort((a, b) => (a.timelineStart ?? a.start ?? 0) - (b.timelineStart ?? b.start ?? 0));
      const idxInOrdered = orderedClips.findIndex(c => c.id === activeClip.id);
      if (idxInOrdered >= 0) {
        const aStart = activeClip.timelineStart !== undefined ? activeClip.timelineStart : activeClip.start;
        const aDur = (activeClip.end - activeClip.start) / (activeClip.speed || 1.0);
        const aEnd = aStart + aDur;
        const prevC = idxInOrdered > 0 ? orderedClips[idxInOrdered - 1] : null;
        const nextC = idxInOrdered < orderedClips.length - 1 ? orderedClips[idxInOrdered + 1] : null;

        let phase = null; // 'out' | 'in'
        let trType = 'none';
        let p = 0; // 0 -> 1

        if (activeClip.transitionToNext && activeClip.transitionToNext !== 'none' && nextC) {
          const nDur = (nextC.end - nextC.start) / (nextC.speed || 1.0);
          const trDur = Math.min(Number(activeClip.transitionDuration) || 0.5, Math.max(0.2, Math.min(aDur, nDur) * 0.8));
          const half = trDur / 2;
          if (currentTime >= aEnd - half && currentTime <= aEnd + 0.05) {
            phase = 'out';
            trType = activeClip.transitionToNext;
            p = Math.min(1, Math.max(0, (currentTime - (aEnd - half)) / half));
          }
        }

        if (!phase && prevC && prevC.transitionToNext && prevC.transitionToNext !== 'none') {
          const pDur = (prevC.end - prevC.start) / (prevC.speed || 1.0);
          const trDur = Math.min(Number(prevC.transitionDuration) || 0.5, Math.max(0.2, Math.min(pDur, aDur) * 0.8));
          const half = trDur / 2;
          if (currentTime >= aStart && currentTime <= aStart + half) {
            phase = 'in';
            trType = prevC.transitionToNext;
            p = Math.min(1, Math.max(0, (currentTime - aStart) / half));
          }
        }

        if (phase && trType !== 'none') {
          trIsActive = true;
          const amtOut = p;         // 0 -> 1
          const amtIn = 1 - p;      // 1 -> 0
          const amt = phase === 'out' ? amtOut : amtIn;

          if (trType === 'fade' || trType === 'dissolve') {
            trOpacity = 1 - amt;
          } else if (trType === 'fadeblack') {
            trFlashColor = '#000000';
            trFlashOpacity = amt;
          } else if (trType === 'fadewhite') {
            trFlashColor = '#ffffff';
            trFlashOpacity = amt;
          } else if (trType === 'slideleft' || trType === 'smoothleft') {
            trTranslateX = phase === 'out' ? -amtOut * 100 : amtIn * 100;
            if (trType === 'smoothleft') trOpacity = 1 - amt * 0.6;
          } else if (trType === 'slideright' || trType === 'smoothright') {
            trTranslateX = phase === 'out' ? amtOut * 100 : -amtIn * 100;
            if (trType === 'smoothright') trOpacity = 1 - amt * 0.6;
          } else if (trType === 'slideup') {
            trTranslateY = phase === 'out' ? -amtOut * 100 : amtIn * 100;
          } else if (trType === 'slidedown') {
            trTranslateY = phase === 'out' ? amtOut * 100 : -amtIn * 100;
          } else if (trType === 'wipeleft') {
            trClipPath = phase === 'out' ? `inset(0 ${amtOut * 100}% 0 0)` : `inset(0 0 0 ${amtIn * 100}%)`;
          } else if (trType === 'wiperight') {
            trClipPath = phase === 'out' ? `inset(0 0 0 ${amtOut * 100}%)` : `inset(0 ${amtIn * 100}% 0 0)`;
          } else if (trType === 'wipeup') {
            trClipPath = phase === 'out' ? `inset(0 0 ${amtOut * 100}% 0)` : `inset(${amtIn * 100}% 0 0 0)`;
          } else if (trType === 'wipedown') {
            trClipPath = phase === 'out' ? `inset(${amtOut * 100}% 0 0 0)` : `inset(0 0 ${amtIn * 100}% 0)`;
          } else if (trType === 'horzopen') {
            const pct = amt * 50;
            trClipPath = `inset(0 ${pct}% 0 ${pct}%)`;
          } else if (trType === 'vertopen') {
            const pct = amt * 50;
            trClipPath = `inset(${pct}% 0 ${pct}% 0)`;
          } else if (trType === 'circleopen' || trType === 'circleclose' || trType === 'radial') {
            const radius = (1 - amt) * 75;
            trClipPath = `circle(${radius}% at 50% 50%)`;
          } else if (trType === 'zoomin') {
            trScale = phase === 'out' ? 1 + amtOut * 0.45 : 1 + amtIn * 0.45;
            trOpacity = 1 - amt * 0.7;
          } else if (trType === 'pixelize') {
            trBlur = amt * 8;
            trOpacity = 1 - amt * 0.5;
          } else if (trType === 'diagtl') {
            const diag = (1 - amt) * 200;
            trClipPath = `polygon(0 0, ${diag}% 0, 0 ${diag}%)`;
          }
        }
      }
    }

    // Per-Clip In/Out Animation Calculation
    let animRotate = 0;
    if (activeClip) {
      const aStart = activeClip.timelineStart !== undefined ? activeClip.timelineStart : activeClip.start;
      const aDur = Math.max(0.05, (activeClip.end - activeClip.start) / (activeClip.speed || 1.0));
      const localT = Math.max(0, currentTime - aStart);
      const ca = computeClipAnimationFrame(activeClip, localT, aDur);
      if (ca.isActive) {
        trIsActive = true;
        trTranslateX += ca.translateX;
        trTranslateY += ca.translateY;
        trScale *= ca.scale;
        animRotate = ca.rotate;
        trOpacity *= ca.opacity;
        if (ca.clipPath) trClipPath = ca.clipPath;
        if (ca.blur > 0) trBlur = Math.max(trBlur, ca.blur);
        if (ca.flashOpacity > 0 && ca.flashColor) {
          trFlashColor = ca.flashColor;
          trFlashOpacity = Math.max(trFlashOpacity, ca.flashOpacity);
        }
      }
    }

    return (
      <div
        ref={containerRef}
        className={`relative flex-1 flex flex-col bg-[#090b10] overflow-hidden select-none ${isFullscreen ? 'p-0' : 'p-3'}`}
      >
        {/* Hidden Independent Audio Track Player */}
        {(() => {
          const isSpeechActive = Boolean(
            activeClip &&
            !isImageClip(activeClip) &&
            !muteOriginal &&
            activeClipTrack?.muted !== true &&
            activeClip?.muted !== true &&
            activeClip?.audioExtracted !== true
          );
          const duckFactor = (autoDucking > 0 && isSpeechActive) ? autoDucking : 1.0;
          return (audioTracks.length > 0 ? audioTracks : [{ id: 'atrack_1', name: 'Áudio 1', muted: false }]).map((tr, idx) => (
            <AudioTrackChannel
              key={tr.id}
              track={tr}
              clips={effectiveAudioList.filter(ac => (ac.audioTrackId || (audioTracks[0]?.id || 'atrack_1')) === tr.id || (idx === 0 && !ac.audioTrackId))}
              currentTime={currentTime}
              isPlaying={isPlaying}
              audioVolume={audioVolume}
              duckFactor={duckFactor}
            />
          ));
        })()}

        {/* Real-time Hardware Video Sharpening Convolution Filters */}
        <svg className="absolute w-0 h-0 pointer-events-none opacity-0" aria-hidden="true">
          <defs>
            {/* CAS (Contrast Adaptive Sharpening) 3x3 High-Pass Kernel */}
            <filter id="video-cas-sharp">
              <feConvolveMatrix
                order="3"
                preserveAlpha="true"
                kernelMatrix="0 -0.85 0  -0.85 4.4 -0.85  0 -0.85 0"
              />
            </filter>
            {/* Turbo 3x3 Smoothing + Sharpening Kernel */}
            <filter id="video-turbo-sharp">
              <feConvolveMatrix
                order="3"
                preserveAlpha="true"
                kernelMatrix="-0.15 -0.65 -0.15  -0.65 4.2 -0.65  -0.15 -0.65 -0.15"
              />
            </filter>
          </defs>
        </svg>
        {/* Top Player Bar: Aspect Ratio Selector, Track status, Fullscreen */}
        {!isFullscreen && (
        <div className="w-full flex items-center justify-between pb-2 px-1 text-xs shrink-0 z-30">
          <div className="flex items-center gap-2">
            {/* Aspect Ratio (Proporção) Dropdown Button */}
            <div className="relative">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setAspectMenuOpen(!aspectMenuOpen);
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#151928] hover:bg-[#1e2338] text-slate-200 text-xs font-bold border border-indigo-500/30 hover:border-indigo-400 shadow transition cursor-pointer"
                title="Clique para alternar a proporção da tela (9:16, 16:9, etc.)"
              >
                <Monitor className="w-3.5 h-3.5 text-indigo-400" />
                <span>
                  Proporção:{' '}
                  <strong className="text-cyan-300">
                    {effectiveAspect === 'custom'
                      ? `Personalizada (${customAspectSize?.width || 1080}×${customAspectSize?.height || 1080})`
                      : effectiveAspect}
                  </strong>
                </span>
                <ChevronDown className="w-3 h-3 text-slate-400" />
              </button>

              {/* Dropdown Menu Modal with Backdrop */}
              {aspectMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40 bg-black/20"
                    onClick={(e) => {
                      e.stopPropagation();
                      setAspectMenuOpen(false);
                    }}
                  />
                  <div
                    className="absolute top-10 left-0 w-64 bg-[#141726] border border-slate-700 rounded-xl shadow-2xl p-1.5 z-50 text-xs flex flex-col gap-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="px-2.5 py-1 text-[10px] text-slate-400 font-bold uppercase tracking-wider border-b border-slate-800">
                      Escolher Proporção do Vídeo
                    </div>
                    {aspectOptions.map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          e.preventDefault();
                          setTargetAspect(opt.id);
                          if (opt.id !== 'custom') setAspectMenuOpen(false);
                        }}
                        className={`w-full text-left px-2.5 py-2 rounded-lg transition flex items-center justify-between cursor-pointer ${targetAspect === opt.id
                            ? 'bg-indigo-600 text-white font-bold shadow'
                            : 'text-slate-300 hover:bg-slate-800'
                          }`}
                      >
                        <span>{opt.label}</span>
                        {targetAspect === opt.id && <Check className="w-4 h-4 text-white" />}
                      </button>
                    ))}
                    {targetAspect === 'custom' && (
                      <div className="mt-1 p-2 rounded-lg bg-slate-900/90 border border-indigo-500/40 space-y-1.5">
                        <div className="text-[10px] text-indigo-300 font-semibold">Medidas Personalizadas (px)</div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <label className="flex flex-col gap-0.5 text-[9px] text-slate-400">
                            <span>Largura</span>
                            <input
                              type="number"
                              min="64"
                              max="3840"
                              step="2"
                              value={customAspectSize?.width || 1080}
                              onChange={(e) => setCustomAspectSize(prev => ({
                                ...prev,
                                width: Math.max(64, Math.min(3840, parseInt(e.target.value, 10) || 64))
                              }))}
                              className="bg-slate-950 border border-slate-700 rounded px-1.5 py-1 text-slate-100 font-mono text-[11px]"
                            />
                          </label>
                          <label className="flex flex-col gap-0.5 text-[9px] text-slate-400">
                            <span>Altura</span>
                            <input
                              type="number"
                              min="64"
                              max="3840"
                              step="2"
                              value={customAspectSize?.height || 1080}
                              onChange={(e) => setCustomAspectSize(prev => ({
                                ...prev,
                                height: Math.max(64, Math.min(3840, parseInt(e.target.value, 10) || 64))
                              }))}
                              className="bg-slate-950 border border-slate-700 rounded px-1.5 py-1 text-slate-100 font-mono text-[11px]"
                            />
                          </label>
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>

            {/* Active Track Badge */}
            {activeClipTrack && (
              <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-900 border border-slate-800 text-[11px] text-slate-300">
                <Layers className="w-3.5 h-3.5 text-indigo-400" />
                <span>{activeClipTrack.name || 'Faixa 1'}</span>
                {!isCurrentTrackVisible && (
                  <span className="text-rose-400 flex items-center gap-0.5 text-[10px] font-bold">
                    <EyeOff className="w-3 h-3" /> (Oculta)
                  </span>
                )}
                {isCurrentTrackMuted && (
                  <span className="text-amber-400 flex items-center gap-0.5 text-[10px] font-bold">
                    <VolumeX className="w-3 h-3" /> (Mudo)
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleFullscreen}
              className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white transition cursor-pointer"
              title="Tela cheia"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
          </div>
        </div>
        )}

        {/* Center Viewport */}
        <div className="flex-1 w-full min-h-0 flex items-center justify-center overflow-hidden relative">
          <div
            style={aspectStyle}
            ref={videoStageRef}
            className={`h-full w-auto max-h-full max-w-full relative flex items-center justify-center overflow-hidden bg-black ${
              isFullscreen ? 'rounded-none border-0' : 'rounded-xl border border-slate-800 shadow-2xl'
            }`}
          >
            {/* Layer 1: Background Layer (Timeline Fundo clip OR legacy backgroundLayer) */}
            {(activeBgClip?.videoUrl || backgroundLayer?.url) && (
              <div className="absolute inset-0 w-full h-full z-0 overflow-hidden pointer-events-none">
                {(activeBgClip ? activeBgClip.clipType === 'video' : backgroundLayer?.type === 'video') ? (
                  <video
                    src={activeBgClip?.videoUrl || backgroundLayer.url}
                    data-sync-play="true"
                    loop
                    muted
                    playsInline
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <img
                    src={activeBgClip?.videoUrl || backgroundLayer.url}
                    alt="Fundo"
                    className="w-full h-full object-cover"
                  />
                )}
              </div>
            )}

            {(clips.length > 0 && (activeClip?.videoUrl || videoUrl)) ? (
              <>
                {/* Auto Blurred Background from current clip when blurBg is enabled */}
                {activeClip?.blurBg && activeVideoLayers.length > 0 && isCurrentTrackVisible && (
                  <div className="absolute inset-0 overflow-hidden pointer-events-none z-5">
                    {isImageClip(activeClip) ? (
                      <img
                        src={activeClip.videoUrl}
                        alt=""
                        className="w-full h-full object-cover scale-110 brightness-75"
                        style={{ filter: `blur(${activeClip.blurAmount ?? 25}px)` }}
                      />
                    ) : (
                      <video
                        src={activeClip.videoUrl || videoUrl}
                        data-sync-play="true"
                        muted
                        loop
                        playsInline
                        className="w-full h-full object-cover scale-110 brightness-75"
                        style={{ filter: `blur(${activeClip.blurAmount ?? 25}px)` }}
                      />
                    )}
                  </div>
                )}

                {/* Image element when base activeClip is a photo */}
                {isImageClip(activeClip) && activeVideoLayers.length > 0 && isCurrentTrackVisible && (
                  <div
                    onPointerDown={(e) => handleStageClipPointerDown(e, activeClip)}
                    style={{
                      transform: `translate(${transX + trTranslateX}%, ${transY + trTranslateY}%) rotate(${animRotate}deg) scale(${scaleRatio * trScale * activeScaleX}, ${scaleRatio * trScale * activeScaleY})`,
                      opacity: trOpacity,
                      clipPath: trClipPath,
                      filter: [colorCssFilterStr, trBlur > 0 ? `blur(${trBlur.toFixed(1)}px)` : ''].filter(Boolean).join(' ') || undefined,
                      transition: trIsActive ? 'none' : 'transform 0.05s ease-out',
                      zIndex: 10
                    }}
                    className="absolute inset-0 flex items-center justify-center cursor-move select-none"
                  >
                    <img
                      src={activeClip.videoUrl}
                      alt={activeClip.videoName || 'Imagem'}
                      onLoad={(e) => {
                        const { naturalWidth, naturalHeight } = e.currentTarget;
                        if (naturalWidth && naturalHeight && activeClip?.videoUrl) {
                          const ratio = naturalWidth / naturalHeight;
                          setMediaAspectMap(prev => prev[activeClip.videoUrl] === ratio ? prev : { ...prev, [activeClip.videoUrl]: ratio });
                        }
                      }}
                      style={{
                        ...( (() => {
                          const ma = activeClip?.videoUrl ? mediaAspectMap[activeClip.videoUrl] : null;
                          return ma
                            ? {
                                aspectRatio: `${ma}`,
                                width: ma < stageAspectRatio ? 'auto' : '100%',
                                height: ma < stageAspectRatio ? '100%' : 'auto',
                                maxWidth: '100%',
                                maxHeight: '100%'
                              }
                            : { width: '100%', height: '100%' };
                        })() ),
                        border: (activeClip.borderWidth || 0) > 0 ? `${activeClip.borderWidth}px solid ${activeClip.borderColor || '#FFFFFF'}` : undefined,
                        boxShadow: activeClip.shadowEnabled ? '0 14px 36px rgba(0,0,0,0.65)' : undefined
                      }}
                      className="object-contain pointer-events-none"
                    />
                  </div>
                )}

                {/* Main Video element with per-clip transform, live transition preview and enhancement */}
                <video
                  ref={videoRef}
                  src={!isImageClip(activeClip) ? (activeClip?.videoUrl || videoUrl) : undefined}
                  style={{
                    ...( (() => {
                      const keyUrl = activeClip?.videoUrl || videoUrl;
                      const ma = keyUrl ? mediaAspectMap[keyUrl] : null;
                      return ma
                        ? {
                            aspectRatio: `${ma}`,
                            width: ma < stageAspectRatio ? 'auto' : '100%',
                            height: ma < stageAspectRatio ? '100%' : 'auto',
                            maxWidth: '100%',
                            maxHeight: '100%'
                          }
                        : { width: '100%', height: '100%' };
                    })() ),
                    transform: `translate(${transX + trTranslateX}%, ${transY + trTranslateY}%) rotate(${animRotate}deg) scale(${scaleRatio * trScale * activeScaleX}, ${scaleRatio * trScale * activeScaleY})`,
                    opacity: (() => {
                      const isExtractedOrMuted = muteOriginal || activeClipTrack?.muted === true || activeClip?.muted === true || activeClip?.audioExtracted === true;
                      if (!activeClip || !isExtractedOrMuted) return trOpacity;
                      const cStart = activeClip.timelineStart !== undefined ? activeClip.timelineStart : activeClip.start;
                      const cDur = Math.max(0.05, (activeClip.end - activeClip.start) / (activeClip.speed || 1.0));
                      const cElapsed = Math.max(0, currentTime - cStart);
                      const cRem = Math.max(0, cDur - cElapsed);
                      let fadeOp = 1.0;
                      if (activeClip.fadeIn > 0 && cElapsed < activeClip.fadeIn) {
                        fadeOp *= Math.max(0, cElapsed / activeClip.fadeIn);
                      }
                      if (activeClip.fadeOut > 0 && cRem < activeClip.fadeOut) {
                        fadeOp *= Math.max(0, cRem / activeClip.fadeOut);
                      }
                      return trOpacity * fadeOp;
                    })(),
                    clipPath: trClipPath,
                    transition: trIsActive ? 'none' : 'transform 0.05s ease-out',
                    display: (isCurrentTrackVisible && activeVideoLayers.length > 0 && !isImageClip(activeClip)) ? 'block' : 'none',
                    border: (activeClip?.borderWidth || 0) > 0 ? `${activeClip.borderWidth}px solid ${activeClip.borderColor || '#FFFFFF'}` : undefined,
                    boxShadow: activeClip?.shadowEnabled ? '0 14px 36px rgba(0,0,0,0.65)' : undefined,
                    imageRendering: (isCasActive || isTurboActive || isSuperActive) ? '-webkit-optimize-contrast' : undefined,
                    filter: [
                      isCasActive
                        ? 'url(#video-cas-sharp) contrast(1.10) saturate(1.08)'
                        : isTurboActive
                          ? 'url(#video-turbo-sharp) contrast(1.08) saturate(1.10)'
                          : isSuperActive
                            ? 'contrast(1.06) saturate(1.06)'
                            : '',
                      colorCssFilterStr,
                      trBlur > 0 ? `blur(${trBlur.toFixed(1)}px)` : ''
                    ].filter(Boolean).join(' ') || undefined
                  }}
                  className="object-contain relative z-10 cursor-move"
                  muted={isCurrentTrackMuted}
                  playsInline
                  onLoadedMetadata={(e) => {
                    const el = e.currentTarget;
                    const { videoWidth, videoHeight } = el;
                    const keyUrl = activeClip?.videoUrl || videoUrl;
                    if (videoWidth && videoHeight && keyUrl) {
                      const ratio = videoWidth / videoHeight;
                      setMediaAspectMap(prev => prev[keyUrl] === ratio ? prev : { ...prev, [keyUrl]: ratio });
                    }
                    if (pendingSeekRef.current && activeClip && pendingSeekRef.current.clipId === activeClip.id) {
                      const t = pendingSeekRef.current.targetTime;
                      if (Math.abs(el.currentTime - t) > 0.1) {
                        el.currentTime = t;
                      }
                      pendingSeekRef.current = null;
                    }
                  }}
                  onCanPlay={(e) => {
                    const el = e.currentTarget;
                    if (pendingSeekRef.current && activeClip && pendingSeekRef.current.clipId === activeClip.id) {
                      const t = pendingSeekRef.current.targetTime;
                      if (Math.abs(el.currentTime - t) > 0.1) {
                        el.currentTime = t;
                      }
                      pendingSeekRef.current = null;
                    }
                    if (isPlaying && el.paused) {
                      el.play().catch(() => {});
                    }
                  }}
                  onPointerDown={(e) => handleStageClipPointerDown(e, activeClip)}
                />

                {/* Live Magic Eraser Effect Layer (Real-time CSS blur + full-player inpaint preview) */}
                {activeClip && isCurrentTrackVisible && activeEraseRegionsNow.length > 0 && (() => {
                  const keyUrl = activeClip?.videoUrl || videoUrl;
                  const baseMediaAspect = keyUrl ? mediaAspectMap[keyUrl] || null : null;
                  return (
                    <div
                      style={{
                        transform: `translate(${transX}%, ${transY}%) scale(${scaleRatio * activeScaleX}, ${scaleRatio * activeScaleY})`,
                        zIndex: 11
                      }}
                      className="absolute inset-0 flex items-center justify-center pointer-events-none"
                    >
                      <div
                        style={{
                          ...(baseMediaAspect
                            ? {
                                aspectRatio: `${baseMediaAspect}`,
                                width: baseMediaAspect < stageAspectRatio ? 'auto' : '100%',
                                height: baseMediaAspect < stageAspectRatio ? '100%' : 'auto',
                                maxWidth: '100%',
                                maxHeight: '100%'
                              }
                            : { width: '100%', height: '100%' })
                        }}
                        className="relative overflow-hidden pointer-events-none"
                      >
                        {!isPlaying && liveErasePreviewUrl && activeInpaintRegions.length > 0 && (
                          <img
                            src={liveErasePreviewUrl}
                            alt=""
                            className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                          />
                        )}
                        {activeEraseRegionsNow.filter(r => r.mode === 'delogo' || (isPlaying && (r.mode || 'inpaint') === 'inpaint')).map((r) => (
                          <LiveDelogoCanvas
                            key={`delogo_${r.id}`}
                            videoRef={videoRef}
                            region={r}
                            isPlaying={isPlaying}
                            currentTime={currentTime}
                          />
                        ))}
                        {activeEraseRegionsNow.filter(r => r.mode === 'blur').map((r) => {
                          const blurPx = Math.max(3, Math.round((r.strength || 18) * 0.7));
                          const br = r.shape === 'ellipse' ? '9999px' : r.shape === 'roundrect' ? '14px' : '2px';
                          return (
                            <div
                              key={`fx_${r.id}`}
                              style={{
                                left: `${(r.x || 0) * 100}%`,
                                top: `${(r.y || 0) * 100}%`,
                                width: `${(r.w || 0.2) * 100}%`,
                                height: `${(r.h || 0.2) * 100}%`,
                                borderRadius: br,
                                backdropFilter: `blur(${blurPx}px)`,
                                WebkitBackdropFilter: `blur(${blurPx}px)`
                              }}
                              className="absolute pointer-events-none"
                            />
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                {/* Magic Eraser Interactive Regions Overlay (Selection Handles Only) */}
                {activeTab === 'eraser' && !isPlaying && activeClip && isCurrentTrackVisible && Array.isArray(activeClip.eraseRegions) && activeClip.eraseRegions.length > 0 && (() => {
                  const keyUrl = activeClip?.videoUrl || videoUrl;
                  const baseMediaAspect = keyUrl ? mediaAspectMap[keyUrl] || null : null;
                  return (
                    <div
                      style={{
                        transform: `translate(${transX}%, ${transY}%) scale(${scaleRatio * activeScaleX}, ${scaleRatio * activeScaleY})`,
                        zIndex: 25
                      }}
                      className="absolute inset-0 flex items-center justify-center pointer-events-none"
                    >
                      <div
                        style={{
                          ...(baseMediaAspect
                            ? {
                                aspectRatio: `${baseMediaAspect}`,
                                width: baseMediaAspect < stageAspectRatio ? 'auto' : '100%',
                                height: baseMediaAspect < stageAspectRatio ? '100%' : 'auto',
                                maxWidth: '100%',
                                maxHeight: '100%'
                              }
                            : { width: '100%', height: '100%' })
                        }}
                        className="relative pointer-events-none"
                      >
                        {activeClip.eraseRegions.map((r, rIdx) => {
                          const isSel = selectedEraseRegionId === r.id;
                          const br = r.shape === 'ellipse' ? '9999px' : r.shape === 'roundrect' ? '14px' : '3px';
                          return (
                            <div
                              key={r.id}
                              onPointerDown={(e) => handleEraseRegionPointerDown(e, r, e.currentTarget.parentElement)}
                              style={{
                                left: `${(r.x || 0) * 100}%`,
                                top: `${(r.y || 0) * 100}%`,
                                width: `${(r.w || 0.2) * 100}%`,
                                height: `${(r.h || 0.2) * 100}%`,
                                borderRadius: br,
                                backgroundColor: 'transparent',
                                border: isSel ? '2px dashed #fb7185' : '1.5px dashed rgba(251, 113, 133, 0.75)',
                                boxShadow: isSel ? '0 0 12px rgba(244, 63, 94, 0.35)' : 'none'
                              }}
                              className="absolute pointer-events-auto cursor-move select-none"
                            >
                              <span className="absolute -top-5 left-0 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-bold shadow pointer-events-none whitespace-nowrap">
                                #{rIdx + 1} {r.mode === 'blur' ? 'Desfoque' : r.mode === 'delogo' ? (isErasePreviewLoading ? 'Suavizando...' : 'Suavizar') : (isErasePreviewLoading ? 'IA processando...' : 'Apagar (IA)')}
                              </span>
                              {['nw', 'ne', 'sw', 'se'].map((corner) => {
                                const posCls =
                                  corner === 'nw' ? '-top-1.5 -left-1.5 cursor-nwse-resize' :
                                  corner === 'ne' ? '-top-1.5 -right-1.5 cursor-nesw-resize' :
                                  corner === 'sw' ? '-bottom-1.5 -left-1.5 cursor-nesw-resize' :
                                  '-bottom-1.5 -right-1.5 cursor-nwse-resize';
                                return (
                                  <div
                                    key={corner}
                                    onPointerDown={(e) => handleEraseRegionResizeStart(e, r, corner, e.currentTarget.parentElement.parentElement)}
                                    className={`absolute ${posCls} w-3 h-3 rounded-full bg-white border-2 border-rose-500 shadow pointer-events-auto`}
                                  />
                                );
                              })}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                {/* Vignette overlay for fine color adjustments */}
                {vignetteStrength > 0 && isCurrentTrackVisible && (
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      zIndex: 10,
                      background: `radial-gradient(circle, transparent ${Math.max(25, 65 - vignetteStrength * 0.35)}%, rgba(0, 0, 0, ${(vignetteStrength / 100 * 0.85).toFixed(3)}) 100%)`
                    }}
                  />
                )}

                {/* Interactive Corner Resize Box for Selected Base Clip (hidden during playback or eraser mode) */}
                {activeClip && selectedClipId === activeClip.id && isCurrentTrackVisible && !isPlaying && activeTab !== 'eraser' && (() => {
                  const keyUrl = activeClip?.videoUrl || videoUrl;
                  const baseMediaAspect = keyUrl ? mediaAspectMap[keyUrl] || null : null;
                  return (
                    <div
                      style={{
                        transform: `translate(${transX}%, ${transY}%) scale(${scaleRatio * activeScaleX}, ${scaleRatio * activeScaleY})`,
                        zIndex: 11
                      }}
                      className="absolute inset-0 flex items-center justify-center pointer-events-none"
                    >
                      <div
                        style={{
                          ...(baseMediaAspect
                            ? {
                                aspectRatio: `${baseMediaAspect}`,
                                width: baseMediaAspect < stageAspectRatio ? 'auto' : '100%',
                                height: baseMediaAspect < stageAspectRatio ? '100%' : 'auto',
                                maxWidth: '100%',
                                maxHeight: '100%'
                              }
                            : { width: '100%', height: '100%' }),
                          outline: `${(2 / Math.max(0.05, Math.min(scaleRatio * activeScaleX, scaleRatio * activeScaleY))).toFixed(2)}px solid rgba(34, 211, 238, 0.95)`,
                          boxShadow: `0 0 ${(18 / Math.max(0.05, Math.min(scaleRatio * activeScaleX, scaleRatio * activeScaleY))).toFixed(2)}px rgba(34, 211, 238, 0.25)`
                        }}
                        className="relative pointer-events-none"
                      >
                        {['nw', 'n', 'ne', 'w', 'e', 'sw', 's', 'se'].map(corner => {
                          const effX = Math.max(0.05, scaleRatio * activeScaleX);
                          const effY = Math.max(0.05, scaleRatio * activeScaleY);
                          const posCls =
                            corner === 'nw' ? '-top-1.5 -left-1.5 cursor-nwse-resize' :
                              corner === 'n' ? '-top-1.5 left-1/2 cursor-ns-resize' :
                                corner === 'ne' ? '-top-1.5 -right-1.5 cursor-nesw-resize' :
                                  corner === 'w' ? 'top-1/2 -left-1.5 cursor-ew-resize' :
                                    corner === 'e' ? 'top-1/2 -right-1.5 cursor-ew-resize' :
                                      corner === 'sw' ? '-bottom-1.5 -left-1.5 cursor-nesw-resize' :
                                        corner === 's' ? '-bottom-1.5 left-1/2 cursor-ns-resize' :
                                          '-bottom-1.5 -right-1.5 cursor-nwse-resize';
                          const tx = (corner === 'n' || corner === 's') ? 'translate(-50%, 0) ' : (corner === 'w' || corner === 'e') ? 'translate(0, -50%) ' : '';
                          return (
                            <div
                              key={corner}
                              onPointerDown={(e) => handleStageClipResizeStart(e, activeClip, corner)}
                              style={{ transform: `${tx}scale(${(1 / effX).toFixed(4)}, ${(1 / effY).toFixed(4)})` }}
                              className={`pointer-events-auto absolute ${posCls} w-3 h-3 rounded-sm bg-cyan-400 border-2 border-slate-950 shadow-md`}
                              title={corner === 'w' || corner === 'e' ? 'Arraste para ajustar largura' : corner === 'n' || corner === 's' ? 'Arraste para ajustar altura' : 'Arraste para redimensionar'}
                            />
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                {/* Upper-track Simultaneous Video Layers (PiP / Side-by-Side) */}
                {overlayVideoLayers.map((ovClip, idx) => {
                  const ovTrack = tracks.find(t => t.id === (ovClip.trackId || 'track_1'));
                  return (
                    <OverlayVideoLayer
                      key={ovClip.id}
                      clip={ovClip}
                      currentTime={currentTime}
                      isPlaying={isPlaying}
                      muteOriginal={muteOriginal}
                      trackMuted={ovTrack?.muted === true}
                      zIndex={12 + idx}
                      stageAspectRatio={stageAspectRatio}
                      isSelected={selectedClipId === ovClip.id && !isPlaying}
                      onPointerDown={handleStageClipPointerDown}
                      onResizeStart={handleStageClipResizeStart}
                    />
                  );
                })}

                {/* Live Transition Flash / Fade Overlay */}
                {trFlashColor && trFlashOpacity > 0.01 && (
                  <div
                    className="absolute inset-0 z-15 pointer-events-none"
                    style={{ backgroundColor: trFlashColor, opacity: trFlashOpacity }}
                  />
                )}

                {/* Live End-of-Video Outro Transition Preview */}
                {(() => {
                  const outroFx = transitions?.outroEffect || 'none';
                  const outroDur = Math.max(0.2, Number(transitions?.outroDuration) || 1.5);
                  if (outroFx === 'none' || duration <= 0) return null;
                  const outroStart = Math.max(0, duration - outroDur);
                  if (currentTime < outroStart) return null;
                  const p = Math.min(1, Math.max(0, (currentTime - outroStart) / outroDur));
                  if (outroFx === 'fade_white') {
                    return <div className="absolute inset-0 z-35 pointer-events-none bg-white" style={{ opacity: p }} />;
                  }
                  if (outroFx === 'vignette_close') {
                    return (
                      <div
                        className="absolute inset-0 z-35 pointer-events-none"
                        style={{
                          background: `radial-gradient(circle, rgba(0,0,0,${(p * 0.85).toFixed(3)}) ${(1 - p) * 65}%, rgba(0,0,0,1) ${(1 - p) * 95}%)`,
                          opacity: Math.min(1, p * 1.15)
                        }}
                      />
                    );
                  }
                  return <div className="absolute inset-0 z-35 pointer-events-none bg-black" style={{ opacity: p }} />;
                })()}

                {/* If current track is hidden, show overlay placeholder */}
                {!isCurrentTrackVisible && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/80 text-slate-400 z-10 pointer-events-none text-xs">
                    <EyeOff className="w-6 h-6 mb-1 text-slate-500" />
                    <span>Camada Oculta</span>
                  </div>
                )}

                {/* Logo / Image Overlay Live Preview (Timeline Logo clips OR legacy logoOverlay) */}
                {activeLogoClips.length > 0 ? (
                  activeLogoClips.map((lc) => {
                    const hasCustomCoords = lc.posX !== undefined && lc.posY !== undefined;
                    let lcPos = 'top-4 right-4';
                    if (!hasCustomCoords) {
                      if (lc.position === 'top-left') lcPos = 'top-4 left-4';
                      else if (lc.position === 'bottom-right') lcPos = 'bottom-6 right-4';
                      else if (lc.position === 'bottom-left') lcPos = 'bottom-6 left-4';
                      else if (lc.position === 'center') lcPos = 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2';
                    }
                    const isLogoSelected = selectedClipId === lc.id && !isPlaying;
                    return (
                      <div
                        key={lc.id}
                        onPointerDown={(e) => handleLogoPointerDown(e, lc)}
                        className={`absolute ${hasCustomCoords ? '' : lcPos} cursor-move select-none z-20 ${isLogoSelected ? 'ring-2 ring-cyan-400 rounded-md' : ''}`}
                        style={{
                          ...(hasCustomCoords ? { left: `${lc.posX}%`, top: `${lc.posY}%`, transform: 'translate(-50%, -50%)' } : {}),
                          width: `${lc.scale || 15}%`,
                          opacity: (lc.opacity ?? 100) / 100
                        }}
                      >
                        <img
                          src={lc.videoUrl}
                          alt={lc.videoName || 'Logo'}
                          className="w-full h-auto object-contain drop-shadow-md pointer-events-none"
                        />
                      </div>
                    );
                  })
                ) : logoOverlay?.enabled && logoOverlay?.url ? (
                  <div
                    className={`absolute ${(logoOverlay.posX !== undefined && logoOverlay.posY !== undefined) ? '' : logoPosClass} pointer-events-none z-20`}
                    style={{
                      ...(logoOverlay.posX !== undefined && logoOverlay.posY !== undefined
                        ? { left: `${logoOverlay.posX}%`, top: `${logoOverlay.posY}%`, transform: 'translate(-50%, -50%)' }
                        : {}),
                      width: `${logoOverlay.scale || 15}%`,
                      opacity: (logoOverlay.opacity || 100) / 100
                    }}
                  >
                    <img
                      src={logoOverlay.url}
                      alt="Logo"
                      className="w-full h-auto object-contain drop-shadow-md"
                    />
                  </div>
                ) : null}

                {/* Subtitle Overlay Live Preview (CapCut-style + Multiple Simultaneous Texts) */}
                {activeSubs.map((activeSub) => {
                  const subStyle = { ...subtitleStyle, ...(activeSub.style || {}) };
                  const dur = Math.max(0.1, (activeSub.end || 0) - (activeSub.start || 0));
                  const LEGACY_SUB_IN = {
                    fade: 'fade_in',
                    pop: 'pop_in',
                    'slide-up': 'slide_up_in',
                    'slide-down': 'slide_down_in',
                    'slide-left': 'slide_left_in',
                    'slide-right': 'slide_right_in'
                  };
                  const LEGACY_SUB_OUT = {
                    fade: 'fade_out',
                    pop: 'pop_out',
                    'slide-up': 'slide_up_out',
                    'slide-down': 'slide_down_out'
                  };
                  const rawAnimIn = subStyle.animIn || 'pop';
                  const rawAnimOut = subStyle.animOut || 'fade';
                  const animIn = LEGACY_SUB_IN[rawAnimIn] || rawAnimIn;
                  const animOut = LEGACY_SUB_OUT[rawAnimOut] || rawAnimOut;
                  let inAnimDur = animIn !== 'none' ? Math.max(0.05, Number(subStyle.animInDuration ?? subStyle.animDuration ?? 0.25)) : 0;
                  let outAnimDur = animOut !== 'none' ? Math.max(0.05, Number(subStyle.animOutDuration ?? subStyle.animDuration ?? 0.25)) : 0;
                  if (inAnimDur + outAnimDur > dur && dur > 0.05) {
                    const r = dur / (inAnimDur + outAnimDur);
                    inAnimDur *= r;
                    outAnimDur *= r;
                  }
                  const elapsed = Math.max(0, currentTime - (activeSub.start || 0));
                  const remaining = Math.max(0, (activeSub.end || 0) - currentTime);
                  const inP = inAnimDur > 0 ? Math.min(1, elapsed / inAnimDur) : 1;
                  const outP = outAnimDur > 0 ? Math.min(1, remaining / outAnimDur) : 1;
                  const granularity = subStyle.animGranularity || 'phrase';

                  const computeAnimTransform = (pIn, pOut) => {
                    let opacity = 1;
                    let scale = 1;
                    let tx = 0;
                    let ty = 0;
                    let rotate = 0;
                    let clipPath = undefined;
                    let blur = 0;

                    if (pIn < 1) {
                      if (animIn === 'typewriter') {
                        opacity *= pIn >= 0.5 ? 1 : 0;
                      } else if (animIn !== 'none') {
                        const ca = computeClipAnimationFrame(
                          { animIn, animInDur: 1, animOut: 'none' },
                          pIn,
                          10
                        );
                        opacity *= ca.opacity;
                        scale *= ca.scale;
                        tx += ca.translateX * 3.2;
                        ty += ca.translateY * 2.2;
                        rotate += ca.rotate;
                        if (ca.clipPath) clipPath = ca.clipPath;
                        blur = Math.max(blur, ca.blur);
                      }
                    }

                    if (pOut < 1 && animOut !== 'none') {
                      const ca = computeClipAnimationFrame(
                        { animIn: 'none', animOut, animOutDur: 1 },
                        10 - pOut,
                        10
                      );
                      const edgeFade = ca.opacity >= 0.99 ? Math.min(1, pOut * 2.5) : 1;
                      opacity *= ca.opacity * edgeFade;
                      scale *= ca.scale;
                      tx += ca.translateX * 3.5;
                      ty += ca.translateY * 2.5;
                      rotate += ca.rotate;
                      if (ca.clipPath) clipPath = ca.clipPath;
                      blur = Math.max(blur, ca.blur);
                    }
                    return { opacity, scale, tx, ty, rotate, clipPath, blur };
                  };

                  const outlineW = subStyle.outlineWidth ?? 3;
                  const hasBg = subStyle.bgColor && subStyle.bgColor !== 'none';
                  const outlineCol = subStyle.outlineColor || '#000000';
                  const textShadow = !hasBg && outlineW > 0
                    ? `0 0 ${outlineW * 2}px ${outlineCol}, -${outlineW}px -${outlineW}px 0 ${outlineCol}, ${outlineW}px -${outlineW}px 0 ${outlineCol}, -${outlineW}px ${outlineW}px 0 ${outlineCol}, ${outlineW}px ${outlineW}px 0 ${outlineCol}`
                    : 'none';

                  const isSegmented = granularity === 'word' || granularity === 'char' || animIn === 'typewriter';
                  const wholeAnim = isSegmented ? { opacity: 1, scale: 1, tx: 0, ty: 0, rotate: 0, clipPath: undefined, blur: 0 } : computeAnimTransform(inP, outP);

                  const parseSubtitleRuns = (rawText) => {
                    const str = String(rawText || '');
                    const runs = [];
                    const tagRe = /<\/?([biu])>/gi;
                    let lastIdx = 0;
                    let bCount = 0;
                    let iCount = 0;
                    let uCount = 0;
                    let m;
                    while ((m = tagRe.exec(str)) !== null) {
                      if (m.index > lastIdx) {
                        runs.push({
                          text: str.slice(lastIdx, m.index),
                          bold: bCount > 0,
                          italic: iCount > 0,
                          underline: uCount > 0
                        });
                      }
                      const isClose = m[0].startsWith('</');
                      const tag = m[1].toLowerCase();
                      if (tag === 'b') bCount = Math.max(0, bCount + (isClose ? -1 : 1));
                      if (tag === 'i') iCount = Math.max(0, iCount + (isClose ? -1 : 1));
                      if (tag === 'u') uCount = Math.max(0, uCount + (isClose ? -1 : 1));
                      lastIdx = tagRe.lastIndex;
                    }
                    if (lastIdx < str.length) {
                      runs.push({
                        text: str.slice(lastIdx),
                        bold: bCount > 0,
                        italic: iCount > 0,
                        underline: uCount > 0
                      });
                    }
                    return runs;
                  };

                  const renderFormattedPhrase = () => {
                    const runs = parseSubtitleRuns(activeSub.text);
                    const baseBold = (subStyle.bold ?? true);
                    const baseItalic = Boolean(subStyle.italic);
                    const baseUnderline = Boolean(subStyle.underline);
                    return runs.map((run, rIdx) => (
                      <span
                        key={rIdx}
                        style={{
                          fontWeight: run.bold ? 800 : (baseBold ? 800 : 400),
                          fontStyle: (run.italic || baseItalic) ? 'italic' : 'normal',
                          textDecoration: (run.underline || baseUnderline) ? 'underline' : 'none'
                        }}
                      >
                        {run.text}
                      </span>
                    ));
                  };

                  const renderSegmentedText = () => {
                    const runs = parseSubtitleRuns(activeSub.text);
                    const mode = (granularity === 'phrase' && animIn === 'typewriter') ? 'char' : granularity;
                    const flatTokens = [];
                    runs.forEach(run => {
                      const parts = mode === 'word' ? run.text.split(/(\s+)/) : Array.from(run.text);
                      parts.forEach(tok => {
                        if (tok) flatTokens.push({ tok, bold: run.bold, italic: run.italic, underline: run.underline });
                      });
                    });
                    const activeIndices = [];
                    flatTokens.forEach((item, idx) => {
                      if (item.tok && !/^\s+$/.test(item.tok)) activeIndices.push(idx);
                    });
                    const total = Math.max(1, activeIndices.length);
                    const indexMap = new Map(activeIndices.map((tokIdx, order) => [tokIdx, order]));
                    const baseBold = (subStyle.bold ?? true);
                    const baseItalic = Boolean(subStyle.italic);
                    const baseUnderline = Boolean(subStyle.underline);

                    return flatTokens.map((item, idx) => {
                      const { tok } = item;
                      if (tok === '\n') return <br key={idx} />;
                      if (/^\s+$/.test(tok)) {
                        return <span key={idx} className="whitespace-pre">{tok}</span>;
                      }
                      const order = indexMap.get(idx) ?? 0;
                      const startFrac = (order / total) * 0.7;
                      const tokenInP = animIn === 'none' ? 1 : Math.max(0, Math.min(1, (inP - startFrac) / 0.3));
                      const outDelay = (order / total) * 0.7;
                      const tokenOutP = animOut === 'none' ? 1 : Math.max(0, Math.min(1, (outP - (1 - outDelay - 0.3)) / 0.3));
                      const { opacity, scale, tx, ty, rotate } = computeAnimTransform(tokenInP, tokenOutP);

                      return (
                        <span
                          key={idx}
                          className="inline-block"
                          style={{
                            opacity,
                            transform: `translate(${tx}px, ${ty}px) rotate(${rotate || 0}deg) scale(${scale})`,
                            fontWeight: item.bold ? 800 : (baseBold ? 800 : 400),
                            fontStyle: (item.italic || baseItalic) ? 'italic' : 'normal',
                            textDecoration: (item.underline || baseUnderline) ? 'underline' : 'none'
                          }}
                        >
                          {tok}
                        </span>
                      );
                    });
                  };

                  const subPosX = evaluateKeyframes(activeSub.keyframes?.posX, elapsed, activeSub.posX ?? subStyle.posX ?? 0);
                  const subPosY = evaluateKeyframes(activeSub.keyframes?.posY, elapsed, activeSub.posY ?? subStyle.posY ?? 82);
                  const isSubSelected = selectedSubtitleId === activeSub.id && !isPlaying;

                  return (
                    <div
                      key={activeSub.id}
                      onPointerDown={(e) => handleSubtitlePointerDown(e, activeSub)}
                      className={`absolute z-30 max-w-[90%] cursor-move select-none ${isSubSelected ? 'ring-2 ring-purple-400 rounded-lg shadow-[0_0_16px_rgba(192,132,252,0.4)]' : ''
                        }`}
                      style={{
                        left: `${50 + subPosX}%`,
                        top: `${subPosY}%`,
                        width: 'max-content',
                        transform: `translate(-50%, -50%) translate(${wholeAnim.tx}px, ${wholeAnim.ty}px) rotate(${wholeAnim.rotate || 0}deg) scale(${wholeAnim.scale})`,
                        opacity: wholeAnim.opacity,
                        clipPath: wholeAnim.clipPath,
                        filter: wholeAnim.blur > 0 ? `blur(${wholeAnim.blur.toFixed(1)}px)` : undefined
                      }}
                    >
                    <div
                      className={`text-center px-3 py-1 ${hasBg ? 'rounded-xl' : 'rounded-lg'} whitespace-pre-wrap ${
                        (subStyle.bold ?? true) ? 'font-extrabold' : 'font-normal'
                      } ${(subStyle.uppercase ?? true) ? 'uppercase' : ''}`}
                      style={{
                        maxWidth: '100%',
                        fontFamily: subStyle.fontFamily || 'Montserrat, sans-serif',
                        fontStyle: subStyle.italic ? 'italic' : 'normal',
                        textDecoration: subStyle.underline ? 'underline' : 'none',
                        color: subStyle.color || '#FACC15',
                        fontSize: `${subStyle.fontSize || 24}px`,
                        background:
                          subStyle.bgColor === 'gradient-blue'
                            ? 'linear-gradient(90deg, rgba(14,116,144,0.94) 0%, rgba(14,116,144,0.6) 55%, rgba(14,116,144,0) 100%)'
                            : subStyle.bgColor === 'gradient-dark'
                            ? 'linear-gradient(90deg, rgba(15,23,42,0.92) 0%, rgba(15,23,42,0.55) 55%, rgba(15,23,42,0) 100%)'
                            : subStyle.bgColor === 'gradient-purple'
                            ? 'linear-gradient(90deg, rgba(79,70,229,0.92) 0%, rgba(79,70,229,0.55) 55%, rgba(79,70,229,0) 100%)'
                            : hasBg
                            ? subStyle.bgColor
                            : 'transparent',
                        paddingRight: subStyle.bgColor?.startsWith('gradient-') ? '32px' : undefined,
                        textShadow,
                        letterSpacing: '0.04em',
                        lineHeight: '1.2'
                      }}
                    >
                      {isSegmented ? renderSegmentedText() : renderFormattedPhrase()}
                    </div>
                    {/* 6-point resize handles (4 corners + top-middle + bottom-middle) */}
                    {isSubSelected && ['nw', 'n', 'ne', 'sw', 's', 'se'].map(corner => {
                      const posCls =
                        corner === 'nw' ? '-top-1.5 -left-1.5 cursor-nwse-resize' :
                        corner === 'n' ? '-top-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize' :
                        corner === 'ne' ? '-top-1.5 -right-1.5 cursor-nesw-resize' :
                        corner === 'sw' ? '-bottom-1.5 -left-1.5 cursor-nesw-resize' :
                        corner === 's' ? '-bottom-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize' :
                        '-bottom-1.5 -right-1.5 cursor-nwse-resize';
                      return (
                        <div
                          key={corner}
                          onPointerDown={(e) => handleSubtitleResizeStart(e, activeSub, corner)}
                          className={`absolute ${posCls} w-3 h-3 rounded-sm bg-purple-400 border-2 border-slate-950 shadow-md z-40`}
                                  title="Arraste para redimensionar o texto"
                                />
                              );
                            })
                  }
                  </div>
            );
              })}

            {/* Discreet Watermark-style Fullscreen Button (bottom-right) */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleFullscreen();
              }}
              className="absolute bottom-2.5 right-2.5 z-40 p-1.5 rounded-lg bg-black/35 hover:bg-black/75 text-white/55 hover:text-white opacity-60 hover:opacity-100 backdrop-blur-sm border border-white/10 transition cursor-pointer"
              title="Tela Cheia (Fullscreen)"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </>
          ) : (effectiveAudioList.length > 0 || duration > 0) ? (
          <div className="flex flex-col items-center justify-center p-8 text-center">
            <button
              type="button"
              onClick={togglePlay}
              className="w-20 h-20 rounded-full bg-gradient-to-br from-emerald-500/20 to-indigo-500/20 border-2 border-emerald-400/50 hover:border-emerald-300 flex items-center justify-center mb-4 shadow-lg shadow-emerald-500/15 transition cursor-pointer group"
              title="Reproduzir / Pausar Áudio (Espaço)"
            >
              {isPlaying ? (
                <Pause className="w-8 h-8 text-emerald-300" />
              ) : (
                <Play className="w-8 h-8 text-emerald-300 ml-1 group-hover:scale-110 transition" />
              )}
            </button>
            <div className="flex items-center gap-2 text-emerald-300 font-bold text-sm">
              <Music className="w-4 h-4" />
              <span>Modo Estúdio de Áudio</span>
            </div>
            <p className="text-xs text-slate-400 mt-1 max-w-[300px]">
              {effectiveAudioList.length} faixa(s) de áudio pronta(s) para pré-visualização e exportação em MP3, WAV, OGG ou M4A.
            </p>
          </div>
          ) : (
          <div className="flex flex-col items-center justify-center p-8 text-center text-slate-500">
            <div className="w-16 h-16 rounded-2xl bg-slate-900/80 border border-slate-800 flex items-center justify-center mb-3">
              <Play className="w-7 h-7 text-slate-600 ml-1" />
            </div>
            <p className="text-sm font-semibold text-slate-400">Nenhum vídeo carregado</p>
            <p className="text-xs text-slate-600 mt-1 max-w-[280px]">
              Importe um vídeo no topo ou selecione no Banco de Mídias para começar.
            </p>
          </div>
          )}
        </div>
      </div>

      {/* Status Badges Strip (Outside video area so preview stays 100% unobstructed) */}
      {videoUrl && (
        (transformHud ||
          (activeClip?.enhancement && activeClip.enhancement !== 'none') ||
          (enhancement !== 'none') ||
          (activeClip?.speed && activeClip.speed !== 1.0) ||
          (activeClip?.scale && activeClip.scale !== 100) ||
          activeClip?.fadeIn > 0 ||
          activeClip?.fadeOut > 0) && (
          <div className="w-full max-w-2xl mx-auto mt-1.5 px-2 flex flex-wrap items-center justify-center gap-1.5 shrink-0 z-30 pointer-events-none">
            {transformHud && (
              <div className="px-2.5 py-0.5 rounded bg-slate-950/95 border border-cyan-500/60 text-cyan-300 font-mono text-[10px] font-bold shadow">
                {transformHud}
              </div>
            )}
            {(activeClip?.enhancement && activeClip.enhancement !== 'none') || (enhancement !== 'none') ? (
              <div className="flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-950/90 border border-indigo-500/50 text-[10px] font-bold text-indigo-200">
                <Check className="w-3 h-3 text-emerald-400 stroke-[3]" />
                <span>
                  {activeEnhancement === 'cas_rtx' || activeEnhancement === 'sharpen'
                    ? '⚡ Super Nitidez RTX (CAS)'
                    : activeEnhancement === 'whatsapp_turbo'
                      ? 'WhatsApp Turbo HD'
                      : activeEnhancement === 'super_1080p'
                        ? 'Upscale Full HD'
                        : 'Melhoria Ativa'}
                </span>
              </div>
            ) : null}
            {activeClip?.speed && activeClip.speed !== 1.0 && (
              <div className="px-2 py-0.5 rounded bg-amber-950/90 border border-amber-500/50 text-[10px] font-bold text-amber-300">
                {activeClip.speed}x
              </div>
            )}
            {activeClip?.scale && activeClip.scale !== 100 && (
              <div className="px-2 py-0.5 rounded bg-cyan-950/90 border border-cyan-500/50 text-[10px] font-bold text-cyan-300">
                Escala: {activeClip.scale}%
              </div>
            )}
            {(activeClip?.fadeIn > 0 || activeClip?.fadeOut > 0) && (
              <div className="px-2 py-0.5 rounded bg-purple-950/90 border border-purple-500/50 text-[10px] font-bold text-purple-300">
                Fade: In {activeClip.fadeIn || 0}s | Out {activeClip.fadeOut || 0}s
              </div>
            )}
          </div>
        )
      )}

      {/* Bottom Floating Controls Bar */ }
    {
      (videoUrl || clips.length > 0 || effectiveAudioList.length > 0 || duration > 0) && (
        <div className={`w-full max-w-2xl mx-auto px-4 py-2 rounded-xl bg-[#141724]/95 backdrop-blur-md border border-slate-800 flex items-center justify-between shadow-lg shrink-0 z-30 ${
          isFullscreen
            ? 'fixed bottom-4 left-1/2 -translate-x-1/2 opacity-0 hover:opacity-100 transition-opacity duration-200'
            : 'mt-2'
        }`}>
          {/* Left: Timecode */}
          <div className="flex items-center gap-2 font-mono text-xs text-slate-300">
            <span className="font-semibold text-indigo-400">{formatTime(currentTime)}</span>
            <span className="text-slate-600">/</span>
            <span className="text-slate-400">{formatTime(duration)}</span>
          </div>

          {/* Center: Playback Controls */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => skipTime(-5)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
              title="Voltar 5 segundos (Seta Esquerda)"
            >
              <RotateCcw className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={togglePlay}
              className="w-9 h-9 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white flex items-center justify-center shadow-md shadow-indigo-600/30 transition cursor-pointer"
              title="Play / Pause (Espaço)"
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
            </button>

            <button
              type="button"
              onClick={() => skipTime(5)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
              title="Avançar 5 segundos (Seta Direita)"
            >
              <RotateCw className="w-4 h-4" />
            </button>
          </div>

          {/* Right: Quick Mute / Status */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (videoRef?.current) {
                  videoRef.current.muted = !videoRef.current.muted;
                }
              }}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
              title={isCurrentTrackMuted ? 'Desmutar' : 'Mutar'}
            >
              {isCurrentTrackMuted ? <VolumeX className="w-4 h-4 text-amber-400" /> : <Volume2 className="w-4 h-4 text-slate-300" />}
            </button>
          </div>
        </div>
      )
    }
    </div >
  );
  }
