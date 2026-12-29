import { spawn } from 'child_process';
import path from 'path';
import fs from 'fs';
import os from 'os';
import zlib from 'zlib';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function findBinaryPath(exeName, fallbackCmd) {
  const localAppData = process.env.LOCALAPPDATA || '';
  const candidates = [
    process.resourcesPath ? path.join(process.resourcesPath, 'bin', exeName) : '',
    path.join(process.cwd(), 'bin', exeName),
    path.join(process.cwd(), exeName),
    localAppData ? path.join(localAppData, 'Microsoft', 'WinGet', 'Links', exeName) : '',
  ].filter(Boolean);

  if (localAppData) {
    const wingetPkgDir = path.join(localAppData, 'Microsoft', 'WinGet', 'Packages');
    try {
      if (fs.existsSync(wingetPkgDir)) {
        for (const pkg of fs.readdirSync(wingetPkgDir)) {
          if (!pkg.startsWith('Gyan.FFmpeg')) continue;
          const pkgPath = path.join(wingetPkgDir, pkg);
          for (const sub of fs.readdirSync(pkgPath)) {
            candidates.push(path.join(pkgPath, sub, 'bin', exeName));
          }
        }
      }
    } catch (e) {}
  }

  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).size > 1000) {
      return c;
    }
  }
  return fallbackCmd;
}

export function getFFmpegPath() {
  return findBinaryPath('ffmpeg.exe', 'ffmpeg');
}

export function getFFprobePath() {
  return findBinaryPath('ffprobe.exe', 'ffprobe');
}

let cachedHwInfo = null;
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

async function probeSystemHardwareQuick() {
  const cpus = os.cpus() || [];
  const cpuModel = (cpus[0]?.model || 'CPU Desconhecida').trim();
  const cpuThreads = Math.max(1, cpus.length);
  const ramBytes = os.totalmem();
  const ramGB = Math.round((ramBytes / (1024 ** 3)) * 10) / 10;

  let cpuCores = Math.max(1, Math.floor(cpuThreads / 2));
  let ramSpeedMHz = 0;
  let gpuDetails = [];

  if (process.platform === 'win32') {
    try {
      const { execSync } = await import('child_process');
      const psCmd = `
        $cpu = Get-CimInstance Win32_Processor | Select-Object -First 1 NumberOfCores, NumberOfLogicalProcessors, Name;
        $ram = Get-CimInstance Win32_PhysicalMemory | Select-Object -ExpandProperty Speed;
        $gpus = Get-CimInstance Win32_VideoController | Select-Object Name, AdapterRAM;
        @{ cpu = $cpu; ramSpeeds = @($ram); gpus = @($gpus) } | ConvertTo-Json -Compress
      `;
      const out = execSync(`powershell.exe -NoProfile -Command "${psCmd.replace(/\r?\n/g, ' ').replace(/"/g, '\\"')}"`, {
        timeout: 5000,
        encoding: 'utf-8'
      });
      const parsed = JSON.parse(out.trim());
      if (parsed?.cpu?.NumberOfCores) cpuCores = Number(parsed.cpu.NumberOfCores) || cpuCores;
      if (Array.isArray(parsed?.ramSpeeds) && parsed.ramSpeeds.length > 0) {
        ramSpeedMHz = Math.max(...parsed.ramSpeeds.map(s => Number(s) || 0));
      }
      if (Array.isArray(parsed?.gpus)) {
        gpuDetails = parsed.gpus.map(g => ({
          name: String(g?.Name || '').trim(),
          vramGB: g?.AdapterRAM ? Math.round((Number(g.AdapterRAM) / (1024 ** 3)) * 10) / 10 : 0
        })).filter(g => g.name);
      }
    } catch (e) {
      console.warn('[HW Probe] Fallback detecção:', e.message);
    }
  }

  const gpuNames = gpuDetails.map(g => g.name);
  const signature = `${cpuModel}|${cpuCores}|${cpuThreads}|${ramGB}|${ramSpeedMHz}|${gpuNames.join(',')}`;
  return { cpuModel, cpuCores, cpuThreads, ramGB, ramSpeedMHz, gpuDetails, gpuNames, signature };
}

function computeOptimalTuning(hw) {
  const optimalOnnxThreads = hw.cpuCores >= 8
    ? Math.max(4, Math.min(hw.cpuCores, Math.round(hw.cpuThreads * 0.43)))
    : Math.max(2, Math.min(hw.cpuThreads, hw.cpuCores));
  const ffmpegThreads = Math.max(2, Math.min(hw.cpuThreads, hw.cpuCores + 2));
  const ramTier = hw.ramGB >= 16 ? 'high' : hw.ramGB >= 8 ? 'medium' : 'low';
  const maxVram = Math.max(0, ...(hw.gpuDetails || []).map(g => g.vramGB || 0));
  const nvencPreset = maxVram >= 6 ? 'p4' : 'p2';
  return { optimalOnnxThreads, ffmpegThreads, ramTier, nvencPreset };
}

// Dynamic Hardware & GPU Detection + Persistent Monthly Profile
export async function loadOrCalibrateHardwareProfile(dataDir = null, force = false) {
  const profilePath = dataDir ? path.join(dataDir, 'hardware_profile.json') : null;

  if (!force && profilePath && fs.existsSync(profilePath)) {
    try {
      const saved = JSON.parse(fs.readFileSync(profilePath, 'utf-8').replace(/^\uFEFF/, ''));
      if (saved && saved.encoder && saved.calibratedAt) {
        cachedHwInfo = saved;
        const ageMs = Date.now() - new Date(saved.calibratedAt).getTime();
        const lastCheckMs = saved.lastCheckedAt ? Date.now() - new Date(saved.lastCheckedAt).getTime() : ageMs;
        if (lastCheckMs >= THIRTY_DAYS_MS) {
          setTimeout(async () => {
            try {
              const quick = await probeSystemHardwareQuick();
              if (quick.signature !== saved.signature) {
                console.log('[HW Profile] Mudança de hardware detectada na checagem mensal. Recalibrando...');
                await loadOrCalibrateHardwareProfile(dataDir, true);
              } else {
                const refreshed = { ...saved, lastCheckedAt: new Date().toISOString() };
                cachedHwInfo = refreshed;
                fs.writeFileSync(profilePath, JSON.stringify(refreshed, null, 2), 'utf-8');
                console.log('[HW Profile] Checagem mensal OK — hardware inalterado.');
              }
            } catch {}
          }, 4000);
        }
        return cachedHwInfo;
      }
    } catch {}
  }

  const ffmpegBin = getFFmpegPath();
  const quick = await probeSystemHardwareQuick();

  const testEncoder = (encName) => {
    return new Promise((resolve) => {
      const proc = spawn(ffmpegBin, [
        '-f', 'lavfi', '-i', 'nullsrc=s=256x256:r=1',
        '-c:v', encName,
        '-t', '0.1',
        '-f', 'null', '-'
      ]);
      proc.on('close', code => resolve(code === 0));
      proc.on('error', () => resolve(false));
    });
  };

  let bestEncoder = 'libx264';
  let encoderType = 'cpu';
  let encoderLabel = 'CPU Multi-Core';

  const hasNvenc = await testEncoder('h264_nvenc');
  if (hasNvenc) {
    bestEncoder = 'h264_nvenc';
    encoderType = 'nvenc';
    encoderLabel = 'NVIDIA NVENC';
  } else {
    const hasQsv = await testEncoder('h264_qsv');
    if (hasQsv) {
      bestEncoder = 'h264_qsv';
      encoderType = 'qsv';
      encoderLabel = 'Intel QuickSync';
    } else {
      const hasAmf = await testEncoder('h264_amf');
      if (hasAmf) {
        bestEncoder = 'h264_amf';
        encoderType = 'amf';
        encoderLabel = 'AMD AMF';
      }
    }
  }

  let displayGpu = '';
  if (encoderType === 'nvenc') {
    displayGpu = quick.gpuNames.find(n => /nvidia|geforce|rtx|gtx/i.test(n)) || 'NVIDIA GeForce GPU';
  } else if (encoderType === 'qsv') {
    displayGpu = quick.gpuNames.find(n => /intel|iris|uhd/i.test(n)) || 'Intel HD/Iris Graphics';
  } else if (encoderType === 'amf') {
    displayGpu = quick.gpuNames.find(n => /amd|radeon/i.test(n)) || 'AMD Radeon GPU';
  } else {
    displayGpu = quick.gpuNames[0] || 'Processador Universal (CPU)';
  }

  const tuning = computeOptimalTuning(quick);
  const nowIso = new Date().toISOString();

  cachedHwInfo = {
    gpuName: displayGpu,
    allGpus: quick.gpuNames,
    gpuDetails: quick.gpuDetails,
    encoder: bestEncoder,
    encoderType,
    encoderLabel,
    isHardwareAccelerated: encoderType !== 'cpu',
    cpuModel: quick.cpuModel,
    cpuCores: quick.cpuCores,
    cpuThreads: quick.cpuThreads,
    ramGB: quick.ramGB,
    ramSpeedMHz: quick.ramSpeedMHz,
    ...tuning,
    signature: quick.signature,
    calibratedAt: nowIso,
    lastCheckedAt: nowIso
  };

  if (profilePath) {
    try {
      fs.writeFileSync(profilePath, JSON.stringify(cachedHwInfo, null, 2), 'utf-8');
      console.log(`[HW Profile] Perfil calibrado e salvo: ${displayGpu} | ${quick.cpuCores}C/${quick.cpuThreads}T | ${quick.ramGB}GB @ ${quick.ramSpeedMHz || '?'}MHz | ONNX=${tuning.optimalOnnxThreads}T`);
    } catch {}
  }

  return cachedHwInfo;
}

export async function detectHardwareCapabilities() {
  if (cachedHwInfo) return cachedHwInfo;
  return loadOrCalibrateHardwareProfile(null, false);
}

export function probeMedia(filePath) {
  return new Promise((resolve, reject) => {
    const ffprobe = spawn(getFFprobePath(), [
      '-v', 'error',
      '-show_entries', 'format=format_name,duration,size,bit_rate:stream=index,codec_type,codec_name,pix_fmt,width,height,r_frame_rate,duration,channels',
      '-of', 'json',
      filePath
    ]);

    let stdout = '';
    let stderr = '';

    ffprobe.stdout.on('data', data => { stdout += data.toString(); });
    ffprobe.stderr.on('data', data => { stderr += data.toString(); });

    ffprobe.on('error', err => {
      reject(new Error(`ffprobe não encontrado ou falhou ao iniciar: ${err.message}`));
    });

    ffprobe.on('close', code => {
      if (code !== 0) {
        return reject(new Error(`ffprobe failed (${code}): ${stderr}`));
      }
      try {
        const data = JSON.parse(stdout);
        const videoStream = data.streams?.find(s => s.codec_type === 'video');
        const audioStream = data.streams?.find(s => s.codec_type === 'audio');

        let fps = 30;
        if (videoStream?.r_frame_rate) {
          const parts = videoStream.r_frame_rate.split('/');
          if (parts.length === 2 && parseFloat(parts[1]) > 0) {
            fps = Math.round(parseFloat(parts[0]) / parseFloat(parts[1]));
          }
        }

        const duration = parseFloat(data.format?.duration || videoStream?.duration || audioStream?.duration || 0);

        resolve({
          duration,
          width: videoStream?.width || 0,
          height: videoStream?.height || 0,
          fps,
          codec: videoStream?.codec_name || '',
          pixFmt: videoStream?.pix_fmt || '',
          formatName: data.format?.format_name || '',
          hasVideo: !!videoStream,
          hasAudio: !!audioStream,
          audioCodec: audioStream?.codec_name || '',
          audioChannels: audioStream?.channels || 0,
          sizeBytes: parseInt(data.format?.size || 0, 10),
          bitrate: parseInt(data.format?.bit_rate || 0, 10),
        });
      } catch (err) {
        reject(err);
      }
    });
  });
}

// Parse FFmpeg stderr time=HH:MM:SS.xx into seconds
function parseFfmpegTimeSeconds(chunk) {
  const match = chunk.match(/time=(\d{2}):(\d{2}):(\d{2}\.\d+)/);
  if (!match) return null;
  return parseInt(match[1], 10) * 3600 + parseInt(match[2], 10) * 60 + parseFloat(match[3]);
}

// Ensure video/audio is 100% browser-playable (H.264/AAC MP4) via hardware acceleration with CPU fallback
export async function transcodeToWebCompatible(inputPath, outputPath, onProgress = null, totalDuration = 0) {
  const hw = await detectHardwareCapabilities();

  return new Promise((resolve, reject) => {
    console.log(`[Transcode] Convertendo mídia com codificador ${hw.encoderLabel}: ${inputPath}`);

    const emitProgress = (chunk, encoderLabel) => {
      if (!onProgress || !totalDuration || totalDuration <= 0) return;
      const sec = parseFfmpegTimeSeconds(chunk);
      if (sec !== null) {
        const percent = Math.min(99, Math.max(1, Math.round((sec / totalDuration) * 100)));
        onProgress({ percent, encoderLabel });
      }
    };

    const runHardware = () => {
      const args = [
        '-y',
        '-i', inputPath
      ];

      if (hw.encoderType === 'nvenc') {
        args.push('-c:v', 'h264_nvenc', '-preset', 'p4', '-cq', '22', '-pix_fmt', 'yuv420p');
      } else if (hw.encoderType === 'qsv') {
        args.push('-c:v', 'h264_qsv', '-global_quality', '22', '-preset', 'medium', '-pix_fmt', 'nv12');
      } else if (hw.encoderType === 'amf') {
        args.push('-c:v', 'h264_amf', '-quality', 'speed', '-rc', 'cqp', '-qp_i', '22', '-qp_p', '22', '-pix_fmt', 'yuv420p');
      } else {
        return runCpuFallback();
      }

      args.push('-af', 'aresample=async=1:first_pts=0', '-c:a', 'aac', '-ar', '44100', '-ac', '2', '-b:a', '192k', '-movflags', '+faststart', outputPath);

      if (onProgress) onProgress({ percent: 1, encoderLabel: hw.encoderLabel });
      const proc = spawn(getFFmpegPath(), args);
      let stderr = '';
      proc.stderr.on('data', d => {
        const text = d.toString();
        stderr += text;
        emitProgress(text, hw.encoderLabel);
      });
      proc.on('close', code => {
        if (code === 0 && fs.existsSync(outputPath) && fs.statSync(outputPath).size > 1000) {
          console.log(`[Transcode] Concluído com sucesso (${hw.encoderLabel}): ${outputPath}`);
          resolve({ success: true, path: outputPath, encoderLabel: hw.encoderLabel });
        } else {
          console.warn(`[Transcode] ${hw.encoderLabel} falhou com código ${code}, tentando fallback CPU...`);
          runCpuFallback();
        }
      });
      proc.on('error', () => runCpuFallback());
    };

    const runCpuFallback = () => {
      const args = [
        '-y',
        '-i', inputPath,
        '-c:v', 'libx264',
        '-preset', 'ultrafast',
        '-crf', '22',
        '-pix_fmt', 'yuv420p',
        '-af', 'aresample=async=1:first_pts=0',
        '-c:a', 'aac',
        '-ar', '44100',
        '-ac', '2',
        '-b:a', '192k',
        '-movflags', '+faststart',
        outputPath
      ];

      if (onProgress) onProgress({ percent: 1, encoderLabel: 'CPU (x264)' });
      const proc = spawn(getFFmpegPath(), args);
      let stderr = '';
      proc.stderr.on('data', d => {
        const text = d.toString();
        stderr += text;
        emitProgress(text, 'CPU (x264)');
      });
      proc.on('close', code => {
        if (code === 0 && fs.existsSync(outputPath)) {
          console.log(`[Transcode CPU] Concluído com sucesso: ${outputPath}`);
          resolve({ success: true, path: outputPath, encoderLabel: 'CPU (x264)' });
        } else {
          reject(new Error(`Falha ao converter vídeo para web: ${stderr}`));
        }
      });
      proc.on('error', reject);
    };

    runHardware();
  });
}

// Extract Audio track from video (optionally trimmed to a specific clip interval) into standalone MP3
export function extractAudio(inputVideo, outputAudio, startTime = null, endTime = null) {
  return new Promise((resolve, reject) => {
    const args = ['-y'];
    if (startTime !== null && startTime !== undefined && Number(startTime) > 0) {
      args.push('-ss', String(Number(startTime).toFixed(3)));
    }
    args.push('-i', inputVideo);
    if (startTime !== null && endTime !== null && Number(endTime) > Number(startTime)) {
      args.push('-t', String((Number(endTime) - Number(startTime)).toFixed(3)));
    }
    args.push('-vn', '-c:a', 'libmp3lame', '-q:a', '2', outputAudio);

    const ffmpeg = spawn(getFFmpegPath(), args);

    let stderr = '';
    ffmpeg.stderr.on('data', d => { stderr += d.toString(); });
    ffmpeg.on('close', code => {
      if (code === 0 && fs.existsSync(outputAudio) && fs.statSync(outputAudio).size > 256) {
        resolve({ success: true, outputAudio });
      } else {
        reject(new Error(`Este trecho não possui trilha de áudio válida para extrair.`));
      }
    });
    ffmpeg.on('error', reject);
  });
}

export function parseSrt(srtContent) {
  const normalized = srtContent.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) return [];

  const blocks = normalized.split(/\n\s*\n/);
  const subtitles = [];

  for (const block of blocks) {
    const lines = block.split('\n').map(l => l.trim()).filter(Boolean);
    if (lines.length < 2) continue;

    let timeLine = lines[1];
    let textStartIndex = 2;

    if (!timeLine.includes('-->') && lines[0].includes('-->')) {
      timeLine = lines[0];
      textStartIndex = 1;
    }

    const timeMatch = timeLine.match(/(\d{2}):(\d{2}):(\d{2})[,.](\d{3})\s*-->\s*(\d{2}):(\d{2}):(\d{2})[,.](\d{3})/);
    if (!timeMatch) continue;

    const start = parseInt(timeMatch[1]) * 3600 + parseInt(timeMatch[2]) * 60 + parseInt(timeMatch[3]) + parseInt(timeMatch[4]) / 1000;
    const end = parseInt(timeMatch[5]) * 3600 + parseInt(timeMatch[6]) * 60 + parseInt(timeMatch[7]) + parseInt(timeMatch[8]) / 1000;
    const text = lines.slice(textStartIndex).join(' ').trim();

    if (text) {
      subtitles.push({
        id: subtitles.length + 1,
        start,
        end,
        text
      });
    }
  }

  return subtitles;
}

export function transcribeWhisper(filePath, modelPath, language = 'auto', options = {}) {
  return new Promise((resolve, reject) => {
    const { startSec = null, endSec = null, timelineOffset = 0, maxLen = 0 } = options || {};
    const tempSrt = path.join(path.dirname(filePath), `whisper_${Date.now()}.srt`);
    const formattedModel = modelPath.replace(/\\/g, '/').replace(/:/g, '\\:');
    const formattedDest = tempSrt.replace(/\\/g, '/').replace(/:/g, '\\:');

    let filterArg = `whisper=model='${formattedModel}':language=${language || 'auto'}:format=srt:destination='${formattedDest}'`;
    if (maxLen > 0) {
      filterArg += `:max_len=${Math.round(maxLen)}`;
    }

    const args = ['-y'];
    if (startSec !== null && startSec !== undefined && Number(startSec) > 0) {
      args.push('-ss', String(Number(startSec)));
    }
    if (endSec !== null && endSec !== undefined && Number(endSec) > Number(startSec || 0)) {
      args.push('-t', String(Number(endSec) - Number(startSec || 0)));
    }
    args.push('-i', filePath, '-af', filterArg, '-f', 'null', '-');

    const ffmpeg = spawn(getFFmpegPath(), args);

    let stderr = '';
    ffmpeg.stderr.on('data', data => { stderr += data.toString(); });

    ffmpeg.on('close', code => {
      if (fs.existsSync(tempSrt)) {
        try {
          const content = fs.readFileSync(tempSrt, 'utf-8');
          fs.unlinkSync(tempSrt);
          const offset = Number(timelineOffset) || 0;
          const parsed = parseSrt(content).map(sub => ({
            ...sub,
            start: Number((sub.start + offset).toFixed(3)),
            end: Number((sub.end + offset).toFixed(3))
          }));
          return resolve(parsed);
        } catch (e) {
          return reject(e);
        }
      }

      if (code !== 0) {
        return reject(new Error(`Transcrição falhou (${code}): ${stderr}`));
      }
      resolve([]);
    });
  });
}

export function getVocalAiPaths() {
  const roots = [
    process.resourcesPath || null,
    path.resolve(__dirname, '..'),
    process.cwd()
  ].filter(Boolean);

  for (const r of roots) {
    const py = path.join(r, 'bin', 'vocal_ai', 'python.exe');
    const script = path.join(r, 'bin', 'vocal_ai', 'separate_vocals.py');
    const model = path.join(r, 'models', 'UVR-MDX-NET-Inst_HQ_3.onnx');
    if (fs.existsSync(py) && fs.existsSync(script) && fs.existsSync(model)) {
      return { py, script, model };
    }
  }
  return null;
}

function buildDenoiseAudioFilter(level) {
  if (!level || level === 'none') return '';
  if (level === 'light') {
    return 'highpass=f=85,afftdn=nf=-20:nt=w,equalizer=f=3200:t=q:w=1.2:g=2,speechnorm=e=4:r=0.0005:l=1';
  }
  if (level === 'strong') {
    return 'highpass=f=130,lowpass=f=9500,afftdn=nf=-32:nt=w,anlmdn=s=0.008:p=0.003:r=0.008,agate=threshold=0.018:ratio=3:attack=15:release=180,equalizer=f=2800:t=q:w=1.2:g=4,speechnorm=e=8:r=0.0005:l=1';
  }
  return 'highpass=f=110,lowpass=f=11000,afftdn=nf=-25:nt=w,anlmdn=s=0.004:p=0.002:r=0.006,equalizer=f=3000:t=q:w=1.2:g=3,speechnorm=e=6:r=0.0005:l=1';
}

function buildVoiceEnhanceFilter(mode) {
  if (!mode || mode === 'none') return '';
  if (mode === 'studio') {
    return 'highpass=f=80,equalizer=f=240:t=q:w=1.2:g=2.5,equalizer=f=2800:t=q:w=1.2:g=5.5,acompressor=threshold=-22dB:ratio=4:attack=10:release=120,speechnorm=e=8:r=0.0005:l=1';
  }
  return 'highpass=f=80,equalizer=f=240:t=q:w=1.2:g=1.5,equalizer=f=2800:t=q:w=1.2:g=3,acompressor=threshold=-16dB:ratio=2.5:attack=15:release=150,speechnorm=e=5:r=0.0005:l=1';
}

export async function denoiseAudioFromMedia(inputPath, outputPath, startSec = 0, endSec = null, level = 'medium') {
  const probe = await probeMedia(inputPath);
  if (!probe || !probe.hasAudio) {
    throw new Error('Esta mídia não possui faixa de áudio para limpar ruídos.');
  }

  return new Promise((resolve, reject) => {
    const args = ['-y'];
    if (startSec !== null && startSec !== undefined && Number(startSec) > 0) {
      args.push('-ss', String(Number(startSec)));
    }
    if (endSec !== null && endSec !== undefined && Number(endSec) > Number(startSec || 0)) {
      args.push('-t', String(Number(endSec) - Number(startSec || 0)));
    }
    args.push('-i', inputPath);

    let af = '';
    if (level === 'light') {
      af = 'highpass=f=85,afftdn=nf=-20:nt=w,equalizer=f=3200:t=q:w=1.2:g=2,speechnorm=e=4:r=0.0005:l=1';
    } else if (level === 'strong') {
      af = 'highpass=f=130,lowpass=f=9500,afftdn=nf=-32:nt=w,anlmdn=s=0.008:p=0.003:r=0.008,agate=threshold=0.018:ratio=3:attack=15:release=180,equalizer=f=2800:t=q:w=1.2:g=4,speechnorm=e=8:r=0.0005:l=1';
    } else {
      af = 'highpass=f=110,lowpass=f=11000,afftdn=nf=-25:nt=w,anlmdn=s=0.004:p=0.002:r=0.006,equalizer=f=3000:t=q:w=1.2:g=3,speechnorm=e=6:r=0.0005:l=1';
    }
    af += ',loudnorm=I=-14:TP=-1.5:LRA=11';

    args.push('-vn', '-af', af, '-ar', '44100', '-ac', '2', '-b:a', '192k', outputPath);

    const ff = spawn(getFFmpegPath(), args);
    let stderr = '';
    ff.stderr.on('data', d => { stderr += d.toString(); });
    ff.on('close', async (code) => {
      if (code === 0 && fs.existsSync(outputPath)) {
        try {
          const outProbe = await probeMedia(outputPath);
          resolve({ duration: outProbe?.duration || probe.duration || 0 });
        } catch {
          resolve({ duration: probe.duration || 0 });
        }
      } else {
        reject(new Error(`Falha ao limpar ruídos (${code}): ${stderr.slice(-400)}`));
      }
    });
  });
}

export async function removeVocalsFromMedia(inputPath, outputPath, startSec = 0, endSec = null, mode = 'ai') {
  const probe = await probeMedia(inputPath);
  if (!probe || !probe.hasAudio) {
    throw new Error('Esta mídia não possui faixa de áudio para remover o vocal.');
  }

  const aiPaths = mode === 'ai' ? getVocalAiPaths() : null;
  if (aiPaths) {
    const tmpDir = path.dirname(outputPath);
    const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const tmpInWav = path.join(tmpDir, `_vrem_in_${stamp}.wav`);
    const tmpOutWav = path.join(tmpDir, `_vrem_out_${stamp}.wav`);

    const cleanup = () => {
      try { if (fs.existsSync(tmpInWav)) fs.unlinkSync(tmpInWav); } catch {}
      try { if (fs.existsSync(tmpOutWav)) fs.unlinkSync(tmpOutWav); } catch {}
    };

    try {
      // 1. Extract 44.1kHz stereo PCM WAV
      await new Promise((resolve, reject) => {
        const args = ['-y'];
        if (startSec !== null && startSec !== undefined && Number(startSec) > 0) {
          args.push('-ss', String(Number(startSec)));
        }
        if (endSec !== null && endSec !== undefined && Number(endSec) > Number(startSec || 0)) {
          args.push('-t', String(Number(endSec) - Number(startSec || 0)));
        }
        args.push('-i', inputPath, '-vn', '-ar', '44100', '-ac', '2', '-c:a', 'pcm_s16le', tmpInWav);
        const ff = spawn(getFFmpegPath(), args);
        let err = '';
        ff.stderr.on('data', d => { err += d.toString(); });
        ff.on('close', code => code === 0 && fs.existsSync(tmpInWav) ? resolve() : reject(new Error(err.slice(-300))));
      });

      // 2. Run UVR-MDX-NET AI separation
      await new Promise((resolve, reject) => {
        const py = spawn(aiPaths.py, [aiPaths.script, tmpInWav, tmpOutWav, aiPaths.model], {
          cwd: path.dirname(aiPaths.script)
        });
        let out = '';
        py.stdout.on('data', d => { out += d.toString(); });
        py.stderr.on('data', d => { out += d.toString(); });
        py.on('close', code => code === 0 && fs.existsSync(tmpOutWav) ? resolve() : reject(new Error(`IA falhou (${code}): ${out.slice(-400)}`)));
      });

      // 3. Normalize & encode to MP3
      await new Promise((resolve, reject) => {
        const ff = spawn(getFFmpegPath(), [
          '-y', '-i', tmpOutWav,
          '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11',
          '-ar', '44100', '-ac', '2', '-b:a', '192k',
          outputPath
        ]);
        let err = '';
        ff.stderr.on('data', d => { err += d.toString(); });
        ff.on('close', code => code === 0 && fs.existsSync(outputPath) ? resolve() : reject(new Error(err.slice(-300))));
      });

      cleanup();
      try {
        const outProbe = await probeMedia(outputPath);
        return { duration: outProbe?.duration || probe.duration || 0 };
      } catch {
        return { duration: probe.duration || 0 };
      }
    } catch (err) {
      cleanup();
      throw err;
    }
  }

  return new Promise((resolve, reject) => {
    const args = ['-y'];
    if (startSec !== null && startSec !== undefined && Number(startSec) > 0) {
      args.push('-ss', String(Number(startSec)));
    }
    if (endSec !== null && endSec !== undefined && Number(endSec) > Number(startSec || 0)) {
      args.push('-t', String(Number(endSec) - Number(startSec || 0)));
    }
    args.push('-i', inputPath);

    const extraNotch = mode === 'deep'
      ? ',equalizer=f=900:t=q:w=1.4:g=-5,equalizer=f=2400:t=q:w=1.4:g=-5'
      : '';
    const filterComplex = `[0:a]aformat=channel_layouts=stereo,asplit=2[low][mid];` +
      `[low]lowpass=f=120,pan=stereo|c0=0.85*c0|c1=0.85*c1[bass];` +
      `[mid]highpass=f=120,pan=stereo|c0=c0-c1|c1=c1-c0,highpass=f=130,lowpass=f=12500${extraNotch}[inst];` +
      `[bass][inst]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11[out]`;

    args.push(
      '-filter_complex', filterComplex,
      '-map', '[out]',
      '-vn',
      '-ar', '44100',
      '-ac', '2',
      '-b:a', '192k',
      outputPath
    );

    const ffmpeg = spawn(getFFmpegPath(), args);
    let stderr = '';
    ffmpeg.stderr.on('data', data => { stderr += data.toString(); });

    ffmpeg.on('close', async (code) => {
      if (code === 0 && fs.existsSync(outputPath)) {
        try {
          const outProbe = await probeMedia(outputPath);
          resolve({ duration: outProbe?.duration || probe.duration || 0 });
        } catch {
          resolve({ duration: probe.duration || 0 });
        }
      } else {
        reject(new Error(`Falha ao remover vocal (${code}): ${stderr.slice(-400)}`));
      }
    });
  });
}

export function detectSilences(filePath, noiseDb = -30, minDuration = 0.5) {
  return new Promise((resolve, reject) => {
    const ffmpeg = spawn(getFFmpegPath(), [
      '-i', filePath,
      '-af', `silencedetect=n=${noiseDb}dB:d=${minDuration}`,
      '-f', 'null',
      '-'
    ]);

    let stderr = '';
    ffmpeg.stderr.on('data', data => { stderr += data.toString(); });

    ffmpeg.on('close', () => {
      const silences = [];
      const regexStart = /silence_start: ([\d.]+)/g;
      const regexEnd = /silence_end: ([\d.]+) \| silence_duration: ([\d.]+)/g;

      const starts = [];
      let match;
      while ((match = regexStart.exec(stderr)) !== null) {
        starts.push(parseFloat(match[1]));
      }

      let i = 0;
      while ((match = regexEnd.exec(stderr)) !== null && i < starts.length) {
        const end = parseFloat(match[1]);
        const dur = parseFloat(match[2]);
        silences.push({
          start: starts[i],
          end,
          duration: dur
        });
        i++;
      }

      resolve(silences);
    });
  });
}

export function generateSrtContent(subtitles) {
  return subtitles.map((sub, index) => {
    const formatTime = (sec) => {
      const h = Math.floor(sec / 3600);
      const m = Math.floor((sec % 3600) / 60);
      const s = Math.floor(sec % 60);
      const ms = Math.floor((sec % 1) * 1000);
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
    };
    return `${index + 1}\n${formatTime(sub.start)} --> ${formatTime(sub.end)}\n${sub.text.trim()}\n`;
  }).join('\n');
}

function hexToAssColor(hex, alphaHex = '00') {
  if (!hex || typeof hex !== 'string') return `&H${alphaHex}FFFFFF`;
  const clean = hex.replace('#', '').trim();
  if (clean.length !== 6) return `&H${alphaHex}FFFFFF`;
  const r = clean.slice(0, 2);
  const g = clean.slice(2, 4);
  const b = clean.slice(4, 6);
  return `&H${alphaHex}${b}${g}${r}`.toUpperCase();
}

export function generateAssContent(subtitles, style = {}, playResW = 1920, playResH = 1080) {
  const formatAssTime = (sec) => {
    const safe = Math.max(0, Number(sec) || 0);
    const h = Math.floor(safe / 3600);
    const m = Math.floor((safe % 3600) / 60);
    const s = Math.floor(safe % 60);
    const cs = Math.floor((safe % 1) * 100);
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
  };

  const styleLines = [];
  const events = [];

  subtitles.forEach((sub, sIdx) => {
    const s = { ...style, ...(sub.style || {}) };
    const primaryColor = s.primaryColor || hexToAssColor(s.color || '#FACC15');
    const rawBg = s.bgColor || 'none';
    const hasBg = rawBg && rawBg !== 'none';
    const bgHex =
      rawBg === 'gradient-blue' ? '#0E7490' :
      rawBg === 'gradient-dark' ? '#0F172A' :
      rawBg === 'gradient-purple' ? '#4F46E5' :
      rawBg;
    const bgAlpha = rawBg.startsWith('gradient-') ? '35' : '15';
    const outlineColor = hasBg
      ? hexToAssColor(bgHex, bgAlpha)
      : hexToAssColor(s.outlineColor || '#000000');
    const backColor = hasBg ? hexToAssColor(bgHex, bgAlpha) : '&H80000000';
    const fontFamily = s.fontFamily || 'Montserrat';
    const fontSize = s.fontSize || 24;
    const bold = (s.bold ?? true) ? -1 : 0;
    const italic = s.italic ? -1 : 0;
    const underline = s.underline ? -1 : 0;
    const borderStyle = hasBg ? 3 : 1;
    const outline = hasBg ? 8 : (s.outlineWidth ?? 3);
    const shadow = s.shadow ?? 1;
    const subPosX = sub.posX ?? s.posX ?? 0;
    const subPosY = sub.posY ?? s.posY ?? 82;
    const posX = Math.round((playResW / 2) + (subPosX / 100) * playResW);
    const posY = Math.round((subPosY / 100) * playResH);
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
    const rawAnimIn = s.animIn || 'pop';
    const rawAnimOut = s.animOut || 'fade';
    const animIn = LEGACY_SUB_IN[rawAnimIn] || rawAnimIn;
    const animOut = LEGACY_SUB_OUT[rawAnimOut] || rawAnimOut;
    const granularity = s.animGranularity || 'phrase';
    const inSec = Number(s.animInDuration ?? s.animDuration ?? 0.25);
    const outSec = Number(s.animOutDuration ?? s.animDuration ?? 0.25);
    const styleName = `CapCutStyle_${sIdx}`;

    const assFontSize = Math.round(fontSize * 2.55 * 10) / 10;
    const assSpacing = Math.max(0.5, Math.round(assFontSize * 0.04 * 10) / 10);
    styleLines.push(
      `Style: ${styleName},${fontFamily},${assFontSize},${primaryColor},&H000000FF,${outlineColor},${backColor},${bold},${italic},${underline},0,100,100,${assSpacing},0,${borderStyle},${outline * 2},${shadow * 2},5,50,50,50,1`
    );

    const isUpper = (s.uppercase ?? true);
    const toAssFormattedText = (txt) => {
      const baseB = bold ? 1 : 0;
      const baseI = italic ? 1 : 0;
      const baseU = underline ? 1 : 0;
      return String(txt || '')
        .split(/(<\/?[biu]>)/gi)
        .map(part => {
          if (/^<b>$/i.test(part)) return '{\\b1}';
          if (/^<\/b>$/i.test(part)) return `{\\b${baseB}}`;
          if (/^<i>$/i.test(part)) return '{\\i1}';
          if (/^<\/i>$/i.test(part)) return `{\\i${baseI}}`;
          if (/^<u>$/i.test(part)) return '{\\u1}';
          if (/^<\/u>$/i.test(part)) return `{\\u${baseU}}`;
          return isUpper ? part.toUpperCase() : part;
        })
        .join('')
        .replace(/\r?\n/g, '\\N');
    };
    const cleanText = toAssFormattedText(sub.text || '');
    const durMs = Math.max(100, Math.round(((sub.end || 0) - (sub.start || 0)) * 1000));
    let inMs = animIn === 'none' ? 0 : Math.max(20, Math.round(inSec * 1000));
    let outMs = animOut === 'none' ? 0 : Math.max(20, Math.round(outSec * 1000));
    if (inMs + outMs > durMs) {
      const r = durMs / (inMs + outMs);
      inMs = Math.floor(inMs * r);
      outMs = Math.floor(outMs * r);
    }

    const effectiveGranularity = (granularity === 'phrase' && animIn === 'typewriter') ? 'char' : granularity;

    if (effectiveGranularity === 'word' || effectiveGranularity === 'char') {
      const parts = cleanText.split(/(\\N)/g);
      const tokens = [];
      for (const part of parts) {
        if (part === '\\N') {
          tokens.push('\\N');
        } else if (effectiveGranularity === 'word') {
          tokens.push(...part.split(/(\s+)/));
        } else {
          tokens.push(...Array.from(part));
        }
      }

      const activeIndices = [];
      tokens.forEach((tok, idx) => {
        if (tok && tok !== '\\N' && !/^\s+$/.test(tok)) activeIndices.push(idx);
      });
      const total = Math.max(1, activeIndices.length);
      const indexMap = new Map(activeIndices.map((tokIdx, order) => [tokIdx, order]));

      const animatedBody = tokens.map((tok, idx) => {
        if (!tok) return '';
        if (tok === '\\N' || /^\s+$/.test(tok)) return tok;

        const order = indexMap.get(idx) ?? 0;
        let tokTags = '';

        if (animIn !== 'none' && inMs > 0) {
          const t1 = Math.round((order / total) * 0.7 * inMs);
          const t2 = Math.min(inMs, t1 + Math.max(20, Math.round(0.3 * inMs)));
          if (animIn === 'typewriter') {
            tokTags += `\\alpha&HFF&\\t(${t1},${t1 + 1},\\alpha&H00&)`;
          } else if (['pop_in', 'zoom_in', 'bounce_in'].includes(animIn)) {
            tokTags += `\\alpha&HFF&\\fscx35\\fscy35\\t(${t1},${t2},\\alpha&H00&\\fscx100\\fscy100)`;
          } else if (animIn === 'zoom_out_in') {
            tokTags += `\\alpha&HFF&\\fscx160\\fscy160\\t(${t1},${t2},\\alpha&H00&\\fscx100\\fscy100)`;
          } else if (['spin_in', 'spin_zoom_in'].includes(animIn)) {
            tokTags += `\\alpha&HFF&\\frz180\\fscx40\\fscy40\\t(${t1},${t2},\\alpha&H00&\\frz0\\fscx100\\fscy100)`;
          } else {
            tokTags += `\\alpha&HFF&\\t(${t1},${t2},\\alpha&H00&)`;
          }
        }

        if (animOut !== 'none' && outMs > 0) {
          const outStart = durMs - outMs + Math.round((order / total) * 0.7 * outMs);
          const outEnd = Math.min(durMs, outStart + Math.max(20, Math.round(0.3 * outMs)));
          if (['pop_out', 'zoom_out_out'].includes(animOut)) {
            tokTags += `\\t(${outStart},${outEnd},\\alpha&HFF&\\fscx20\\fscy20)`;
          } else if (animOut === 'zoom_in_out') {
            tokTags += `\\t(${outStart},${outEnd},\\alpha&HFF&\\fscx160\\fscy160)`;
          } else if (['spin_out', 'spin_zoom_out'].includes(animOut)) {
            tokTags += `\\t(${outStart},${outEnd},\\alpha&HFF&\\frz-180\\fscx25\\fscy25)`;
          } else {
            tokTags += `\\t(${outStart},${outEnd},\\alpha&HFF&)`;
          }
        }

        return tokTags ? `{${tokTags}}${tok}` : tok;
      }).join('');

      events.push(`Dialogue: 0,${formatAssTime(sub.start)},${formatAssTime(sub.end)},${styleName},,0,0,0,,{\\pos(${posX},${posY})}${animatedBody}`);
      return;
    }

    let tags = '';
    const hasInMove = ['slide_up_in', 'slide_down_in', 'slide_left_in', 'slide_right_in', 'drop_bounce_in', 'tilt_left_in', 'tilt_right_in'].includes(animIn) && inMs > 0;
    const hasOutMove = ['slide_up_out', 'slide_down_out', 'slide_left_out', 'slide_right_out', 'tilt_left_out', 'tilt_right_out'].includes(animOut) && outMs > 0;

    if (hasInMove) {
      let sx = posX;
      let sy = posY;
      if (animIn === 'slide_up_in') sy += 90;
      else if (animIn === 'slide_down_in' || animIn === 'drop_bounce_in') sy -= 90;
      else if (animIn === 'slide_left_in' || animIn === 'tilt_right_in') sx += 140;
      else if (animIn === 'slide_right_in' || animIn === 'tilt_left_in') sx -= 140;
      tags += `\\move(${sx},${sy},${posX},${posY},0,${inMs})`;
    } else if (hasOutMove) {
      let ex = posX;
      let ey = posY;
      if (animOut === 'slide_up_out') ey -= 90;
      else if (animOut === 'slide_down_out') ey += 90;
      else if (animOut === 'slide_left_out' || animOut === 'tilt_left_out') ex -= 140;
      else if (animOut === 'slide_right_out' || animOut === 'tilt_right_out') ex += 140;
      tags += `\\move(${posX},${posY},${ex},${ey},${durMs - outMs},${durMs})`;
    } else {
      tags += `\\pos(${posX},${posY})`;
    }

    if (inMs > 0) {
      if (['pop_in', 'zoom_in', 'bounce_in'].includes(animIn)) {
        tags += `\\fscx35\\fscy35\\t(0,${inMs},\\fscx100\\fscy100)`;
      } else if (animIn === 'zoom_out_in') {
        tags += `\\fscx160\\fscy160\\t(0,${inMs},\\fscx100\\fscy100)`;
      } else if (animIn === 'spin_in') {
        tags += `\\frz180\\fscx35\\fscy35\\t(0,${inMs},\\frz0\\fscx100\\fscy100)`;
      } else if (animIn === 'spin_zoom_in') {
        tags += `\\frz90\\fscx50\\fscy50\\t(0,${inMs},\\frz0\\fscx100\\fscy100)`;
      } else if (animIn === 'tilt_left_in') {
        tags += `\\frz14\\t(0,${inMs},\\frz0)`;
      } else if (animIn === 'tilt_right_in') {
        tags += `\\frz-14\\t(0,${inMs},\\frz0)`;
      } else if (animIn === 'blur_in') {
        tags += `\\blur12\\t(0,${inMs},\\blur0)`;
      } else if (['wipe_right_in', 'curtain_h_in', 'circle_in'].includes(animIn)) {
        tags += `\\clip(0,0,0,${playResH})\\t(0,${inMs},\\clip(0,0,${playResW},${playResH}))`;
      } else if (animIn === 'wipe_left_in') {
        tags += `\\clip(${playResW},0,${playResW},${playResH})\\t(0,${inMs},\\clip(0,0,${playResW},${playResH}))`;
      } else if (['wipe_down_in', 'curtain_v_in'].includes(animIn)) {
        tags += `\\clip(0,0,${playResW},0)\\t(0,${inMs},\\clip(0,0,${playResW},${playResH}))`;
      } else if (animIn === 'wipe_up_in') {
        tags += `\\clip(0,${playResH},${playResW},${playResH})\\t(0,${inMs},\\clip(0,0,${playResW},${playResH}))`;
      }
    }

    if (outMs > 0) {
      const outStart = durMs - outMs;
      if (['pop_out', 'zoom_out_out'].includes(animOut)) {
        tags += `\\t(${outStart},${durMs},\\fscx20\\fscy20)`;
      } else if (animOut === 'zoom_in_out') {
        tags += `\\t(${outStart},${durMs},\\fscx160\\fscy160)`;
      } else if (animOut === 'spin_out') {
        tags += `\\t(${outStart},${durMs},\\frz-180\\fscx25\\fscy25)`;
      } else if (animOut === 'spin_zoom_out') {
        tags += `\\t(${outStart},${durMs},\\frz-90\\fscx35\\fscy35)`;
      } else if (animOut === 'tilt_left_out') {
        tags += `\\t(${outStart},${durMs},\\frz14)`;
      } else if (animOut === 'tilt_right_out') {
        tags += `\\t(${outStart},${durMs},\\frz-14)`;
      } else if (animOut === 'blur_out') {
        tags += `\\t(${outStart},${durMs},\\blur12)`;
      } else if (['wipe_left_out', 'curtain_h_out', 'circle_out'].includes(animOut)) {
        tags += `\\t(${outStart},${durMs},\\clip(0,0,0,${playResH}))`;
      } else if (animOut === 'wipe_right_out') {
        tags += `\\t(${outStart},${durMs},\\clip(${playResW},0,${playResW},${playResH}))`;
      } else if (['wipe_up_out', 'curtain_v_out'].includes(animOut)) {
        tags += `\\t(${outStart},${durMs},\\clip(0,0,${playResW},0))`;
      } else if (animOut === 'wipe_down_out') {
        tags += `\\t(${outStart},${durMs},\\clip(0,${playResH},${playResW},${playResH}))`;
      }
    }

    const fadIn = animIn === 'none' ? 0 : inMs;
    const fadOut = animOut === 'none' ? 0 : outMs;
    if (fadIn > 0 || fadOut > 0) {
      tags += `\\fad(${fadIn},${fadOut})`;
    }

    events.push(`Dialogue: 0,${formatAssTime(sub.start)},${formatAssTime(sub.end)},${styleName},,0,0,0,,{${tags}}${cleanText}`);
  });

  const header = `[Script Info]
ScriptType: v4.00+
PlayResX: ${playResW}
PlayResY: ${playResH}
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
${styleLines.join('\n')}

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

  return header + events.join('\n');
}

function appendClipAnimationFilters(filterParts, c, scaledDur, w, h, idx, srcLabel, outLabel, projectHasXfade, inPadF = 0, outPadF = 0) {
  const animIn = c.animIn && c.animIn !== 'none' ? c.animIn : null;
  const animOut = c.animOut && c.animOut !== 'none' ? c.animOut : null;
  let inDur = animIn ? Math.max(0.15, Number(c.animInDur) || 0.6) : 0;
  let outDur = animOut ? Math.max(0.15, Number(c.animOutDur) || 0.6) : 0;
  if (inDur + outDur > scaledDur && scaledDur > 0.1) {
    const ratio = scaledDur / (inDur + outDur);
    inDur *= ratio;
    outDur *= ratio;
  }
  const outSt = Math.max(0, scaledDur - outDur);
  const inD = inDur.toFixed(3);
  const outD = outDur.toFixed(3);
  const outS = outSt.toFixed(3);

  let cur = srcLabel;
  let step = 0;
  const nextLbl = () => `anim_${idx}_${++step}`;

  // 1. Scale / Slide / Drop / Tilt-Translate via overlay on black canvas
  const scaleTerms = [];
  const xTerms = [];
  const yTerms = [];

  if (animIn === 'zoom_in' || animIn === 'spin_in') {
    scaleTerms.push(`if(lt(t,${inD}), 0.35+0.65*(t/${inD}), 1)`);
  } else if (animIn === 'zoom_out_in') {
    scaleTerms.push(`if(lt(t,${inD}), 1.65-0.65*(t/${inD}), 1)`);
  } else if (animIn === 'pop_in' || animIn === 'bounce_in') {
    scaleTerms.push(`if(lt(t,${inD}), 0.25+0.75*(t/${inD}), 1)`);
  } else if (animIn === 'spin_zoom_in') {
    scaleTerms.push(`if(lt(t,${inD}), 0.5+0.5*(t/${inD}), 1)`);
  } else if (animIn === 'slide_left_in') {
    xTerms.push(`if(lt(t,${inD}), W*(1-t/${inD}), 0)`);
  } else if (animIn === 'slide_right_in') {
    xTerms.push(`if(lt(t,${inD}), -W*(1-t/${inD}), 0)`);
  } else if (animIn === 'slide_up_in') {
    yTerms.push(`if(lt(t,${inD}), H*(1-t/${inD}), 0)`);
  } else if (animIn === 'slide_down_in' || animIn === 'drop_bounce_in') {
    yTerms.push(`if(lt(t,${inD}), -H*(1-t/${inD}), 0)`);
  } else if (animIn === 'tilt_left_in') {
    xTerms.push(`if(lt(t,${inD}), -W*0.65*(1-t/${inD}), 0)`);
  } else if (animIn === 'tilt_right_in') {
    xTerms.push(`if(lt(t,${inD}), W*0.65*(1-t/${inD}), 0)`);
  }

  if (animOut === 'zoom_in_out') {
    scaleTerms.push(`if(gt(t,${outS}), 1+0.65*((t-${outS})/${outD}), 1)`);
  } else if (animOut === 'zoom_out_out' || animOut === 'pop_out') {
    scaleTerms.push(`if(gt(t,${outS}), max(0.08, 1-0.85*((t-${outS})/${outD})), 1)`);
  } else if (animOut === 'spin_out' || animOut === 'spin_zoom_out') {
    scaleTerms.push(`if(gt(t,${outS}), max(0.1, 1-0.7*((t-${outS})/${outD})), 1)`);
  } else if (animOut === 'slide_left_out') {
    xTerms.push(`if(gt(t,${outS}), -W*((t-${outS})/${outD}), 0)`);
  } else if (animOut === 'slide_right_out') {
    xTerms.push(`if(gt(t,${outS}), W*((t-${outS})/${outD}), 0)`);
  } else if (animOut === 'slide_up_out') {
    yTerms.push(`if(gt(t,${outS}), -H*((t-${outS})/${outD}), 0)`);
  } else if (animOut === 'slide_down_out') {
    yTerms.push(`if(gt(t,${outS}), H*((t-${outS})/${outD}), 0)`);
  } else if (animOut === 'tilt_left_out') {
    xTerms.push(`if(gt(t,${outS}), -W*0.65*((t-${outS})/${outD}), 0)`);
    yTerms.push(`if(gt(t,${outS}), H*0.25*((t-${outS})/${outD}), 0)`);
  } else if (animOut === 'tilt_right_out') {
    xTerms.push(`if(gt(t,${outS}), W*0.65*((t-${outS})/${outD}), 0)`);
    yTerms.push(`if(gt(t,${outS}), H*0.25*((t-${outS})/${outD}), 0)`);
  }

  if (scaleTerms.length > 0 || xTerms.length > 0 || yTerms.length > 0) {
    const fgScaled = scaleTerms.length > 0 ? nextLbl() : cur;
    if (scaleTerms.length > 0) {
      const zExpr = scaleTerms.join('*');
      filterParts.push(`[${cur}]scale=w='max(16,trunc(iw*(${zExpr})/2)*2)':h='max(16,trunc(ih*(${zExpr})/2)*2)':eval=frame[${fgScaled}]`);
    }
    const bgLbl = nextLbl();
    const ovLbl = nextLbl();
    const xExpr = xTerms.length > 0 ? `(W-w)/2+(${xTerms.join('+')})` : '(W-w)/2';
    const yExpr = yTerms.length > 0 ? `(H-h)/2+(${yTerms.join('+')})` : '(H-h)/2';
    filterParts.push(`color=c=black:s=${w}x${h}:d=${scaledDur.toFixed(3)},setsar=1[${bgLbl}]`);
    filterParts.push(`[${bgLbl}][${fgScaled}]overlay=x='${xExpr}':y='${yExpr}':shortest=1[${ovLbl}]`);
    cur = ovLbl;
  }

  // 2. Rotation (Spin / Tilt)
  const rotTerms = [];
  if (animIn === 'spin_in') rotTerms.push(`if(lt(t,${inD}), -PI*(1-t/${inD}), 0)`);
  else if (animIn === 'spin_zoom_in') rotTerms.push(`if(lt(t,${inD}), -(PI/2)*(1-t/${inD}), 0)`);
  else if (animIn === 'tilt_left_in') rotTerms.push(`if(lt(t,${inD}), -0.24*(1-t/${inD}), 0)`);
  else if (animIn === 'tilt_right_in') rotTerms.push(`if(lt(t,${inD}), 0.24*(1-t/${inD}), 0)`);

  if (animOut === 'spin_out') rotTerms.push(`if(gt(t,${outS}), PI*((t-${outS})/${outD}), 0)`);
  else if (animOut === 'spin_zoom_out') rotTerms.push(`if(gt(t,${outS}), (PI/2)*((t-${outS})/${outD}), 0)`);
  else if (animOut === 'tilt_left_out') rotTerms.push(`if(gt(t,${outS}), -0.24*((t-${outS})/${outD}), 0)`);
  else if (animOut === 'tilt_right_out') rotTerms.push(`if(gt(t,${outS}), 0.24*((t-${outS})/${outD}), 0)`);

  if (rotTerms.length > 0) {
    const rotLbl = nextLbl();
    filterParts.push(`[${cur}]rotate='${rotTerms.join('+')}':fillcolor=black[${rotLbl}]`);
    cur = rotLbl;
  }

  // 3. Wipes via moving black matte overlay
  const wipeMatte = (xExpr, yExpr, durStr) => {
    const mLbl = nextLbl();
    const oLbl = nextLbl();
    filterParts.push(`color=c=black:s=${w}x${h}:d=${durStr},setsar=1[${mLbl}]`);
    filterParts.push(`[${cur}][${mLbl}]overlay=x='${xExpr}':y='${yExpr}':eof_action=pass[${oLbl}]`);
    cur = oLbl;
  };
  if (animIn === 'wipe_right_in') wipeMatte(`W*(t/${inD})`, '0', inD);
  else if (animIn === 'wipe_left_in') wipeMatte(`-W*(t/${inD})`, '0', inD);
  else if (animIn === 'wipe_down_in') wipeMatte('0', `H*(t/${inD})`, inD);
  else if (animIn === 'wipe_up_in') wipeMatte('0', `-H*(t/${inD})`, inD);

  if (animOut === 'wipe_left_out') wipeMatte(`if(gte(t,${outS}), W*(1-(t-${outS})/${outD}), W*2)`, '0', scaledDur.toFixed(3));
  else if (animOut === 'wipe_right_out') wipeMatte(`if(gte(t,${outS}), -W*(1-(t-${outS})/${outD}), -W*2)`, '0', scaledDur.toFixed(3));
  else if (animOut === 'wipe_up_out') wipeMatte('0', `if(gte(t,${outS}), H*(1-(t-${outS})/${outD}), H*2)`, scaledDur.toFixed(3));
  else if (animOut === 'wipe_down_out') wipeMatte('0', `if(gte(t,${outS}), -H*(1-(t-${outS})/${outD}), -H*2)`, scaledDur.toFixed(3));

  // 4. Opacity Fades / Flashes / Curtains fallback
  const postFilters = [];
  if (animIn === 'flash_in') {
    postFilters.push(`fade=t=in:st=0:d=${inD}:c=white`);
  } else if (['fade_in', 'blur_in', 'zoom_in', 'zoom_out_in', 'pop_in', 'bounce_in', 'spin_in', 'spin_zoom_in', 'tilt_left_in', 'tilt_right_in', 'curtain_h_in', 'curtain_v_in', 'circle_in'].includes(animIn)) {
    postFilters.push(`fade=t=in:st=0:d=${inD}`);
  }
  if (animOut === 'flash_white_out') {
    postFilters.push(`fade=t=out:st=${outS}:d=${outD}:c=white`);
  } else if (['fade_out', 'blur_out', 'zoom_in_out', 'zoom_out_out', 'pop_out', 'spin_out', 'spin_zoom_out', 'tilt_left_out', 'tilt_right_out', 'curtain_h_out', 'curtain_v_out', 'circle_out'].includes(animOut)) {
    postFilters.push(`fade=t=out:st=${outS}:d=${outD}`);
  }
  if (projectHasXfade) {
    const exactFrames = Math.max(3, Math.round(scaledDur * 30)) + (inPadF || 0) + (outPadF || 0);
    const startPadSec = ((inPadF || 0) / 30).toFixed(4);
    const stopPadSec = (((outPadF || 0) / 30) + 0.2).toFixed(4);
    postFilters.push(`tpad=start_mode=clone:start_duration=${startPadSec}:stop_mode=clone:stop_duration=${stopPadSec},fps=30,trim=start_frame=0:end_frame=${exactFrames},setpts=PTS-STARTPTS,settb=AVTB,format=yuv420p`);
  }

  filterParts.push(`[${cur}]${postFilters.length > 0 ? postFilters.join(',') : 'null'}[${outLabel}]`);
}

function buildFfmpegPiecewiseExpr(keyframes, fallbackValue, scaleFactor = 1, timeOffset = 0) {
  if (!Array.isArray(keyframes) || keyframes.length === 0) {
    return (Number(fallbackValue) * scaleFactor).toFixed(4);
  }
  const sorted = [...keyframes].sort((a, b) => a.t - b.t);
  if (sorted.length === 1) {
    return (Number(sorted[0].v) * scaleFactor).toFixed(4);
  }
  let expr = (Number(sorted[sorted.length - 1].v) * scaleFactor).toFixed(4);
  for (let i = sorted.length - 2; i >= 0; i--) {
    const t1 = (Number(sorted[i].t) + timeOffset).toFixed(3);
    const t2 = (Number(sorted[i + 1].t) + timeOffset).toFixed(3);
    const v1 = (Number(sorted[i].v) * scaleFactor).toFixed(4);
    const v2 = (Number(sorted[i + 1].v) * scaleFactor).toFixed(4);
    const dt = Math.max(0.001, Number(sorted[i + 1].t) - Number(sorted[i].t)).toFixed(3);
    const segExpr = `${v1}+(${v2}-(${v1}))*(t-${t1})/${dt}`;
    expr = `if(lt(t,${t2}),${segExpr},${expr})`;
  }
  const t0 = (Number(sorted[0].t) + timeOffset).toFixed(3);
  const v0 = (Number(sorted[0].v) * scaleFactor).toFixed(4);
  return `if(lt(t,${t0}),${v0},${expr})`;
}

function buildAtempoFilter(speed) {
  if (!speed || speed === 1.0) return '';
  let s = speed;
  const filters = [];
  while (s > 2.0) {
    filters.push('atempo=2.0');
    s /= 2.0;
  }
  while (s < 0.5) {
    filters.push('atempo=0.5');
    s /= 0.5;
  }
  filters.push(`atempo=${s.toFixed(3)}`);
  return filters.join(',');
}

export function executeRender({
  inputVideo,
  outputVideo,
  clips = null,
  tracks = [],
  trim = null,
  targetAspect = 'original', // 'original' | '9:16' | '16:9' | '1:1' | '4:5' | 'custom'
  customAspectSize = null,
  backgroundLayer = null, // { path, type }
  logoOverlay = null, // { path, position: 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left' | 'center', scale: 15, opacity: 100 }
  muteOriginal = false,
  originalVolume = 1.0,
  audioFadeIn = 0,
  audioFadeOut = 0,
  audioTrack = null,
  audioTracks = [],
  audioClips = [],
  audioVolume = 1.0,
  audioLoop = false,
  autoDucking = 0,
  enhancement = 'none',
  verticalAspect = false,
  transitions = { fadeIn: 0, fadeOut: 0 },
  subtitles = [],
  subtitleStyle = {},
  resolution = 'original',
  totalDuration = 0,
  useNvenc = true,
  outputFormat = 'mp4',
  _isSegmentRender = false,
  onProgress = () => {}
}) {
  return new Promise(async (resolve, reject) => {
    const hw = await detectHardwareCapabilities();
    const args = ['-y'];

    const hiddenTrackIds = new Set((tracks || []).filter(t => t.visible === false).map(t => t.id));
    const mutedTrackIds = new Set((tracks || []).filter(t => t.muted === true).map(t => t.id));
    const mutedAudioTrackIds = new Set((audioTracks || []).filter(t => t.muted === true).map(t => t.id));
    const reqFmt = String(outputFormat || 'mp4').toLowerCase();
    const isAudioOnlyFormat = ['mp3', 'wav', 'ogg', 'm4a'].includes(reqFmt);

    let allTimelineClips = [];
    if (clips && clips.length > 0) {
      allTimelineClips = clips
        .filter(c => c.end > c.start && !hiddenTrackIds.has(c.trackId))
        .sort((a, b) => (a.timelineStart || 0) - (b.timelineStart || 0));
    } else if (trim && inputVideo && fs.existsSync(inputVideo)) {
      allTimelineClips = [{ start: trim.start || 0, end: trim.end || totalDuration, transitionToNext: 'none', videoPath: inputVideo }];
    } else if (inputVideo && fs.existsSync(inputVideo)) {
      allTimelineClips = [{ start: 0, end: totalDuration, transitionToNext: 'none', videoPath: inputVideo }];
    }

    // Fast dedicated path when exporting an Audio-Only project (no video/image clips)
    if (isAudioOnlyFormat && allTimelineClips.length === 0) {
      const activeAudioClips = (audioClips && audioClips.length > 0
        ? audioClips
        : (audioTrack && audioTrack.path ? [{
            path: audioTrack.path,
            start: 0,
            end: audioTrack.duration || totalDuration || 0,
            timelineStart: 0,
            volume: audioVolume,
            speed: 1.0,
            fadeIn: 0,
            fadeOut: 0,
            muted: false
          }] : [])
      ).filter(ac => ac && ac.path && fs.existsSync(ac.path) && !ac.muted && !mutedAudioTrackIds.has(ac.audioTrackId));

      if (activeAudioClips.length === 0) {
        return reject(new Error('O projeto não possui nenhuma faixa de áudio ativa para exportar.'));
      }

      const audioFilterParts = [];
      const audioLabels = [];
      let maxAudioDur = 0;

      activeAudioClips.forEach((ac, idx) => {
        args.push('-i', ac.path);
        const aStart = Math.max(0, ac.start || 0);
        const aEnd = ac.end || ac.duration || 0;
        const aSpeed = Math.max(0.5, Math.min(2.0, ac.speed || 1.0));
        const aVol = ac.volume !== undefined ? ac.volume : 1.0;
        const aDelayMs = Math.max(0, Math.round((ac.timelineStart || 0) * 1000));
        const aDurOut = aEnd > aStart ? (aEnd - aStart) / aSpeed : 0;
        maxAudioDur = Math.max(maxAudioDur, (ac.timelineStart || 0) + aDurOut);

        const chain = [
          `atrim=start=${aStart}${aEnd > aStart ? `:end=${aEnd}` : ''}`,
          'asetpts=PTS-STARTPTS'
        ];
        if (Math.abs(aSpeed - 1.0) > 0.01) chain.push(`atempo=${aSpeed}`);
      if (ac.denoiseLevel && ac.denoiseLevel !== 'none') {
        const dn = buildDenoiseAudioFilter(ac.denoiseLevel);
        if (dn) chain.push(dn);
      }
        if (ac.keyframes?.volume?.length > 0) {
          const volExpr = buildFfmpegPiecewiseExpr(ac.keyframes.volume, aVol);
          chain.push(`volume='${volExpr}':eval=frame`);
        } else if (aVol !== 1.0) {
          chain.push(`volume=${aVol}`);
        }
        if (ac.fadeIn > 0) chain.push(`afade=t=in:st=0:d=${ac.fadeIn}`);
        if (ac.fadeOut > 0 && aDurOut > ac.fadeOut) {
          chain.push(`afade=t=out:st=${(aDurOut - ac.fadeOut).toFixed(3)}:d=${ac.fadeOut}`);
        }
        if (aDelayMs > 0) chain.push(`adelay=${aDelayMs}|${aDelayMs}`);

        const lbl = `[ao${idx}]`;
        audioFilterParts.push(`[${idx}:a]${chain.join(',')}${lbl}`);
        audioLabels.push(lbl);
      });

      if (audioLabels.length === 1) {
        audioFilterParts.push(`${audioLabels[0]}anull[finala]`);
      } else {
        audioFilterParts.push(`${audioLabels.join('')}amix=inputs=${audioLabels.length}:duration=longest:normalize=0[finala]`);
      }

      args.push('-filter_complex', audioFilterParts.join(';'), '-map', '[finala]', '-vn');
      if (reqFmt === 'mp3') args.push('-c:a', 'libmp3lame', '-b:a', '320k');
      else if (reqFmt === 'wav') args.push('-c:a', 'pcm_s16le');
      else if (reqFmt === 'ogg') args.push('-c:a', 'libvorbis', '-q:a', '6');
      else if (reqFmt === 'm4a') args.push('-c:a', 'aac', '-b:a', '256k');
      args.push(outputVideo);

      const ff = spawn(getFFmpegPath(), args);
      let stderr = '';
      ff.stderr.on('data', (chunk) => {
        const line = chunk.toString();
        stderr += line;
        const m = line.match(/time=(\d+):(\d+):(\d+\.\d+)/);
        if (m && maxAudioDur > 0) {
          const secs = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
          onProgress({ percent: Math.min(99, Math.round((secs / maxAudioDur) * 100)) });
        }
      });
      ff.on('close', (code) => {
        if (code === 0 && fs.existsSync(outputVideo)) {
          onProgress({ percent: 100 });
          resolve({ success: true, outputVideo });
        } else {
          reject(new Error(`Erro ao exportar áudio (${code}): ${stderr.slice(-400)}`));
        }
      });
      return;
    }

    const bgTimelineClips = allTimelineClips.filter(c => c.layerRole === 'background' && c.videoPath && fs.existsSync(c.videoPath));
    const logoTimelineClips = allTimelineClips.filter(c => c.layerRole === 'logo' && c.videoPath && fs.existsSync(c.videoPath));
    const allVideoClips = allTimelineClips.filter(c => c.layerRole !== 'background' && c.layerRole !== 'logo');
    const baseTrackId = (tracks && tracks.length > 0 ? tracks[0].id : null) || 'track_1';
    const baseTrackClips = allVideoClips
      .filter(c => (c.trackId || baseTrackId) === baseTrackId)
      .sort((a, b) => (Number(a.timelineStart) || 0) - (Number(b.timelineStart) || 0));
    let activeClips = (baseTrackClips.length > 0 ? baseTrackClips : [...allVideoClips])
      .sort((a, b) => (Number(a.timelineStart) || 0) - (Number(b.timelineStart) || 0));
    const origActiveClipsForDucking = activeClips;
    const overlayVideoClips = baseTrackClips.length > 0
      ? allVideoClips.filter(c => (c.trackId || baseTrackId) !== baseTrackId)
      : [];

    const tempSegmentFiles = [];
    let progressMapper = onProgress;

    // For multi-clip timelines (> 4 clips), render base track in small independent segments
    // (splitting at 'none' transitions) and concat losslessly so FFmpeg never drops frames or deadlocks.
    const VALID_SEG_XFADES = new Set([
      'fade', 'fadeblack', 'fadewhite', 'dissolve',
      'slideleft', 'slideright', 'slideup', 'slidedown', 'smoothleft', 'smoothright',
      'wipeleft', 'wiperight', 'wipeup', 'wipedown', 'horzopen', 'vertopen',
      'circleopen', 'circleclose', 'zoomin', 'radial', 'pixelize', 'diagtl'
    ]);
    if (activeClips.length > 4 && !_isSegmentRender) {
      const segments = [];
      let curSeg = [];
      for (let i = 0; i < activeClips.length; i++) {
        const cl = activeClips[i];
        curSeg.push(cl);
        const dur = (cl.end - cl.start) / (cl.speed || 1.0);
        const nextCl = activeClips[i + 1];
        const nextDur = nextCl ? (nextCl.end - nextCl.start) / (nextCl.speed || 1.0) : 0;
        const hasTrans = nextCl && VALID_SEG_XFADES.has(cl.transitionToNext) && Math.min(dur, nextDur) > 0.3;
        if (!hasTrans || curSeg.length >= 8) {
          segments.push(curSeg);
          curSeg = [];
        }
      }
      if (curSeg.length > 0) segments.push(curSeg);

      if (segments.length > 1) {
        const segDir = path.dirname(outputVideo);
        const segToken = Date.now();
        const segPaths = [];

        for (let sIdx = 0; sIdx < segments.length; sIdx++) {
          const seg = segments[sIdx];
          const segPath = path.join(segDir, `_seg_${segToken}_${sIdx}.mp4`);
          tempSegmentFiles.push(segPath);
          await executeRender({
            inputVideo: seg[0]?.videoPath || inputVideo,
            _isSegmentRender: true,
            clips: seg,
            tracks: tracks.filter(t => (t.id || 'track_1') === baseTrackId),
            targetAspect,
            customAspectSize,
            enhancement,
            verticalAspect,
            resolution,
            useNvenc,
            audioClips: [],
            audioTrack: null,
            subtitles: [],
            backgroundLayer: null,
            logoOverlay: null,
            transitions: { fadeIn: 0, fadeOut: 0 },
            autoDucking: 0,
            muteOriginal: false,
            originalVolume: 1.0,
            audioFadeIn: 0,
            audioFadeOut: 0,
            outputFormat: 'mp4',
            outputVideo: segPath,
            onProgress: (p) => {
              const pct = Math.min(59, Math.round(((sIdx + (p.percent || 0) / 100) / segments.length) * 60));
              onProgress({ percent: pct });
            }
          });
          segPaths.push(segPath);
        }

        const concatListPath = path.join(segDir, `_seglist_${segToken}.txt`);
        const baseMergedPath = path.join(segDir, `_segmerged_${segToken}.mp4`);
        tempSegmentFiles.push(concatListPath, baseMergedPath);
        fs.writeFileSync(
          concatListPath,
          segPaths.map(p => `file '${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'),
          'utf-8'
        );

        await new Promise((resConcat, rejConcat) => {
          const cp = spawn(getFFmpegPath(), ['-y', '-f', 'concat', '-safe', '0', '-i', concatListPath, '-c', 'copy', baseMergedPath]);
          let cErr = '';
          cp.stderr.on('data', d => { cErr += d.toString(); });
          cp.on('error', rejConcat);
          cp.on('close', code => code === 0 ? resConcat() : rejConcat(new Error(`Concat segmentos falhou (${code}): ${cErr.slice(-300)}`)));
        });

        const mergedInfo = await probeMedia(baseMergedPath);
        const mergedDur = mergedInfo.duration > 0 ? mergedInfo.duration : baseTrackDuration;
        activeClips = [{
          id: `merged_base_${segToken}`,
          trackId: baseTrackId,
          clipType: 'video',
          start: 0,
          end: mergedDur,
          timelineStart: 0,
          videoPath: baseMergedPath,
          transitionToNext: 'none',
          speed: 1.0,
          scale: 100,
          posX: 0,
          posY: 0,
          fadeIn: 0,
          fadeOut: 0,
          volume: 1.0,
          muted: false
        }];
        progressMapper = (p) => {
          const pct = Math.min(99, 60 + Math.round((p.percent || 0) * 0.4));
          onProgress({ ...p, percent: pct });
        };
      }
    }

    // Pre-process clips with LaMa AI Inpainting if any unbaked 'inpaint' eraseRegions exist
    if (getLamaInpaintPaths()) {
      for (let i = 0; i < activeClips.length; i++) {
        const c = activeClips[i];
        const inpaintRegs = (c.eraseRegions || []).filter(r => (r.mode || 'inpaint') === 'inpaint');
        if (inpaintRegs.length === 0) continue;
        const srcPath = c.videoPath || inputVideo;
        if (!srcPath || !fs.existsSync(srcPath) || /\.(jpg|jpeg|png|webp|gif)$/i.test(srcPath)) continue;
        const clipStartSec = Math.max(0, Number(c.start) || 0);
        const clipEndSec = Math.max(clipStartSec + 0.1, Number(c.end) || 0.1);
        const clipSpan = clipEndSec - clipStartSec;
        const localInpaintRegs = inpaintRegs.map(r => {
          if (r.startTime === null || r.startTime === undefined || r.endTime === null || r.endTime === undefined) return r;
          const ls = Math.max(0, Number(r.startTime) - clipStartSec);
          const le = Math.min(clipSpan, Number(r.endTime) - clipStartSec);
          return le > ls ? { ...r, startTime: ls, endTime: le } : null;
        }).filter(Boolean);
        if (localInpaintRegs.length === 0) continue;

        const tmpErased = path.join(path.dirname(outputVideo), `_lama_clip_${i}_${Date.now()}.mp4`);
        tempSegmentFiles.push(tmpErased);
        await eraseObjectFromVideo(srcPath, tmpErased, localInpaintRegs, (p) => {
          onProgress({ ...p, message: `IA removendo objeto (Trecho ${i + 1}): ${p.percent || 0}%` });
        }, useNvenc, { startSec: clipStartSec, endSec: clipEndSec });

        const shiftedOtherRegs = (c.eraseRegions || [])
          .filter(r => r.mode === 'blur' || r.mode === 'delogo')
          .map(r => {
            if (r.startTime === null || r.startTime === undefined || r.endTime === null || r.endTime === undefined) return r;
            const ls = Math.max(0, Number(r.startTime) - clipStartSec);
            const le = Math.min(clipSpan, Number(r.endTime) - clipStartSec);
            return le > ls ? { ...r, startTime: ls, endTime: le } : null;
          }).filter(Boolean);

        activeClips[i] = {
          ...c,
          videoPath: tmpErased,
          start: 0,
          end: clipSpan,
          eraseRegions: shiftedOtherRegs
        };
      }
    }

    // Collect all unique video inputs
    const uniqueVideos = [];
    [...activeClips, ...overlayVideoClips].forEach(c => {
      const v = c.videoPath || inputVideo;
      if (!uniqueVideos.includes(v)) uniqueVideos.push(v);
    });

    const isImageFile = (p) => /\.(jpg|jpeg|png|webp|gif)$/i.test(p || '');

    // Add video/image inputs
    uniqueVideos.forEach(v => {
      if (isImageFile(v)) {
        args.push('-loop', '1', '-framerate', '30');
      }
      args.push('-i', v);
    });

    const videoInputMap = {};
    uniqueVideos.forEach((v, idx) => {
      videoInputMap[v] = idx;
    });

    // Probe each unique video input to know dimensions & whether it actually has an audio stream
    const videoHasAudioMap = {};
    const videoInfoMap = {};
    await Promise.all(uniqueVideos.map(async (v) => {
      if (isImageFile(v)) {
        videoHasAudioMap[v] = false;
        return;
      }
      try {
        const info = await probeMedia(v);
        videoHasAudioMap[v] = !!info.hasAudio;
        videoInfoMap[v] = info;
      } catch (e) {
        videoHasAudioMap[v] = false;
      }
    }));

    const firstVideoClip = activeClips.find(c => !isImageFile(c.videoPath || inputVideo));
    const firstVideoInfo = firstVideoClip ? videoInfoMap[firstVideoClip.videoPath || inputVideo] : null;
    const baseW = firstVideoInfo?.width > 0 ? firstVideoInfo.width : 1920;
    const baseH = firstVideoInfo?.height > 0 ? firstVideoInfo.height : 1080;

    let nextInputIdx = uniqueVideos.length;

    // Active independent audio clips (excluding muted clips and muted audio tracks)
    const activeAudioClips = (audioClips || []).filter(
      ac => !ac.muted && !mutedAudioTrackIds.has(ac.audioTrackId) && ac.path && fs.existsSync(ac.path)
    );

    // Legacy audio input index if audioTrack exists and no audioClips
    let audioInputIdx = -1;
    if (audioTrack && fs.existsSync(audioTrack) && activeAudioClips.length === 0) {
      audioInputIdx = nextInputIdx++;
      if (audioLoop) args.push('-stream_loop', '-1');
      args.push('-i', audioTrack);
    }

    const audioClipInputIndices = [];
    activeAudioClips.forEach((ac) => {
      audioClipInputIndices.push(nextInputIdx++);
      const aStart = Math.max(0, Number(ac.start) || 0);
      const aEnd = Number(ac.end || ac.duration || 0);
      if (aStart > 0.01) {
        args.push('-ss', aStart.toFixed(3));
      }
      if (aEnd > aStart) {
        args.push('-t', (aEnd - aStart).toFixed(3));
      }
      args.push('-i', ac.path);
    });

    // Background Layer input index (Layer 1 - Bottom)
    const bgTimelineInputIndices = [];
    bgTimelineClips.forEach((bc) => {
      bgTimelineInputIndices.push(nextInputIdx++);
      if (bc.clipType === 'video') {
        args.push('-stream_loop', '-1');
      } else {
        args.push('-loop', '1');
      }
      args.push('-i', bc.videoPath);
    });

    let bgInputIdx = -1;
    if (bgTimelineClips.length === 0 && backgroundLayer && backgroundLayer.path && fs.existsSync(backgroundLayer.path)) {
      bgInputIdx = nextInputIdx++;
      if (backgroundLayer.type === 'video') {
        args.push('-stream_loop', '-1');
      } else {
        args.push('-loop', '1');
      }
      args.push('-i', backgroundLayer.path);
    }

    // Image/Logo input index (Layer 3 - Top)
    const logoTimelineInputIndices = [];
    logoTimelineClips.forEach((lc) => {
      logoTimelineInputIndices.push(nextInputIdx++);
      args.push('-loop', '1', '-i', lc.videoPath);
    });

    let logoInputIdx = -1;
    if (logoTimelineClips.length === 0 && logoOverlay && logoOverlay.path && fs.existsSync(logoOverlay.path)) {
      logoInputIdx = nextInputIdx++;
      args.push('-i', logoOverlay.path);
    }

    // Effective duration across ALL tracks (base video, upper video layers, audio tracks, and text)
    const baseTrackDuration = activeClips.reduce((acc, c) => {
      const dur = c.end - c.start;
      const spd = c.speed || 1.0;
      return acc + (dur / spd);
    }, 0);
    const maxOverlayEnd = overlayVideoClips.length > 0
      ? Math.max(...overlayVideoClips.map(ov => (Number(ov.timelineStart) || 0) + ((ov.end - ov.start) / (ov.speed || 1.0))))
      : 0;
    const maxAudioClipEnd = activeAudioClips.length > 0
      ? Math.max(...activeAudioClips.map(ac => {
          const aDur = Math.max(0.1, ((ac.end || ac.duration || 0) - (ac.start || 0)) / (ac.speed || 1.0));
          return (Number(ac.timelineStart) || 0) + aDur;
        }))
      : 0;
    const maxSubEnd = subtitles && subtitles.length > 0
      ? Math.max(...subtitles.map(s => Number(s.end) || 0))
      : 0;
    const effectiveDuration = Math.max(baseTrackDuration, maxOverlayEnd, maxAudioClipEnd, maxSubEnd);

    // Dimensions based on targetAspect
    let canvasW = 0;
    let canvasH = 0;
    if (targetAspect === '9:16') {
      canvasW = 1080; canvasH = 1920;
    } else if (targetAspect === '16:9') {
      canvasW = 1920; canvasH = 1080;
    } else if (targetAspect === '1:1') {
      canvasW = 1080; canvasH = 1080;
    } else if (targetAspect === '4:5') {
      canvasW = 1080; canvasH = 1350;
    } else if (targetAspect === 'custom' && customAspectSize?.width > 0 && customAspectSize?.height > 0) {
      canvasW = Math.max(64, Math.round(Number(customAspectSize.width) / 2) * 2);
      canvasH = Math.max(64, Math.round(Number(customAspectSize.height) / 2) * 2);
    }

    const refW = canvasW > 0 ? canvasW : baseW;
    const refH = canvasH > 0 ? canvasH : baseH;

    let tempAssFile = null;
    if (subtitles && subtitles.length > 0) {
      tempAssFile = path.join(path.dirname(outputVideo), `subs_${Date.now()}.ass`);
      fs.writeFileSync(
        tempAssFile,
        generateAssContent(subtitles, subtitleStyle, refW, refH),
        'utf-8'
      );
    }

    const filterParts = [];
    const clipLabelsV = [];
    const clipLabelsA = [];

    const buildEnhancePreScale = (mode) => {
      if (mode === 'whatsapp_turbo') return 'deblock=filter=strong:block=8,hqdn3d=4.0:3.0:6.0:4.5';
      if (mode === 'super_1080p') return 'deblock=filter=weak:block=8,hqdn3d=2.2:1.6:3.5:2.5';
      if (mode === 'denoise') return 'hqdn3d=3.0:2.0:4.0:3.0';
      if (mode === 'cas_rtx') return 'deblock=filter=weak:block=8';
      return '';
    };

    const buildEnhancePostScale = (mode) => {
      if (mode === 'cas_rtx') return 'cas=strength=0.82,unsharp=5:5:0.65:5:5:0.0';
      if (mode === 'whatsapp_turbo') return 'cas=strength=0.65,unsharp=5:5:0.75:5:5:0.0,eq=contrast=1.06:brightness=0.01:saturation=1.08';
      if (mode === 'sharpen') return 'cas=strength=0.75,unsharp=5:5:1.1:5:5:0.0';
      if (mode === 'super_1080p') return 'cas=strength=0.78,unsharp=5:5:0.85:5:5:0.0';
      return '';
    };

    const buildColorAdjustFilter = (adj) => {
      if (!adj || typeof adj !== 'object') return '';
      const parts = [];
      const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
      const b = Number(adj.brightness) || 0;
      const cVal = Number(adj.contrast) || 0;
      const hi = Number(adj.highlights) || 0;
      const sh = Number(adj.shadows) || 0;
      const wh = Number(adj.whites) || 0;
      const bl = Number(adj.blacks) || 0;
      const vib = Number(adj.vibrance) || 0;
      const sat = Number(adj.saturation) || 0;
      const temp = Number(adj.temperature) || 0;
      const tint = Number(adj.tint) || 0;
      const sharp = Number(adj.sharpness) || 0;
      const clarity = Number(adj.clarity) || 0;
      const vig = Number(adj.vignette) || 0;

      const eqBright = clamp((b / 100) * 0.35 + (wh / 100) * 0.08 + (bl / 100) * 0.08 + (hi / 100) * 0.06, -0.8, 0.8);
      const eqContr = clamp(1 + (cVal / 100) * 0.65 + (clarity / 100) * 0.18 + ((wh - bl) / 200) * 0.22, 0.2, 2.5);
      const eqSat = clamp(1 + (sat / 100) * 0.95 + (vib / 100) * 0.45, 0.0, 3.0);
      const eqGamma = clamp(1 - (sh / 100) * 0.25 - (hi / 100) * 0.12, 0.3, 2.5);

      if (Math.abs(eqBright) > 0.005 || Math.abs(eqContr - 1) > 0.005 || Math.abs(eqSat - 1) > 0.005 || Math.abs(eqGamma - 1) > 0.005) {
        parts.push(`eq=brightness=${eqBright.toFixed(3)}:contrast=${eqContr.toFixed(3)}:saturation=${eqSat.toFixed(3)}:gamma=${eqGamma.toFixed(3)}`);
      }
      if (Math.abs(temp) >= 1) {
        const t = clamp((temp / 100) * 0.24, -0.5, 0.5);
        parts.push(`colorbalance=rs=${t.toFixed(3)}:gs=${(t * 0.15).toFixed(3)}:bs=${(-t).toFixed(3)}:rm=${(t * 0.7).toFixed(3)}:bm=${(-t * 0.7).toFixed(3)}`);
      }
      if (Math.abs(tint) >= 1) {
        parts.push(`hue=h=${(tint * 0.9).toFixed(1)}`);
      }
      if (sharp > 0 || clarity > 0) {
        const lumaAmt = clamp((sharp / 100) * 1.4 + Math.max(0, clarity / 100) * 0.6, 0, 2.2);
        if (lumaAmt > 0.02) parts.push(`unsharp=5:5:${lumaAmt.toFixed(2)}:5:5:0.0`);
      }
      if (vig > 0) {
        const angle = clamp((vig / 100) * 0.95, 0.05, 1.2);
        parts.push(`vignette=angle=${angle.toFixed(3)}`);
      }
      return parts.join(',');
    };

    const VALID_XFADES_SET = new Set([
      'fade', 'fadeblack', 'fadewhite', 'dissolve',
      'slideleft', 'slideright', 'slideup', 'slidedown', 'smoothleft', 'smoothright',
      'wipeleft', 'wiperight', 'wipeup', 'wipedown', 'horzopen', 'vertopen',
      'circleopen', 'circleclose', 'zoomin', 'radial', 'pixelize', 'diagtl'
    ]);
    const projectHasXfade = activeClips.length > 1 && activeClips.slice(0, -1).some(cl => VALID_XFADES_SET.has(cl.transitionToNext));

    // Precompute zero-drift transition padding so xfade overlaps do NOT shorten total timeline duration
    const clipBaseFrames = activeClips.map(cl => Math.max(3, Math.round(((cl.end - cl.start) / (cl.speed || 1.0)) * 30)));
    const clipInPadFrames = new Array(activeClips.length).fill(0);
    const clipOutPadFrames = new Array(activeClips.length).fill(0);
    const clipTransFrames = new Array(activeClips.length).fill(0);
    if (projectHasXfade) {
      for (let i = 0; i < activeClips.length - 1; i++) {
        const cl = activeClips[i];
        const prevDur = clipBaseFrames[i] / 30;
        const currDur = clipBaseFrames[i + 1] / 30;
        if (VALID_XFADES_SET.has(cl.transitionToNext) && Math.min(prevDur, currDur) > 0.3) {
          const reqDur = Number(cl.transitionDuration) || 0.5;
          const maxDur = Math.max(0.2, Math.min(prevDur, currDur) * 0.8);
          const dFrames = Math.max(6, Math.round(Math.min(reqDur, maxDur) * 30));
          const outPad = Math.floor(dFrames / 2);
          const inPad = dFrames - outPad;
          clipTransFrames[i] = dFrames;
          clipOutPadFrames[i] = outPad;
          clipInPadFrames[i + 1] = inPad;
        }
      }
    }

    activeClips.forEach((c, idx) => {
      const srcPath = c.videoPath || inputVideo;
      const vSrc = videoInputMap[srcPath] || 0;
      const isImgSrc = c.clipType === 'image' || isImageFile(srcPath);
      const srcHasAudio = !isImgSrc && (videoHasAudioMap[srcPath] === true);
      const dur = c.end - c.start;
      const speed = c.speed || 1.0;
      const scaledDur = dur / speed;
      const vLabel = `v${idx}`;
      const aLabel = `a${idx}`;

      let vFilters = isImgSrc
        ? `trim=duration=${scaledDur.toFixed(3)},setpts=PTS-STARTPTS,fps=30`
        : `trim=start=${c.start}:end=${c.end},setpts=PTS-STARTPTS`;
      let aFilters = !srcHasAudio
        ? `atrim=0:${scaledDur.toFixed(3)},asetpts=PTS-STARTPTS`
        : `atrim=start=${c.start}:end=${c.end},asetpts=PTS-STARTPTS`;

      if (!isImgSrc && speed !== 1.0) {
        vFilters += `,setpts=(1/${speed})*PTS`;
        if (srcHasAudio) {
          const aTempoStr = buildAtempoFilter(speed);
          if (aTempoStr) aFilters += `,${aTempoStr}`;
        }
      }

      // Apply Magic Eraser / Object Removal regions if present on clip
      let eraseComplexChain = null;
      let vPreEraseFilters = vFilters;
      if (Array.isArray(c.eraseRegions) && c.eraseRegions.length > 0) {
        const srcMeta = videoInfoMap[srcPath] || { width: canvasW || 1920, height: canvasH || 1080 };
        const srcW = srcMeta.width || canvasW || 1920;
        const srcH = srcMeta.height || canvasH || 1080;
        const mappedRegions = c.eraseRegions.map((r) => {
          if (r.startTime === null || r.startTime === undefined || r.endTime === null || r.endTime === undefined) {
            return r;
          }
          const localS = Math.max(0, (Number(r.startTime) - c.start) / speed);
          const localE = Math.min(scaledDur, (Number(r.endTime) - c.start) / speed);
          if (localE <= localS) return null;
          return { ...r, startTime: localS, endTime: localE };
        }).filter(Boolean);

        if (mappedRegions.length > 0) {
          eraseComplexChain = buildClipEraseFilterChain(
            mappedRegions,
            srcW,
            srcH,
            path.dirname(outputVideo),
            tempSegmentFiles,
            `er_${idx}`
          );
          vFilters = '';
        }
      }
      if (srcHasAudio && !muteOriginal && !mutedTrackIds.has(c.trackId) && !c.muted && !c.audioExtracted && c.denoiseLevel && c.denoiseLevel !== 'none') {
        const dn = buildDenoiseAudioFilter(c.denoiseLevel);
        if (dn) aFilters += `,${dn}`;
      }
      if (srcHasAudio && !muteOriginal && !mutedTrackIds.has(c.trackId) && !c.muted && !c.audioExtracted && c.voiceEnhance && c.voiceEnhance !== 'none') {
        const ve = buildVoiceEnhanceFilter(c.voiceEnhance);
        if (ve) aFilters += `,${ve}`;
      }

      // Zoom / Scale / Position / Border / Blurred Background
      const scaleVal = c.scale || 100;
      const posX = (c.posX || 0) / 100;
      const posY = (c.posY || 0) / 100;
      const factor = scaleVal / 100;
      const bw = Math.max(0, Math.round((c.borderWidth || 0) * 1.5));
      const borderCol = (c.borderColor || '#FFFFFF').replace('#', '0x');
      const targetCanvasW = canvasW > 0 ? canvasW : 1920;
      const targetCanvasH = canvasH > 0 ? canvasH : 1080;

      const clipEnhance = c.enhancement || enhancement;
      const preEnhance = buildEnhancePreScale(clipEnhance);
      const postEnhance = buildEnhancePostScale(clipEnhance);
      const colorFilter = buildColorAdjustFilter(c.colorAdjust);

      if (c.blurBg) {
        const blurAmt = Math.max(5, Math.min(50, Math.round(c.blurAmount || 25)));
        const blurW = Math.max(120, Math.round(targetCanvasW / 4 / 2) * 2);
        const blurH = Math.max(120, Math.round(targetCanvasH / 4 / 2) * 2);
        const scaledBlur = Math.max(2, Math.round(blurAmt / 4));
        const preLabel = `pre_v${idx}`;
        const bgSub = `bgsub_${idx}`;
        const fgSub = `fgsub_${idx}`;
        if (eraseComplexChain) {
          const erIn = `er_in_${idx}`;
          filterParts.push(`[${vSrc}:v]${vPreEraseFilters}[${erIn}]`);
          filterParts.push(...eraseComplexChain.buildSteps(erIn, preLabel));
        } else {
          filterParts.push(`[${vSrc}:v]${vFilters}[${preLabel}]`);
        }
        filterParts.push(`[${preLabel}]split=2[${bgSub}_in][${fgSub}_in]`);
        filterParts.push(`[${bgSub}_in]scale=${blurW}:${blurH}:force_original_aspect_ratio=increase,crop=${blurW}:${blurH},boxblur=${scaledBlur}:2,scale=${targetCanvasW}:${targetCanvasH}:flags=bilinear,eq=brightness=-0.08,setsar=1[${bgSub}]`);

        let fgChain = preEnhance ? `${preEnhance},` : '';
        fgChain += `scale=w='if(gt(a,${targetCanvasW}/${targetCanvasH}),max(16,round(${targetCanvasW}*${factor}/2)*2),-2)':h='if(gt(a,${targetCanvasW}/${targetCanvasH}),-2,max(16,round(${targetCanvasH}*${factor}/2)*2))':flags=lanczos`;
        if (postEnhance) fgChain += `,${postEnhance}`;
        if (colorFilter) fgChain += `,${colorFilter}`;
        if (bw > 0) {
          fgChain += `,pad=iw+${bw * 2}:ih+${bw * 2}:${bw}:${bw}:${borderCol}`;
        }
        fgChain += `,setsar=1`;
        filterParts.push(`[${fgSub}_in]${fgChain}[${fgSub}]`);

        const hasClipAnim = (c.animIn && c.animIn !== 'none') || (c.animOut && c.animOut !== 'none');
        const inPadF = clipInPadFrames[idx] || 0;
        const outPadF = clipOutPadFrames[idx] || 0;
        const exactFrames = (clipBaseFrames[idx] || Math.max(3, Math.round(scaledDur * 30))) + inPadF + outPadF;
        const startPadSec = (inPadF / 30).toFixed(4);
        const stopPadSec = ((outPadF / 30) + 0.2).toFixed(4);
        const xfadeSync = (!hasClipAnim && projectHasXfade)
          ? `,tpad=start_mode=clone:start_duration=${startPadSec}:stop_mode=clone:stop_duration=${stopPadSec},fps=30,trim=start_frame=0:end_frame=${exactFrames},setpts=PTS-STARTPTS,settb=AVTB,format=yuv420p`
          : '';
        const vTargetLbl = hasClipAnim ? `preanim_${idx}` : vLabel;
        filterParts.push(`[${bgSub}][${fgSub}]overlay=x='(W-w)/2+(${posX}*W)':y='(H-h)/2+(${posY}*H)'${xfadeSync}[${vTargetLbl}]`);
        if (hasClipAnim) {
          appendClipAnimationFilters(filterParts, c, scaledDur, targetCanvasW, targetCanvasH, idx, vTargetLbl, vLabel, projectHasXfade, inPadF, outPadF);
        }

        let audioNorm = ',aresample=48000:async=1,aformat=sample_fmts=fltp:channel_layouts=stereo';
        if (projectHasXfade && inPadF > 0) {
          const msIn = Math.round((inPadF / 30) * 1000);
          audioNorm += `,adelay=${msIn}|${msIn}`;
        }
        if (projectHasXfade && outPadF > 0) {
          const secOut = (outPadF / 30).toFixed(4);
          audioNorm += `,apad=pad_dur=${secOut}`;
        }
        if (!srcHasAudio) {
          filterParts.push(`anullsrc=r=48000:cl=stereo,${aFilters}${audioNorm}[${aLabel}]`);
        } else {
          if (mutedTrackIds.has(c.trackId) || c.muted) aFilters += `,volume=0`;
          else if (c.volume !== undefined && c.volume !== 1.0) aFilters += `,volume=${c.volume}`;
          filterParts.push(`[${vSrc}:a]${aFilters}${audioNorm}[${aLabel}]`);
        }
        clipLabelsV.push(`[${vLabel}]`);
        clipLabelsA.push(`[${aLabel}]`);
        return;
      }

      if (preEnhance) {
        vFilters += `,${preEnhance}`;
      }

      if (canvasW > 0 && canvasH > 0) {
        // 1. High-fidelity Lanczos scaling: scale base fit multiplied by factor
        vFilters += `,scale=w='if(gt(a,${canvasW}/${canvasH}),max(16,round(${canvasW}*${factor}/2)*2),-2)':h='if(gt(a,${canvasW}/${canvasH}),-2,max(16,round(${canvasH}*${factor}/2)*2))':flags=lanczos`;

        if (bw > 0) {
          vFilters += `,pad=iw+${bw * 2}:ih+${bw * 2}:${bw}:${bw}:${borderCol}`;
        }

        // 2. Crop excess if larger than canvas (offset by posX, posY)
        vFilters += `,crop=min(in_w\\,${canvasW}):min(in_h\\,${canvasH}):max(0\\,min(in_w-${canvasW}\\,(in_w-${canvasW})/2-(${posX}*in_w))):max(0\\,min(in_h-${canvasH}\\,(in_h-${canvasH})/2-(${posY}*in_h)))`;

        // 3. Pad to canvas if smaller than canvas (transparent if bgLayer or bgTimelineClips, else black)
        const hasAnyBg = bgInputIdx !== -1 || bgTimelineClips.length > 0;
        const padColor = hasAnyBg ? 'color=black@0' : 'black';
        const formatStr = hasAnyBg ? ',format=rgba' : '';
        vFilters += `${formatStr},pad=${canvasW}:${canvasH}:(${canvasW}-iw)/2+(${posX}*${canvasW}):(${canvasH}-ih)/2+(${posY}*${canvasH}):${padColor},setsar=1`;
      } else if (scaleVal > 100) {
        vFilters += `,scale=iw*${factor}:ih*${factor}:flags=lanczos,crop=iw/${factor}:ih/${factor}:(iw-iw/${factor})/2+(${posX}*iw):(ih-ih/${factor})/2+(${posY}*ih),setsar=1`;
      } else {
        if (bw > 0) vFilters += `,pad=iw+${bw * 2}:ih+${bw * 2}:${bw}:${bw}:${borderCol}`;
        vFilters += `,setsar=1`;
      }

      // Per-clip enhancement (Hardware RTX & High-Fidelity Filters)
      if (postEnhance) {
        vFilters += `,${postEnhance}`;
      }
      if (colorFilter) {
        vFilters += `,${colorFilter}`;
      }
      if (clipEnhance === 'super_1080p' && !(canvasW > 0 && canvasH > 0)) {
        vFilters += `,scale=w='max(1920,in_w)':h=-2:flags=lanczos`;
      }

      // Transitions & Per-Clip Fades
      // If clip has embedded audio, fade controls audio; if audio was extracted/muted or absent, fade controls video from/to black.
      const clipHasEmbeddedAudio = srcHasAudio && !muteOriginal && !mutedTrackIds.has(c.trackId) && !c.muted && !c.audioExtracted;
      if (c.fadeIn > 0 && scaledDur > c.fadeIn) {
        if (clipHasEmbeddedAudio) {
          aFilters += `,afade=t=in:st=0:d=${c.fadeIn}`;
        } else {
          vFilters += `,fade=t=in:st=0:d=${c.fadeIn}`;
        }
      }
      if (c.fadeOut > 0 && scaledDur > c.fadeOut) {
        if (clipHasEmbeddedAudio) {
          aFilters += `,afade=t=out:st=${scaledDur - c.fadeOut}:d=${c.fadeOut}`;
        } else {
          vFilters += `,fade=t=out:st=${scaledDur - c.fadeOut}:d=${c.fadeOut}`;
        }
      }

      // Remove legacy fade-out/fade-in inline hacks when using real xfade transitions
      const VALID_XFADES = new Set([
        'fade', 'fadeblack', 'fadewhite', 'dissolve',
        'slideleft', 'slideright', 'slideup', 'slidedown', 'smoothleft', 'smoothright',
        'wipeleft', 'wiperight', 'wipeup', 'wipedown', 'horzopen', 'vertopen',
        'circleopen', 'circleclose', 'zoomin', 'radial', 'pixelize', 'diagtl'
      ]);
      const hasClipAnim = (c.animIn && c.animIn !== 'none') || (c.animOut && c.animOut !== 'none');
      const hasAnyXfade = activeClips.length > 1 && activeClips.slice(0, -1).some(cl => VALID_XFADES.has(cl.transitionToNext));
      const inPadF = clipInPadFrames[idx] || 0;
      const outPadF = clipOutPadFrames[idx] || 0;
      if (hasAnyXfade && !hasClipAnim) {
        const exactFrames = (clipBaseFrames[idx] || Math.max(3, Math.round(scaledDur * 30))) + inPadF + outPadF;
        const startPadSec = (inPadF / 30).toFixed(4);
        const stopPadSec = ((outPadF / 30) + 0.2).toFixed(4);
        vFilters += `,tpad=start_mode=clone:start_duration=${startPadSec}:stop_mode=clone:stop_duration=${stopPadSec},fps=30,trim=start_frame=0:end_frame=${exactFrames},setpts=PTS-STARTPTS,settb=AVTB,format=yuv420p`;
      }

      // Per-Clip Audio Volume & Track Mute (supports Keyframes)
      if (srcHasAudio) {
        if (mutedTrackIds.has(c.trackId) || c.muted) {
          aFilters += `,volume=0`;
        } else if (c.keyframes?.volume?.length > 0) {
          const volExpr = buildFfmpegPiecewiseExpr(c.keyframes.volume, c.volume ?? 1.0);
          aFilters += `,volume='${volExpr}':eval=frame`;
        } else if (c.volume !== undefined && c.volume !== 1.0) {
          aFilters += `,volume=${c.volume}`;
        }
      }

      const vTargetLbl = hasClipAnim ? `preanim_${idx}` : vLabel;
      if (eraseComplexChain) {
        const erIn = `er_in_${idx}`;
        const erOut = `er_out_${idx}`;
        filterParts.push(`[${vSrc}:v]${vPreEraseFilters}[${erIn}]`);
        filterParts.push(...eraseComplexChain.buildSteps(erIn, erOut));
        const tail = vFilters.replace(/^,/, '');
        if (tail) {
          filterParts.push(`[${erOut}]${tail}[${vTargetLbl}]`);
        } else {
          filterParts.push(`[${erOut}]null[${vTargetLbl}]`);
        }
      } else {
        filterParts.push(`[${vSrc}:v]${vFilters}[${vTargetLbl}]`);
      }
      if (hasClipAnim) {
        appendClipAnimationFilters(filterParts, c, scaledDur, targetCanvasW, targetCanvasH, idx, vTargetLbl, vLabel, projectHasXfade, inPadF, outPadF);
      }
      let audioNorm = ',aresample=48000:async=1,aformat=sample_fmts=fltp:channel_layouts=stereo';
      if (projectHasXfade && inPadF > 0) {
        const msIn = Math.round((inPadF / 30) * 1000);
        audioNorm += `,adelay=${msIn}|${msIn}`;
      }
      if (projectHasXfade && outPadF > 0) {
        const secOut = (outPadF / 30).toFixed(4);
        audioNorm += `,apad=pad_dur=${secOut}`;
      }
      if (!srcHasAudio) {
        filterParts.push(`anullsrc=r=48000:cl=stereo,${aFilters}${audioNorm}[${aLabel}]`);
      } else {
        filterParts.push(`[${vSrc}:a]${aFilters}${audioNorm}[${aLabel}]`);
      }
      clipLabelsV.push(`[${vLabel}]`);
      clipLabelsA.push(`[${aLabel}]`);
    });

    const VALID_XFADES_CHAIN = new Set([
      'fade', 'fadeblack', 'fadewhite', 'dissolve',
      'slideleft', 'slideright', 'slideup', 'slidedown', 'smoothleft', 'smoothright',
      'wipeleft', 'wiperight', 'wipeup', 'wipedown', 'horzopen', 'vertopen',
      'circleopen', 'circleclose', 'zoomin', 'radial', 'pixelize', 'diagtl'
    ]);
    const useXfadeChain = activeClips.length > 1 && activeClips.slice(0, -1).some(cl => VALID_XFADES_CHAIN.has(cl.transitionToNext));

    if (useXfadeChain) {
      let curV = clipLabelsV[0].replace(/^\[|\]$/g, '');
      let curA = clipLabelsA[0].replace(/^\[|\]$/g, '');
      let accDur = ((clipBaseFrames[0] || 3) + (clipOutPadFrames[0] || 0)) / 30;

      for (let i = 1; i < activeClips.length; i++) {
        const currTotalDur = ((clipBaseFrames[i] || 3) + (clipInPadFrames[i] || 0) + (clipOutPadFrames[i] || 0)) / 30;
        const vNextIn = clipLabelsV[i].replace(/^\[|\]$/g, '');
        const aNextIn = clipLabelsA[i].replace(/^\[|\]$/g, '');
        const isLast = i === activeClips.length - 1;
        const outV = isLast ? 'basev' : `xv${i}`;
        const outA = isLast ? 'basea' : `xa${i}`;

        const dFrames = clipTransFrames[i - 1] || 0;
        const trType = activeClips[i - 1].transitionToNext;
        if (dFrames > 0 && VALID_XFADES_CHAIN.has(trType)) {
          const d = dFrames / 30;
          const offset = Math.max(0, accDur - d);
          filterParts.push(`[${curV}][${vNextIn}]xfade=transition=${trType}:duration=${d.toFixed(3)}:offset=${offset.toFixed(3)},settb=AVTB,setpts=N/(30*TB)[${outV}]`);
          filterParts.push(`[${curA}][${aNextIn}]acrossfade=d=${d.toFixed(3)}:c1=tri:c2=tri[${outA}]`);
          accDur = accDur + currTotalDur - d;
        } else {
          filterParts.push(`[${curV}][${vNextIn}]concat=n=2:v=1:a=0,fps=30,settb=AVTB,format=yuv420p[${outV}]`);
          filterParts.push(`[${curA}][${aNextIn}]concat=n=2:v=0:a=1[${outA}]`);
          accDur = accDur + currTotalDur;
        }
        curV = outV;
        curA = outA;
      }
    } else {
      const concatInputs = clipLabelsV.map((vLbl, idx) => `${vLbl}${clipLabelsA[idx]}`).join('');
      filterParts.push(`${concatInputs}concat=n=${activeClips.length}:v=1:a=1[basev][basea]`);
    }

    // If another track (audio, overlay video, or text) is longer than baseTrackDuration,
    // extend basev with black frames and basea with silence so the full project renders.
    let baseVideoTarget = 'basev';
    let baseAudioTarget = 'basea';
    if (effectiveDuration > baseTrackDuration + 0.05) {
      const padSec = effectiveDuration - baseTrackDuration;
      filterParts.push(`[basev]tpad=stop_mode=add:stop_duration=${padSec.toFixed(3)}:color=black[basev_pad]`);
      filterParts.push(`[basea]apad=whole_dur=${effectiveDuration.toFixed(3)}[basea_pad]`);
      baseVideoTarget = 'basev_pad';
      baseAudioTarget = 'basea_pad';
    }

    // Composite upper-track simultaneous video layers (PiP / Side-by-Side) onto basev
    if (overlayVideoClips.length > 0) {
      overlayVideoClips.forEach((ov, oIdx) => {
        const vSrc = videoInputMap[ov.videoPath || inputVideo] || 0;
        const speed = ov.speed || 1.0;
        const ovDur = Math.max(0.1, (ov.end - ov.start) / speed);
        const ovStart = Math.max(0, Number(ov.timelineStart) || 0);
        const ovEnd = ovStart + ovDur;
        const ovScale = (ov.scale || 100) / 100;
        const ovScaleX = ov.scaleX !== undefined ? Number(ov.scaleX) : 1;
        const ovScaleY = ov.scaleY !== undefined ? Number(ov.scaleY) : 1;
        const ovPosX = (ov.posX || 0) / 100;
        const ovPosY = (ov.posY || 0) / 100;
        const ovLabel = `ov_v${oIdx}`;
        const outLabel = `ov_comp${oIdx}`;

        const ovBw = Math.max(0, Math.round((ov.borderWidth || 0) * 1.5));
        const ovBorderCol = (ov.borderColor || '#FFFFFF').replace('#', '0x');
        const ovIsImg = ov.clipType === 'image' || isImageFile(ov.videoPath || inputVideo);
        let ovFilters = ovIsImg
          ? `trim=duration=${ovDur.toFixed(3)},setpts=PTS-STARTPTS,fps=30`
          : `trim=start=${ov.start}:end=${ov.end},setpts=PTS-STARTPTS`;
        if (!ovIsImg && speed !== 1.0) ovFilters += `,setpts=(1/${speed})*PTS`;
        ovFilters += `,scale=w='if(gt(a,${refW}/${refH}),max(8,round(${refW}*${ovScale}/2)*2),-2)':h='if(gt(a,${refW}/${refH}),-2,max(8,round(${refH}*${ovScale}/2)*2))':flags=lanczos`;
        if (ovScaleX !== 1 || ovScaleY !== 1) {
          ovFilters += `,scale=w='max(8,round(iw*${ovScaleX}/2)*2)':h='max(8,round(ih*${ovScaleY}/2)*2)':flags=lanczos`;
        }
        if (ovBw > 0) {
          ovFilters += `,pad=iw+${ovBw * 2}:ih+${ovBw * 2}:${ovBw}:${ovBw}:${ovBorderCol}`;
        }
        const ovAnimIn = ov.animIn || 'none';
        const ovAnimOut = ov.animOut || 'none';
        const ovMaxSide = (ovAnimIn !== 'none' && ovAnimOut !== 'none') ? ovDur / 2 : ovDur;
        const ovAnimDur = Math.max(0.05, Math.min(ovMaxSide, ov.animDuration ?? 0.4));
        if (ovAnimIn !== 'none' || ovAnimOut !== 'none') {
          ovFilters += `,format=rgba`;
          if (ovAnimIn !== 'none') ovFilters += `,fade=t=in:st=0:d=${ovAnimDur.toFixed(3)}:alpha=1`;
          if (ovAnimOut !== 'none') ovFilters += `,fade=t=out:st=${Math.max(0, ovDur - ovAnimDur).toFixed(3)}:d=${ovAnimDur.toFixed(3)}:alpha=1`;
        }
        ovFilters += `,setsar=1,setpts=PTS+${ovStart.toFixed(3)}/TB`;

        filterParts.push(`[${vSrc}:v]${ovFilters}[${ovLabel}]`);
        const xExpr = ov.keyframes?.posX?.length > 0
          ? `(W-w)/2+(${buildFfmpegPiecewiseExpr(ov.keyframes.posX, ov.posX || 0, 0.01, ovStart)})*W`
          : `(W-w)/2+(${ovPosX}*W)`;
        const yExpr = ov.keyframes?.posY?.length > 0
          ? `(H-h)/2+(${buildFfmpegPiecewiseExpr(ov.keyframes.posY, ov.posY || 0, 0.01, ovStart)})*H`
          : `(H-h)/2+(${ovPosY}*H)`;
        filterParts.push(
          `[${baseVideoTarget}][${ovLabel}]overlay=x='${xExpr}':y='${yExpr}':enable='between(t,${ovStart.toFixed(3)},${ovEnd.toFixed(3)})':eof_action=pass[${outLabel}]`
        );
        baseVideoTarget = outLabel;
      });
    }

    // Global video filters
    const postVFilters = [];
    const hasPerClipEnhance = activeClips.some(c => c.enhancement && c.enhancement !== 'none');

    if (!hasPerClipEnhance) {
      if (enhancement === 'whatsapp_turbo') {
        postVFilters.push('hqdn3d=2.0:1.5:3.0:2.5');
        postVFilters.push('unsharp=5:5:1.2:5:5:0.0');
        postVFilters.push('eq=contrast=1.06:brightness=0.02:saturation=1.08');
      } else if (enhancement === 'sharpen') {
        postVFilters.push('unsharp=5:5:1.3:5:5:0.0');
      } else if (enhancement === 'denoise') {
        postVFilters.push('hqdn3d=3.0:2.5:4.0:3.5');
      } else if (enhancement === 'super_1080p') {
        postVFilters.push('scale=1920:1080:flags=lanczos');
        postVFilters.push('unsharp=5:5:0.9:5:5:0.0');
      }
    }

    if (!verticalAspect && targetAspect === 'original') {
      if (resolution === '1080p' && enhancement !== 'super_1080p') {
        postVFilters.push('scale=-2:1080:flags=lanczos');
      } else if (resolution === '720p') {
        postVFilters.push('scale=-2:720:flags=lanczos');
      } else if (resolution === '4k') {
        postVFilters.push('scale=-2:2160:flags=lanczos');
      }
    }

    if (transitions?.fadeIn > 0) {
      postVFilters.push(`fade=t=in:st=0:d=${transitions.fadeIn}`);
    }
    if (transitions?.fadeOut > 0 && effectiveDuration > transitions.fadeOut) {
      postVFilters.push(`fade=t=out:st=${effectiveDuration - transitions.fadeOut}:d=${transitions.fadeOut}`);
    }

    if (tempAssFile) {
      const escapedPath = tempAssFile.replace(/\\/g, '/').replace(/:/g, '\\:');
      postVFilters.push(`ass='${escapedPath}'`);
    }

    let currentVTarget = baseVideoTarget;
    if (postVFilters.length > 0) {
      filterParts.push(`[${currentVTarget}]${postVFilters.join(',')}[vfilt]`);
      currentVTarget = 'vfilt';
    }

    if (verticalAspect) {
      filterParts.push(`[${currentVTarget}]split=2[bgsrc][fgsrc]`);
      filterParts.push(`[bgsrc]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=25:5[bg]`);
      filterParts.push(`[fgsrc]scale=1080:1920:force_original_aspect_ratio=decrease[fg]`);
      filterParts.push(`[bg][fg]overlay=(W-w)/2:(H-h)/2[finalv]`);
      currentVTarget = 'finalv';
    }

    // Background Layer (Timeline Fundo clips OR legacy backgroundLayer)
    if (bgTimelineClips.length > 0) {
      const targetW = canvasW || 1920;
      const targetH = canvasH || 1080;
      filterParts.push(`color=c=black:s=${targetW}x${targetH}:d=${effectiveDuration}[bgBase]`);
      let curBg = 'bgBase';
      bgTimelineClips.forEach((bc, idx) => {
        const inIdx = bgTimelineInputIndices[idx];
        const bStart = Math.max(0, bc.timelineStart || 0);
        const bDur = Math.max(0.1, (bc.end - bc.start) / (bc.speed || 1.0));
        const bEnd = bStart + bDur;
        filterParts.push(`[${inIdx}:v]scale=${targetW}:${targetH}:force_original_aspect_ratio=increase,crop=${targetW}:${targetH}[bgTl${idx}]`);
        filterParts.push(`[${curBg}][bgTl${idx}]overlay=0:0:enable='between(t,${bStart.toFixed(3)},${bEnd.toFixed(3)})':shortest=1[bgMix${idx}]`);
        curBg = `bgMix${idx}`;
      });
      filterParts.push(`[${curBg}][${currentVTarget}]overlay=0:0:shortest=1[vWithBg]`);
      currentVTarget = 'vWithBg';
    } else if (bgInputIdx !== -1) {
      const targetW = canvasW || 1920;
      const targetH = canvasH || 1080;
      filterParts.push(`[${bgInputIdx}:v]scale=${targetW}:${targetH}:force_original_aspect_ratio=increase,crop=${targetW}:${targetH}[bgScaled]`);
      filterParts.push(`[bgScaled][${currentVTarget}]overlay=0:0:shortest=1[vWithBg]`);
      currentVTarget = 'vWithBg';
    }

    // Logo / Image Overlay (Timeline Logo clips OR legacy logoOverlay)
    if (logoTimelineClips.length > 0) {
      logoTimelineClips.forEach((lc, idx) => {
        const inIdx = logoTimelineInputIndices[idx];
        const lStart = Math.max(0, lc.timelineStart || 0);
        const lDur = Math.max(0.1, (lc.end - lc.start) / (lc.speed || 1.0));
        const lEnd = lStart + lDur;
        const scalePct = (lc.scale || 15) / 100;
        const opacityVal = (lc.opacity ?? 100) / 100;
        filterParts.push(`[${inIdx}:v]scale=w='max(8,round(${refW}*${scalePct}/2)*2)':h=-2:flags=lanczos,format=rgba,colorchannelmixer=aa=${opacityVal}[logoTl${idx}]`);
        let overlayPos = 'W-w-30:30';
        if (lc.posX !== undefined && lc.posY !== undefined) {
          overlayPos = `x='round(${lc.posX / 100}*W-w/2)':y='round(${lc.posY / 100}*H-h/2)'`;
        } else if (lc.position === 'top-left') overlayPos = '30:30';
        else if (lc.position === 'bottom-right') overlayPos = 'W-w-30:H-h-30';
        else if (lc.position === 'bottom-left') overlayPos = '30:H-h-30';
        else if (lc.position === 'center') overlayPos = '(W-w)/2:(H-h)/2';
        filterParts.push(`[${currentVTarget}][logoTl${idx}]overlay=${overlayPos}:enable='between(t,${lStart.toFixed(3)},${lEnd.toFixed(3)})':shortest=1[vWithLogo${idx}]`);
        currentVTarget = `vWithLogo${idx}`;
      });
    } else if (logoInputIdx !== -1) {
      const scalePct = (logoOverlay.scale || 15) / 100;
      const opacityVal = (logoOverlay.opacity || 100) / 100;
      filterParts.push(`[${logoInputIdx}:v]scale=w='max(8,round(${refW}*${scalePct}/2)*2)':h=-2:flags=lanczos,format=rgba,colorchannelmixer=aa=${opacityVal}[logoScaled]`);

      let overlayPos = 'W-w-30:30';
      if (logoOverlay.posX !== undefined && logoOverlay.posY !== undefined) {
        overlayPos = `x='round(${logoOverlay.posX / 100}*W-w/2)':y='round(${logoOverlay.posY / 100}*H-h/2)'`;
      } else if (logoOverlay.position === 'top-left') overlayPos = '30:30';
      else if (logoOverlay.position === 'bottom-right') overlayPos = 'W-w-30:H-h-30';
      else if (logoOverlay.position === 'bottom-left') overlayPos = '30:H-h-30';
      else if (logoOverlay.position === 'center') overlayPos = '(W-w)/2:(H-h)/2';

      filterParts.push(`[${currentVTarget}][logoScaled]overlay=${overlayPos}[vWithLogo]`);
      currentVTarget = 'vWithLogo';
    }

    // End-of-Video Outro Transition (applies to full composited video including logos & overlays)
    const outroEffect = transitions?.outroEffect || 'none';
    const outroDur = Math.max(0.2, Number(transitions?.outroDuration) || 1.5);
    if (outroEffect !== 'none' && effectiveDuration > outroDur) {
      const outroStart = Math.max(0, effectiveDuration - outroDur);
      let outroFilter = '';
      if (outroEffect === 'fade_white') {
        outroFilter = `fade=t=out:st=${outroStart.toFixed(3)}:d=${outroDur.toFixed(3)}:color=white`;
      } else if (outroEffect === 'vignette_close') {
        outroFilter = `vignette=angle='if(gte(t,${outroStart.toFixed(3)}),PI/5+(t-${outroStart.toFixed(3)})/${outroDur.toFixed(3)}*PI/2,0)':eval=frame,fade=t=out:st=${outroStart.toFixed(3)}:d=${outroDur.toFixed(3)}:color=black`;
      } else if (outroEffect === 'zoom_out') {
        outroFilter = `fade=t=out:st=${outroStart.toFixed(3)}:d=${outroDur.toFixed(3)}:color=black`;
      } else {
        outroFilter = `fade=t=out:st=${outroStart.toFixed(3)}:d=${outroDur.toFixed(3)}:color=black`;
      }
      filterParts.push(`[${currentVTarget}]${outroFilter}[vOutro]`);
      currentVTarget = 'vOutro';
    }

    // Audio Pipeline
    const hasOriginalAudio = !muteOriginal && originalVolume > 0;
    let currentATarget = baseAudioTarget;

    const aFiltersList = [];
    if (originalVolume !== 1.0) aFiltersList.push(`volume=${originalVolume}`);
    if (audioFadeIn > 0) aFiltersList.push(`afade=t=in:st=0:d=${audioFadeIn}`);
    if (audioFadeOut > 0 && effectiveDuration > audioFadeOut) {
      aFiltersList.push(`afade=t=out:st=${effectiveDuration - audioFadeOut}:d=${audioFadeOut}`);
    }

    if (aFiltersList.length > 0) {
      filterParts.push(`[${currentATarget}]${aFiltersList.join(',')}[aorig]`);
      currentATarget = 'aorig';
    }

    // Precompute Auto-Ducking expression (timeline time `t`) to apply ONLY to background music BEFORE mixing with speech
    const duckVal = Number(autoDucking) || 0;
    let duckExpr = '';
    if (duckVal > 0 && duckVal < 1 && !muteOriginal) {
      const speechTerms = [];
      let tCursor = 0;
      origActiveClipsForDucking.forEach((c) => {
        const sDur = (c.end - c.start) / (c.speed || 1.0);
        const cStart = c.timelineStart !== undefined ? c.timelineStart : tCursor;
        const cEnd = cStart + sDur;
        tCursor = cEnd;
        const isImg = isImageFile(c.videoPath || inputVideo);
        const hasSp = !isImg && !mutedTrackIds.has(c.trackId) && !c.muted && !c.audioExtracted;
        if (hasSp) {
          speechTerms.push(`between(t,${cStart.toFixed(2)},${cEnd.toFixed(2)})`);
        }
      });
      if (speechTerms.length > 0) {
        duckExpr = `if(gt(${speechTerms.join('+')},0),${duckVal},1)`;
      }
    }

    // Independent Audio Clips Pipeline
    const audioClipLabels = [];
    activeAudioClips.forEach((ac, idx) => {
      const inIdx = audioClipInputIndices[idx];
      const aStart = Math.max(0, ac.start || 0);
      const aEnd = ac.end || ac.duration || 0;
      const aSpeed = Math.max(0.5, Math.min(2.0, ac.speed || 1.0));
      const aVol = ac.volume !== undefined ? ac.volume : 1.0;
      const aDelayMs = Math.max(0, Math.round((ac.timelineStart || 0) * 1000));
      const aDurOut = aEnd > aStart ? (aEnd - aStart) / aSpeed : 0;

      const chain = [
        'asetpts=PTS-STARTPTS',
        'aresample=48000:async=1',
        'aformat=sample_fmts=fltp:channel_layouts=stereo'
      ];
      if (Math.abs(aSpeed - 1.0) > 0.01) chain.push(`atempo=${aSpeed}`);
      if (ac.denoiseLevel && ac.denoiseLevel !== 'none') {
        const dn = buildDenoiseAudioFilter(ac.denoiseLevel);
        if (dn) chain.push(dn);
      }
      if (ac.keyframes?.volume?.length > 0) {
        const volExpr = buildFfmpegPiecewiseExpr(ac.keyframes.volume, aVol);
        chain.push(`volume='${volExpr}':eval=frame`);
      } else if (aVol !== 1.0) {
        chain.push(`volume=${aVol}`);
      }
      if (ac.fadeIn > 0) chain.push(`afade=t=in:st=0:d=${ac.fadeIn}`);
      if (ac.fadeOut > 0 && aDurOut > ac.fadeOut) {
        chain.push(`afade=t=out:st=${(aDurOut - ac.fadeOut).toFixed(3)}:d=${ac.fadeOut}`);
      }
      if (aDelayMs > 0) chain.push(`adelay=${aDelayMs}|${aDelayMs}`);
      if (duckExpr) chain.push(`volume='${duckExpr}':eval=frame`);

      const lbl = `[aclip${idx}]`;
      filterParts.push(`[${inIdx}:a]${chain.join(',')}${lbl}`);
      audioClipLabels.push(lbl);
    });

    if (audioClipLabels.length > 0) {
      if (hasOriginalAudio) {
        filterParts.push(`[${currentATarget}]${audioClipLabels.join('')}amix=inputs=${1 + audioClipLabels.length}:duration=first:normalize=0[finala]`);
        currentATarget = 'finala';
      } else if (audioClipLabels.length === 1) {
        filterParts.push(`${audioClipLabels[0]}anull[finala]`);
        currentATarget = 'finala';
      } else {
        filterParts.push(`${audioClipLabels.join('')}amix=inputs=${audioClipLabels.length}:duration=longest:normalize=0[finala]`);
        currentATarget = 'finala';
      }
    } else if (audioInputIdx !== -1 && hasOriginalAudio) {
      const duckPart = duckExpr ? `,volume='${duckExpr}':eval=frame` : '';
      filterParts.push(`[${audioInputIdx}:a]volume=${audioVolume}${duckPart}[abgm]`);
      filterParts.push(`[${currentATarget}][abgm]amix=inputs=2:duration=first[finala]`);
      currentATarget = 'finala';
    } else if (audioInputIdx !== -1 && !hasOriginalAudio) {
      const duckPart = duckExpr ? `,volume='${duckExpr}':eval=frame` : '';
      filterParts.push(`[${audioInputIdx}:a]volume=${audioVolume}${duckPart}[finala]`);
      currentATarget = 'finala';
    }

    const fmt = String(outputFormat || 'mp4').toLowerCase();
    const isAudioOnly = ['mp3', 'wav', 'ogg', 'm4a'].includes(fmt);
    if (!isAudioOnly) {
      const segNorm = _isSegmentRender ? ',fps=30,format=yuv420p' : '';
      filterParts.push(`[${currentVTarget}]scale=trunc(iw/2)*2:trunc(ih/2)*2${segNorm}[vEvenOut]`);
      currentVTarget = 'vEvenOut';
    }

    const tempFilterFile = path.join(path.dirname(outputVideo), `filter_${Date.now()}.txt`);
    fs.writeFileSync(tempFilterFile, filterParts.join(';'), 'utf-8');
    if (hw.ffmpegThreads) {
      args.push('-filter_complex_threads', String(hw.ffmpegThreads));
    }
    args.push('-/filter_complex', tempFilterFile);
    const hasAnyAudioOut = hasOriginalAudio || audioInputIdx !== -1 || audioClipLabels.length > 0;

    if (isAudioOnly) {
      if (!hasAnyAudioOut) {
        return reject(new Error('O projeto não possui nenhuma faixa de áudio para exportar em formato de áudio.'));
      }
      args.push('-map', `[${currentATarget}]`, '-vn');
      if (fmt === 'mp3') {
        args.push('-c:a', 'libmp3lame', '-b:a', '320k');
      } else if (fmt === 'wav') {
        args.push('-c:a', 'pcm_s16le');
      } else if (fmt === 'ogg') {
        args.push('-c:a', 'libvorbis', '-q:a', '6');
      } else if (fmt === 'm4a') {
        args.push('-c:a', 'aac', '-b:a', '256k');
      }
    } else {
      args.push('-map', `[${currentVTarget}]`);

      if (hasAnyAudioOut) {
        args.push('-map', `[${currentATarget}]`);
        if (fmt === 'webm') {
          args.push('-c:a', 'libopus', '-b:a', '192k');
        } else {
          args.push('-c:a', 'aac', '-b:a', '192k');
        }
      } else {
        args.push('-an');
      }

      if (fmt === 'webm') {
        args.push('-c:v', 'libvpx-vp9', '-crf', '30', '-b:v', '0', '-deadline', 'realtime', '-cpu-used', '4', '-pix_fmt', 'yuv420p');
      } else if (useNvenc && hw.isHardwareAccelerated) {
        if (hw.encoderType === 'nvenc') {
          args.push('-c:v', 'h264_nvenc', '-preset', 'p4', '-cq', '21', '-b:v', '0', '-pix_fmt', 'yuv420p');
        } else if (hw.encoderType === 'qsv') {
          args.push('-c:v', 'h264_qsv', '-global_quality', '22', '-preset', 'medium', '-pix_fmt', 'nv12');
        } else if (hw.encoderType === 'amf') {
          args.push('-c:v', 'h264_amf', '-quality', 'speed', '-rc', 'cqp', '-qp_i', '22', '-qp_p', '22', '-pix_fmt', 'yuv420p');
        } else {
          args.push('-c:v', 'libx264', '-preset', 'fast', '-crf', '21', '-pix_fmt', 'yuv420p');
        }
      } else {
        args.push('-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p');
      }
    }

    args.push('-t', String(effectiveDuration));
    if (_isSegmentRender) {
      args.push('-video_track_timescale', '90000');
    }
    if (fmt === 'mp4' || fmt === 'mov' || fmt === 'm4a') {
      args.push('-movflags', '+faststart');
    }
    args.push(outputVideo);

    const cleanupTempFiles = () => {
      if (tempAssFile && fs.existsSync(tempAssFile)) {
        try { fs.unlinkSync(tempAssFile); } catch {}
      }
      if (tempFilterFile && fs.existsSync(tempFilterFile)) {
        try { fs.unlinkSync(tempFilterFile); } catch {}
      }
      tempSegmentFiles.forEach(f => {
        if (f && fs.existsSync(f)) {
          try { fs.unlinkSync(f); } catch {}
        }
      });
    };

    let ffmpegProc;
    try {
      ffmpegProc = spawn(getFFmpegPath(), args);
    } catch (spawnErr) {
      cleanupTempFiles();
      return reject(spawnErr);
    }

    ffmpegProc.on('error', (procErr) => {
      cleanupTempFiles();
      reject(procErr);
    });

    let stderr = '';
    const timeRegex = /time=(\d{2}):(\d{2}):(\d{2}\.\d{2})/;

    ffmpegProc.stderr.on('data', data => {
      const chunk = data.toString();
      stderr += chunk;

      const match = chunk.match(timeRegex);
      if (match && effectiveDuration > 0) {
        const hours = parseFloat(match[1]);
        const mins = parseFloat(match[2]);
        const secs = parseFloat(match[3]);
        const currentTime = hours * 3600 + mins * 60 + secs;
        const percent = Math.min(99, Math.round((currentTime / effectiveDuration) * 100));
        progressMapper({ percent, currentTime, totalDuration: effectiveDuration });
      }
    });

    ffmpegProc.on('close', code => {
      cleanupTempFiles();

      if (code === 0) {
        onProgress({ percent: 100, currentTime: effectiveDuration, totalDuration: effectiveDuration });
        resolve({ success: true, outputPath: outputVideo });
      } else {
        reject(new Error(`Renderização FFmpeg falhou (${code}): ${stderr}`));
      }
    });

    ffmpegProc.on('error', err => {
      if (tempAssFile && fs.existsSync(tempAssFile)) {
        try { fs.unlinkSync(tempAssFile); } catch {}
      }
      reject(err);
    });
  });
}

export function generateQuickPreview({ inputVideo, startTime = 0, enhancement = 'whatsapp_turbo', outputVideo }) {
  return new Promise(async (resolve, reject) => {
    const hw = await detectHardwareCapabilities();
    const args = ['-y', '-ss', String(startTime), '-i', inputVideo, '-t', '3'];

    const filters = [];
    if (enhancement === 'cas_rtx') {
      filters.push('cas=strength=0.85,unsharp=5:5:0.7:5:5:0.0');
    } else if (enhancement === 'whatsapp_turbo') {
      filters.push('hqdn3d=2.0:1.5:3.0:2.5,cas=strength=0.7,unsharp=5:5:0.8:5:5:0.0,eq=contrast=1.06:brightness=0.02:saturation=1.08,scale=1920:1080:flags=lanczos');
    } else if (enhancement === 'super_1080p') {
      filters.push('scale=1920:1080:flags=lanczos,cas=strength=0.8,unsharp=5:5:0.7:5:5:0.0');
    } else if (enhancement === 'sharpen') {
      filters.push('cas=strength=0.75,unsharp=5:5:1.1:5:5:0.0');
    } else if (enhancement === 'denoise') {
      filters.push('hqdn3d=3.0:2.5:4.0:3.5');
    }

    if (filters.length > 0) {
      args.push('-vf', filters.join(','));
    }

    if (hw.encoderType === 'nvenc') {
      args.push('-c:v', 'h264_nvenc', '-preset', 'p2', '-pix_fmt', 'yuv420p');
    } else if (hw.encoderType === 'qsv') {
      args.push('-c:v', 'h264_qsv', '-preset', 'veryfast', '-pix_fmt', 'nv12');
    } else if (hw.encoderType === 'amf') {
      args.push('-c:v', 'h264_amf', '-quality', 'speed', '-pix_fmt', 'yuv420p');
    } else {
      args.push('-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p');
    }

    args.push('-c:a', 'aac', '-movflags', '+faststart', outputVideo);

    const proc = spawn(getFFmpegPath(), args);
    let stderr = '';
    proc.stderr.on('data', d => { stderr += d.toString(); });
    proc.on('close', code => {
      if (code === 0) resolve({ success: true, outputVideo });
      else reject(new Error(`Erro ao gerar prévia (${code}): ${stderr}`));
    });
    proc.on('error', reject);
  });
}

export function getRealEsrganPath() {
  const candidates = [
    process.resourcesPath ? path.join(process.resourcesPath, 'bin', 'realesrgan', 'realesrgan-ncnn-vulkan.exe') : '',
    path.join(process.cwd(), 'bin', 'realesrgan', 'realesrgan-ncnn-vulkan.exe'),
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).size > 1000) return c;
  }
  return null;
}

function runProcess(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, opts);
    let stderr = '';
    proc.stderr?.on('data', d => {
      stderr += d.toString();
      if (opts.onStderr) opts.onStderr(d.toString());
    });
    proc.on('close', code => {
      if (code === 0) resolve({ stderr });
      else reject(new Error(`${path.basename(cmd)} falhou (${code}): ${stderr.slice(-500)}`));
    });
    proc.on('error', reject);
  });
}

export async function enhanceMediaWithAI({
  inputPath,
  outputPath,
  isImage = false,
  start = 0,
  end = 0,
  scale = 2,
  model = null,
  onProgress = () => {}
}) {
  const exePath = getRealEsrganPath();
  if (!exePath) {
    throw new Error('Motor de IA Real-ESRGAN não encontrado em bin/realesrgan/realesrgan-ncnn-vulkan.exe');
  }
  const exeDir = path.dirname(exePath);
  const modelsDir = path.join(exeDir, 'models');
  const hw = await detectHardwareCapabilities();
  const gpuArgs = hw.encoderType === 'nvenc' ? ['-g', '1'] : [];
  const chosenModel = model || 'realesrgan-x4plus';
  // realesrgan-x4plus only has native 4x weights; passing -s 2 causes scrambled 2x2 tiles in ncnn-vulkan
  const nativeScale = chosenModel.startsWith('realesrgan-x4plus') ? 4 : scale;

  if (isImage) {
    onProgress({ percent: 25, message: 'Restaurando imagem com IA (Real-ESRGAN)...' });
    const rawOut = nativeScale !== scale ? `${outputPath}.raw4x.png` : outputPath;
    const args = ['-i', inputPath, '-o', rawOut, '-m', modelsDir, '-n', chosenModel, '-s', String(nativeScale), ...gpuArgs];
    try {
      await runProcess(exePath, args, { cwd: exeDir });
    } catch (e) {
      if (gpuArgs.length > 0) {
        await runProcess(exePath, ['-i', inputPath, '-o', rawOut, '-m', modelsDir, '-n', chosenModel, '-s', String(nativeScale)], { cwd: exeDir });
      } else {
        throw e;
      }
    }
    if (rawOut !== outputPath) {
      await runProcess(getFFmpegPath(), [
        '-y', '-i', rawOut,
        '-vf', `scale=w='min(2160,round(iw/2)*2)':h=-2:flags=lanczos`,
        outputPath
      ]);
      try { fs.unlinkSync(rawOut); } catch {}
    }
    onProgress({ percent: 100, message: 'Imagem restaurada com IA!' });
    return { outputPath };
  }

  // Video clip AI restoration: extract frames -> AI upscale -> re-encode with original audio
  const info = await probeMedia(inputPath);
  const fps = info.fps > 0 ? info.fps : 30;
  const clipStart = Math.max(0, Number(start) || 0);
  const clipDur = end > clipStart ? (end - clipStart) : Math.max(0.1, info.duration - clipStart);

  const tempDir = path.join(path.dirname(outputPath), `ai_tmp_${Date.now()}`);
  const inDir = path.join(tempDir, 'in');
  const outDir = path.join(tempDir, 'out');
  fs.mkdirSync(inDir, { recursive: true });
  fs.mkdirSync(outDir, { recursive: true });

  try {
    onProgress({ percent: 10, message: 'Extraindo quadros do trecho...' });
    await runProcess(getFFmpegPath(), [
      '-y', '-ss', String(clipStart), '-t', String(clipDur),
      '-i', inputPath, '-q:v', '2', path.join(inDir, 'frame_%06d.png')
    ]);

    const totalFrames = fs.readdirSync(inDir).filter(f => f.endsWith('.png')).length;
    if (totalFrames === 0) throw new Error('Nenhum quadro extraído do trecho.');

    onProgress({ percent: 20, message: `Processando ${totalFrames} quadros com IA (${hw.gpuName || 'GPU'})...` });
    const aiArgs = ['-i', inDir, '-o', outDir, '-m', modelsDir, '-n', chosenModel, '-s', String(nativeScale), '-f', 'png', ...gpuArgs];
    const pollTimer = setInterval(() => {
      try {
        const done = fs.readdirSync(outDir).filter(f => f.endsWith('.png')).length;
        const pct = Math.min(84, 20 + Math.round((done / totalFrames) * 64));
        onProgress({ percent: pct, message: `IA restaurando quadros (${done}/${totalFrames})...` });
      } catch {}
    }, 600);

    try {
      await runProcess(exePath, aiArgs, { cwd: exeDir });
    } catch (e) {
      if (gpuArgs.length > 0) {
        await runProcess(exePath, ['-i', inDir, '-o', outDir, '-m', modelsDir, '-n', chosenModel, '-s', String(nativeScale), '-f', 'png'], { cwd: exeDir });
      } else {
        throw e;
      }
    } finally {
      clearInterval(pollTimer);
    }

    onProgress({ percent: 88, message: 'Codificando vídeo restaurado em alta definição...' });
    const encArgs = [
      '-y', '-framerate', String(fps),
      '-i', path.join(outDir, 'frame_%06d.png')
    ];
    if (info.hasAudio) {
      encArgs.push('-ss', String(clipStart), '-t', String(clipDur), '-i', inputPath, '-map', '0:v:0', '-map', '1:a:0');
    } else {
      encArgs.push('-map', '0:v:0');
    }
    // Downscale 4x AI output cleanly to max 1920px wide/tall with even dimensions for H.264
    encArgs.push('-vf', `scale=w='if(gt(iw,ih),min(1920,round(iw/2)*2),-2)':h='if(gt(iw,ih),-2,min(1920,round(ih/2)*2))':flags=lanczos`);
    if (hw.encoderType === 'nvenc') {
      encArgs.push('-c:v', 'h264_nvenc', '-preset', 'p4', '-cq', '18');
    } else {
      encArgs.push('-c:v', 'libx264', '-preset', 'medium', '-crf', '17');
    }
    encArgs.push('-pix_fmt', 'yuv420p');
    if (info.hasAudio) encArgs.push('-c:a', 'aac', '-b:a', '192k');
    encArgs.push('-movflags', '+faststart', outputPath);

    await runProcess(getFFmpegPath(), encArgs);
    onProgress({ percent: 100, message: 'Trecho restaurado com IA!' });
    return { outputPath, duration: clipDur };
  } finally {
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
  }
}

// ============================================================
// MAGIC ERASER / OBJECT & TEXT REMOVAL (delogo / removelogo / blur)
// ============================================================

const CRC32_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32Buf(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32Buf(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function clampEraseBox(region, width, height) {
  const wTotal = Math.max(16, Math.round(width));
  const hTotal = Math.max(16, Math.round(height));
  let x = Math.round((Number(region.x) || 0) * wTotal);
  let y = Math.round((Number(region.y) || 0) * hTotal);
  let w = Math.round((Number(region.w) || 0.1) * wTotal);
  let h = Math.round((Number(region.h) || 0.1) * hTotal);

  x = Math.max(1, Math.min(wTotal - 6, x));
  y = Math.max(1, Math.min(hTotal - 6, y));
  w = Math.max(4, Math.min(wTotal - 1 - x, w));
  h = Math.max(4, Math.min(hTotal - 1 - y, h));
  return { x, y, w, h };
}

function writeEraseMaskPng(width, height, regions, outPath) {
  const W = Math.max(16, Math.round(width));
  const H = Math.max(16, Math.round(height));
  const stride = W + 1;
  const raw = Buffer.alloc(stride * H, 0);

  for (const r of regions) {
    const { x, y, w, h } = clampEraseBox(r, W, H);
    const shape = r.shape || 'rect';
    const cx = x + w / 2;
    const cy = y + h / 2;
    const rx = Math.max(1, w / 2);
    const ry = Math.max(1, h / 2);
    const cornerR = Math.min(rx, ry) * 0.35;

    const xEnd = Math.min(W - 2, x + w);
    const yEnd = Math.min(H - 2, y + h);
    for (let py = Math.max(1, y); py <= yEnd; py++) {
      const rowOff = py * stride + 1;
      for (let px = Math.max(1, x); px <= xEnd; px++) {
        let inside = true;
        if (shape === 'ellipse') {
          const dx = (px - cx) / rx;
          const dy = (py - cy) / ry;
          inside = (dx * dx + dy * dy) <= 1.0;
        } else if (shape === 'roundrect') {
          const ax = Math.max(0, Math.abs(px - cx) - (rx - cornerR));
          const ay = Math.max(0, Math.abs(py - cy) - (ry - cornerR));
          inside = (ax * ax + ay * ay) <= (cornerR * cornerR);
        }
        if (inside) {
          raw[rowOff + px] = 255;
        }
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8;
  ihdr[9] = 0;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 6 });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const png = Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
  fs.writeFileSync(outPath, png);
}

export function buildClipEraseFilterChain(regions, width, height, tmpDir, tempFilesToClean, prefix = 'er') {
  const valid = (regions || []).filter(r => r && Number(r.w) > 0 && Number(r.h) > 0);
  if (valid.length === 0) return null;

  const buildSteps = (inLabel, outLabel) => {
    const steps = [];
    let cur = inLabel;

    const getEnableExpr = (r) => {
      if (r.startTime !== null && r.startTime !== undefined && r.endTime !== null && r.endTime !== undefined) {
        const s = Math.max(0, Number(r.startTime)).toFixed(3);
        const e = Math.max(Number(s) + 0.01, Number(r.endTime)).toFixed(3);
        return `between(t\\,${s}\\,${e})`;
      }
      return null;
    };

    valid.forEach((r, i) => {
      const isLast = i === valid.length - 1;
      const next = isLast ? outLabel : `${prefix}_s${i}`;
      const { x, y, w, h } = clampEraseBox(r, width, height);
      const enableExpr = getEnableExpr(r);
      const enableOpt = enableExpr ? `:enable='${enableExpr}'` : '';
      const mode = r.mode || 'inpaint';
      const shape = r.shape || 'rect';

      if (mode === 'blur') {
        const sigma = Math.max(6, Math.min(40, Number(r.strength || 18)));
        const b0 = `${prefix}_b0_${i}`;
        const b1 = `${prefix}_b1_${i}`;
        const b2 = `${prefix}_b2_${i}`;
        if (shape === 'ellipse' || shape === 'roundrect') {
          const maskPath = path.join(tmpDir, `_erase_mask_${prefix}_${i}_${Date.now()}.png`);
          writeEraseMaskPng(width, height, [r], maskPath);
          tempFilesToClean.push(maskPath);
          const escMask = maskPath.replace(/\\/g, '/').replace(/:/g, '\\:');
          const mLbl = `${prefix}_m_${i}`;
          const bBlur = `${prefix}_bbl_${i}`;
          const bAlpha = `${prefix}_bal_${i}`;
          steps.push(`[${cur}]split=2[${b0}][${b1}]`);
          steps.push(`[${b1}]crop=${w}:${h}:${x}:${y},gblur=sigma=${sigma}[${bBlur}]`);
          steps.push(`movie='${escMask}',crop=${w}:${h}:${x}:${y},format=gray[${mLbl}]`);
          steps.push(`[${bBlur}][${mLbl}]alphamerge[${bAlpha}]`);
          steps.push(`[${b0}][${bAlpha}]overlay=${x}:${y}${enableOpt}[${next}]`);
        } else {
          steps.push(`[${cur}]split=2[${b0}][${b1}]`);
          steps.push(`[${b1}]crop=${w}:${h}:${x}:${y},gblur=sigma=${sigma}[${b2}]`);
          steps.push(`[${b0}][${b2}]overlay=${x}:${y}${enableOpt}[${next}]`);
        }
      } else {
        if (shape === 'ellipse' || shape === 'roundrect') {
          const maskPath = path.join(tmpDir, `_erase_mask_${prefix}_${i}_${Date.now()}.png`);
          writeEraseMaskPng(width, height, [r], maskPath);
          tempFilesToClean.push(maskPath);
          const escMask = maskPath.replace(/\\/g, '/').replace(/:/g, '\\:');
          steps.push(`[${cur}]removelogo=filename='${escMask}'${enableOpt}[${next}]`);
        } else {
          steps.push(`[${cur}]delogo=x=${x}:y=${y}:w=${w}:h=${h}${enableOpt}[${next}]`);
        }
      }
      cur = next;
    });

    return steps;
  };

  return { buildSteps };
}

export function getLamaInpaintPaths() {
  const roots = [
    process.resourcesPath || null,
    path.resolve(__dirname, '..'),
    process.cwd()
  ].filter(Boolean);

  for (const r of roots) {
    const py = path.join(r, 'bin', 'vocal_ai', 'python.exe');
    const script = path.join(r, 'bin', 'vocal_ai', 'inpaint_lama.py');
    const model = path.join(r, 'models', 'lama_fp32.onnx');
    if (fs.existsSync(py) && fs.existsSync(script) && fs.existsSync(model)) {
      return { py, script, model };
    }
  }
  return null;
}

let lamaWorkerProc = null;
let lamaWorkerReady = false;
let lamaWorkerInitPromise = null;
let lamaWorkerQueue = Promise.resolve();

function ensureLamaWorker(lamaPaths) {
  if (lamaWorkerProc && !lamaWorkerProc.killed && lamaWorkerReady) {
    return Promise.resolve(lamaWorkerProc);
  }
  if (lamaWorkerInitPromise) {
    return lamaWorkerInitPromise;
  }
  lamaWorkerInitPromise = new Promise((resolve, reject) => {
    if (lamaWorkerProc && !lamaWorkerProc.killed) {
      try { lamaWorkerProc.kill(); } catch {}
    }
    lamaWorkerReady = false;
    const onnxThreads = String(cachedHwInfo?.optimalOnnxThreads || Math.max(2, Math.min(12, Math.floor((os.cpus()?.length || 8) * 0.45))));
    const proc = spawn(lamaPaths.py, [lamaPaths.script, 'worker', lamaPaths.model], {
      cwd: path.dirname(lamaPaths.script),
      env: { ...process.env, STUDIOCUT_ONNX_THREADS: onnxThreads }
    });
    lamaWorkerProc = proc;

    let initBuf = '';
    const initTimer = setTimeout(() => {
      lamaWorkerInitPromise = null;
      try { proc.kill(); } catch {}
      reject(new Error('Timeout ao inicializar IA LaMa'));
    }, 45000);

    const onInitData = (d) => {
      initBuf += d.toString();
      if (initBuf.includes('READY')) {
        clearTimeout(initTimer);
        proc.stdout.off('data', onInitData);
        lamaWorkerReady = true;
        lamaWorkerInitPromise = null;
        resolve(proc);
      }
    };
    proc.stdout.on('data', onInitData);
    proc.on('close', () => {
      clearTimeout(initTimer);
      lamaWorkerReady = false;
      lamaWorkerInitPromise = null;
      if (lamaWorkerProc === proc) lamaWorkerProc = null;
    });
    proc.on('error', (err) => {
      clearTimeout(initTimer);
      lamaWorkerReady = false;
      lamaWorkerInitPromise = null;
      reject(err);
    });
  });
  return lamaWorkerInitPromise;
}

export function warmupLamaWorker() {
  const lamaPaths = getLamaInpaintPaths();
  if (!lamaPaths) return Promise.resolve(false);
  return ensureLamaWorker(lamaPaths).then(() => true).catch(() => false);
}

function runLamaInpaintSingleFrame(lamaPaths, width, height, regions, inRawPath, outRawPath) {
  const job = async () => {
    const proc = await ensureLamaWorker(lamaPaths);
    return new Promise((resolve, reject) => {
      let buf = '';
      const onData = (d) => {
        buf += d.toString();
        const nl = buf.indexOf('\n');
        if (nl !== -1) {
          const line = buf.slice(0, nl).trim();
          proc.stdout.off('data', onData);
          if (line === 'OK') resolve();
          else reject(new Error(line || 'Falha no worker LaMa'));
        }
      };
      proc.stdout.on('data', onData);
      proc.stdin.write(JSON.stringify({ width, height, regions, inPath: inRawPath, outPath: outRawPath }) + '\n');
    });
  };
  lamaWorkerQueue = lamaWorkerQueue.then(job, job);
  return lamaWorkerQueue;
}

export async function eraseObjectPreviewFrame(inputPath, timeSec, regions, outputImagePath) {
  const info = await probeMedia(inputPath);
  const width = Math.max(16, Math.round((info?.width || 1920) / 2) * 2);
  const height = Math.max(16, Math.round((info?.height || 1080) / 2) * 2);
  const tempFiles = [];

  try {
    const inpaintRegs = (regions || []).filter(r => (r.mode || 'inpaint') === 'inpaint');
    const lamaPaths = inpaintRegs.length > 0 ? getLamaInpaintPaths() : null;
    const isImg = /\.(png|jpe?g|webp|bmp|gif)$/i.test(inputPath);

    if (lamaPaths) {
      const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const dir = path.dirname(outputImagePath);
      const rawIn = path.join(dir, `_lama_in_${stamp}.rgb`);
      const rawOut = path.join(dir, `_lama_out_${stamp}.rgb`);
      tempFiles.push(rawIn, rawOut);

      // 1. Extract exact raw RGB24 frame
      const extArgs = ['-y'];
      if (!isImg && Number(timeSec) > 0) {
        extArgs.push('-ss', String(Number(timeSec).toFixed(3)));
      }
      extArgs.push('-i', inputPath, '-vf', `scale=${width}:${height}`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', rawIn);
      await new Promise((resolve, reject) => {
        const p = spawn(getFFmpegPath(), extArgs);
        let err = '';
        p.stderr.on('data', d => { err += d.toString(); });
        p.on('close', code => code === 0 && fs.existsSync(rawIn) ? resolve() : reject(new Error(err.slice(-300))));
        p.on('error', reject);
      });

      // 2. Run neural LaMa Inpainting via persistent GPU/CPU worker
      await runLamaInpaintSingleFrame(lamaPaths, width, height, inpaintRegs, rawIn, rawOut);

      // 3. Encode back to JPEG (applying any delogo/blur regions if mixed)
      const nonAiRegs = (regions || []).filter(r => r.mode === 'blur' || r.mode === 'delogo');
      const encArgs = ['-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${width}x${height}`, '-i', rawOut];
      if (nonAiRegs.length > 0) {
        const chain = buildClipEraseFilterChain(nonAiRegs, width, height, dir, tempFiles, 'prevb');
        if (chain) {
          encArgs.push('-filter_complex', chain.buildSteps('0:v', 'vout').join(';'), '-map', '[vout]');
        }
      }
      encArgs.push('-frames:v', '1', '-q:v', '2', outputImagePath);
      await new Promise((resolve, reject) => {
        const p = spawn(getFFmpegPath(), encArgs);
        let err = '';
        p.stderr.on('data', d => { err += d.toString(); });
        p.on('close', code => code === 0 && fs.existsSync(outputImagePath) ? resolve() : reject(new Error(err.slice(-300))));
        p.on('error', reject);
      });
      return outputImagePath;
    }

    const chain = buildClipEraseFilterChain(regions, width, height, path.dirname(outputImagePath), tempFiles, 'prev');
    const args = ['-y'];
    if (!isImg && Number(timeSec) > 0) {
      args.push('-ss', String(Number(timeSec).toFixed(3)));
    }
    args.push('-i', inputPath);

    if (chain) {
      const steps = chain.buildSteps('0:v', 'vout');
      args.push('-filter_complex', steps.join(';'), '-map', '[vout]');
    }
    args.push('-frames:v', '1', '-q:v', '2', outputImagePath);

    await new Promise((resolve, reject) => {
      const proc = spawn(getFFmpegPath(), args);
      let stderr = '';
      proc.stderr.on('data', d => { stderr += d.toString(); });
      proc.on('close', code => {
        if (code === 0 && fs.existsSync(outputImagePath)) resolve(outputImagePath);
        else reject(new Error(stderr.slice(-300) || `Falha na prévia (${code})`));
      });
      proc.on('error', reject);
    });
    return outputImagePath;
  } finally {
    for (const f of tempFiles) {
      try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch {}
    }
  }
}

export async function eraseObjectFromVideo(inputPath, outputPath, regions, onProgress = () => {}, useNvenc = true, trimOpts = null) {
  const info = await probeMedia(inputPath);
  const width = Math.max(16, Math.round((info?.width || 1920) / 2) * 2);
  const height = Math.max(16, Math.round((info?.height || 1080) / 2) * 2);
  const srcDur = Number(info?.duration) || 1;
  const trimStart = trimOpts && Number(trimOpts.startSec) > 0 ? Number(trimOpts.startSec) : 0;
  const trimEnd = trimOpts && Number(trimOpts.endSec) > trimStart ? Math.min(srcDur, Number(trimOpts.endSec)) : srcDur;
  const totalDur = Math.max(0.1, trimEnd - trimStart);
  const hasTrim = trimStart > 0 || trimEnd < srcDur - 0.05;
  const hw = await detectHardwareCapabilities();
  const tempFiles = [];

  try {
    const inpaintRegs = (regions || []).filter(r => (r.mode || 'inpaint') === 'inpaint');
    const blurRegs = (regions || []).filter(r => r.mode === 'blur' || r.mode === 'delogo');
    const lamaPaths = inpaintRegs.length > 0 ? getLamaInpaintPaths() : null;

    if (lamaPaths) {
      // Parse FPS
      let fps = 30;
      if (info?.fps && String(info.fps).includes('/')) {
        const [num, den] = String(info.fps).split('/').map(Number);
        if (num > 0 && den > 0) fps = num / den;
      } else if (Number(info?.fps) > 0) {
        fps = Number(info.fps);
      }
      const totalFrames = Math.max(1, Math.round(totalDur * fps));
      const regJsonPath = path.join(path.dirname(outputPath), `_lama_regs_${Date.now()}.json`);
      tempFiles.push(regJsonPath);
      fs.writeFileSync(regJsonPath, JSON.stringify(inpaintRegs), 'utf8');

      onProgress({ percent: 2, message: 'Carregando IA Neural (LaMa Inpainting)...' });

      await new Promise((resolve, reject) => {
        const ffInArgs = ['-y'];
        if (hasTrim) {
          ffInArgs.push('-ss', String(trimStart.toFixed(3)), '-t', String(totalDur.toFixed(3)));
        }
        ffInArgs.push('-i', inputPath, '-vf', `scale=${width}:${height}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1');
        const ffIn = spawn(getFFmpegPath(), ffInArgs);

        const onnxThreads = String(hw?.optimalOnnxThreads || Math.max(2, Math.min(12, Math.floor((os.cpus()?.length || 8) * 0.45))));
        const pyProc = spawn(lamaPaths.py, [
          lamaPaths.script, 'stream', lamaPaths.model,
          String(width), String(height), String(fps.toFixed(4)), regJsonPath
        ], {
          cwd: path.dirname(lamaPaths.script),
          env: { ...process.env, STUDIOCUT_ONNX_THREADS: onnxThreads }
        });

        const ffOutArgs = [
          '-y',
          '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${width}x${height}`, '-r', String(fps.toFixed(4)), '-i', 'pipe:0'
        ];
        if (info?.hasAudio) {
          if (hasTrim) {
            ffOutArgs.push('-ss', String(trimStart.toFixed(3)), '-t', String(totalDur.toFixed(3)));
          }
          ffOutArgs.push('-i', inputPath, '-map', '0:v:0', '-map', '1:a:0', '-c:a', 'aac', '-b:a', '192k');
        } else {
          ffOutArgs.push('-map', '0:v:0', '-an');
        }
        if (blurRegs.length > 0) {
          const chain = buildClipEraseFilterChain(blurRegs, width, height, path.dirname(outputPath), tempFiles, 'bakeb');
          if (chain) {
            ffOutArgs.push('-filter_complex', chain.buildSteps('0:v', 'vout').join(';'), '-map', '[vout]');
          }
        }
        if (useNvenc && hw.isHardwareAccelerated && hw.encoderType === 'nvenc') {
          ffOutArgs.push('-c:v', 'h264_nvenc', '-preset', 'p4', '-cq', '20', '-b:v', '0', '-pix_fmt', 'yuv420p');
        } else {
          ffOutArgs.push('-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-pix_fmt', 'yuv420p');
        }
        ffOutArgs.push('-movflags', '+faststart', outputPath);

        const ffOut = spawn(getFFmpegPath(), ffOutArgs);

        ffIn.stdout.pipe(pyProc.stdin);
        pyProc.stdout.pipe(ffOut.stdin);

        let errLog = '';
        let settled = false;
        const failAll = (msg) => {
          if (settled) return;
          settled = true;
          try { ffIn.kill(); } catch {}
          try { pyProc.kill(); } catch {}
          try { ffOut.kill(); } catch {}
          reject(new Error(msg));
        };

        pyProc.stderr.on('data', d => {
          const txt = d.toString();
          const lines = txt.split(/\r?\n/);
          for (const ln of lines) {
            const m = ln.match(/PROGRESS\s+(\d+)/);
            if (m) {
              const fIdx = parseInt(m[1], 10);
              const pct = Math.min(99, Math.max(3, Math.round((fIdx / totalFrames) * 100)));
              onProgress({ percent: pct, message: `IA removendo objeto (${pct}% - frame ${fIdx}/${totalFrames})...` });
            } else if (ln.trim()) {
              errLog += ln + '\n';
            }
          }
        });
        pyProc.on('close', code => {
          if (code !== 0 && !settled) {
            failAll(errLog.slice(-400) || `IA LaMa encerrou com erro (${code})`);
          }
        });
        ffOut.stderr.on('data', d => { errLog += d.toString(); });

        ffOut.on('close', code => {
          if (settled) return;
          if (code === 0 && fs.existsSync(outputPath)) {
            settled = true;
            onProgress({ percent: 100, message: 'Remoção com IA concluída!' });
            resolve();
          } else {
            failAll(errLog.slice(-400) || `Falha na codificação pós-IA (${code})`);
          }
        });
        ffOut.on('error', (e) => failAll(e.message));
        pyProc.on('error', (e) => failAll(e.message));
        ffIn.on('error', (e) => failAll(e.message));
      });

      return { outputPath, duration: totalDur, width, height };
    }

    const chain = buildClipEraseFilterChain(regions, width, height, path.dirname(outputPath), tempFiles, 'bake');
    const args = ['-y', '-i', inputPath];

    if (chain) {
      const steps = chain.buildSteps('0:v', 'vout');
      args.push('-filter_complex', steps.join(';'), '-map', '[vout]');
    } else {
      args.push('-map', '0:v:0');
    }

    if (info?.hasAudio) {
      args.push('-map', '0:a:0', '-c:a', 'copy');
    } else {
      args.push('-an');
    }

    if (useNvenc && hw.isHardwareAccelerated) {
      if (hw.encoderType === 'nvenc') {
        args.push('-c:v', 'h264_nvenc', '-preset', 'p4', '-cq', '20', '-b:v', '0', '-pix_fmt', 'yuv420p');
      } else if (hw.encoderType === 'qsv') {
        args.push('-c:v', 'h264_qsv', '-global_quality', '21', '-preset', 'medium', '-pix_fmt', 'nv12');
      } else if (hw.encoderType === 'amf') {
        args.push('-c:v', 'h264_amf', '-quality', 'speed', '-rc', 'cqp', '-qp_i', '21', '-qp_p', '21', '-pix_fmt', 'yuv420p');
      } else {
        args.push('-c:v', 'libx264', '-preset', 'fast', '-crf', '20', '-pix_fmt', 'yuv420p');
      }
    } else {
      args.push('-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-pix_fmt', 'yuv420p');
    }

    args.push('-movflags', '+faststart', outputPath);

    await new Promise((resolve, reject) => {
      const proc = spawn(getFFmpegPath(), args);
      let stderr = '';
      const timeRegex = /time=(\d{2}):(\d{2}):(\d{2}\.\d{2})/;
      proc.stderr.on('data', d => {
        const chunk = d.toString();
        stderr += chunk;
        const m = chunk.match(timeRegex);
        if (m && totalDur > 0) {
          const secs = parseInt(m[1]) * 3600 + parseInt(m[2]) * 60 + parseFloat(m[3]);
          const pct = Math.min(99, Math.round((secs / totalDur) * 100));
          onProgress({ percent: pct, message: `Removendo objeto do vídeo (${pct}%)...` });
        }
      });
      proc.on('close', code => {
        if (code === 0 && fs.existsSync(outputPath)) {
          onProgress({ percent: 100, message: 'Remoção concluída!' });
          resolve(outputPath);
        } else {
          reject(new Error(stderr.slice(-400) || `Falha na remoção (${code})`));
        }
      });
      proc.on('error', reject);
    });

    return { outputPath, duration: totalDur, width, height };
  } finally {
    for (const f of tempFiles) {
      try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch {}
    }
  }
}
