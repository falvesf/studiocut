import express from 'express';
import cors from 'cors';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import os from 'os';
import crypto from 'crypto';
import zlib from 'zlib';
import { exec, spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { GoogleDriveManager } from './googleDriveSync.js';
import {
  probeMedia,
  transcribeWhisper,
  detectSilences,
  executeRender,
  generateSrtContent,
  generateQuickPreview,
  extractAudio,
  transcodeToWebCompatible,
  detectHardwareCapabilities,
  enhanceMediaWithAI,
  getRealEsrganPath,
  removeVocalsFromMedia,
  denoiseAudioFromMedia,
  getFFmpegPath,
  eraseObjectPreviewFrame,
  eraseObjectFromVideo,
  warmupLamaWorker,
  loadOrCalibrateHardwareProfile
} from './ffmpegHelper.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

function getDefaultUserDataDir() {
  if (process.env.STUDIOCUT_DATA_DIR) {
    return path.resolve(process.env.STUDIOCUT_DATA_DIR);
  }
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(localAppData, 'StudioCut');
  }
  return path.join(os.homedir(), '.local', 'share', 'StudioCut');
}

const DEFAULT_DATA_DIR = getDefaultUserDataDir();
if (!fs.existsSync(DEFAULT_DATA_DIR)) fs.mkdirSync(DEFAULT_DATA_DIR, { recursive: true });
const WORKSPACE_CONFIG_FILE = path.join(DEFAULT_DATA_DIR, 'workspace_config.json');
const MODELS_DIR = path.join(DEFAULT_DATA_DIR, 'models');

let USER_DATA_DIR = DEFAULT_DATA_DIR;
let UPLOADS_DIR = path.join(USER_DATA_DIR, 'uploads');
let ELEMENTS_DIR = path.join(USER_DATA_DIR, 'elements');
let OUTPUT_DIR = path.join(USER_DATA_DIR, 'output');
let PROJECTS_DIR = path.join(USER_DATA_DIR, 'projects');
let THUMBS_DIR = path.join(USER_DATA_DIR, 'thumbs');
let PROBE_CACHE_FILE = path.join(USER_DATA_DIR, 'probe_cache.json');
let MEDIA_INDEX_FILE = path.join(UPLOADS_DIR, '_media_index.json');
let AUTOSAVE_FILE = path.join(PROJECTS_DIR, '_autosave_temp.json');
let probeCache = {};

function loadProbeCacheFromDisk() {
  try {
    if (fs.existsSync(PROBE_CACHE_FILE)) {
      probeCache = JSON.parse(fs.readFileSync(PROBE_CACHE_FILE, 'utf-8')) || {};
    } else {
      probeCache = {};
    }
  } catch {
    probeCache = {};
  }
}

function applyWorkspaceDir(targetDir) {
  const resolved = targetDir ? path.resolve(targetDir) : DEFAULT_DATA_DIR;
  USER_DATA_DIR = resolved;
  UPLOADS_DIR = path.join(USER_DATA_DIR, 'uploads');
  ELEMENTS_DIR = path.join(USER_DATA_DIR, 'elements');
  OUTPUT_DIR = path.join(USER_DATA_DIR, 'output');
  PROJECTS_DIR = path.join(USER_DATA_DIR, 'projects');
  THUMBS_DIR = path.join(USER_DATA_DIR, 'thumbs');
  PROBE_CACHE_FILE = path.join(USER_DATA_DIR, 'probe_cache.json');
  MEDIA_INDEX_FILE = path.join(UPLOADS_DIR, '_media_index.json');
  AUTOSAVE_FILE = path.join(PROJECTS_DIR, '_autosave_temp.json');
  [USER_DATA_DIR, UPLOADS_DIR, ELEMENTS_DIR, OUTPUT_DIR, MODELS_DIR, PROJECTS_DIR, THUMBS_DIR].forEach(dir => {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  });
  loadProbeCacheFromDisk();
}

let initialWorkspaceDir = DEFAULT_DATA_DIR;
try {
  if (fs.existsSync(WORKSPACE_CONFIG_FILE)) {
    const cfg = JSON.parse(fs.readFileSync(WORKSPACE_CONFIG_FILE, 'utf8'));
    if (cfg?.workspaceDir && typeof cfg.workspaceDir === 'string') {
      initialWorkspaceDir = path.resolve(cfg.workspaceDir);
    }
  }
} catch {}
const googleDrive = new GoogleDriveManager(DEFAULT_DATA_DIR);
const startupGoogleAccount = googleDrive.getActiveAccount();
if (startupGoogleAccount?.workspaceDir) {
  initialWorkspaceDir = path.resolve(startupGoogleAccount.workspaceDir);
}
applyWorkspaceDir(initialWorkspaceDir);

const getSyncDirs = () => ({
  projectsDir: PROJECTS_DIR,
  uploadsDir: UPLOADS_DIR,
  elementsDir: ELEMENTS_DIR,
});

const RESOURCES_WHISPER_MODEL = process.resourcesPath
  ? path.join(process.resourcesPath, 'models', 'ggml-base.bin')
  : null;
const LEGACY_WHISPER_MODEL = path.join(ROOT_DIR, 'models', 'ggml-base.bin');
const APPDATA_WHISPER_MODEL = path.join(MODELS_DIR, 'ggml-base.bin');
const WHISPER_MODEL = fs.existsSync(APPDATA_WHISPER_MODEL)
  ? APPDATA_WHISPER_MODEL
  : (RESOURCES_WHISPER_MODEL && fs.existsSync(RESOURCES_WHISPER_MODEL)
    ? RESOURCES_WHISPER_MODEL
    : (fs.existsSync(LEGACY_WHISPER_MODEL) ? LEGACY_WHISPER_MODEL : APPDATA_WHISPER_MODEL));

const pendingThumbs = new Map();
const pendingWaveforms = new Map();
console.log(`[StudioCut] Diretório de dados do usuário: ${USER_DATA_DIR}`);

const app = express();
const PORT = 4000;
let activePort = PORT;

app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Serve uploaded, generated elements, and rendered files dynamically from active workspace
app.use('/media', (req, res, next) => express.static(UPLOADS_DIR)(req, res, next));
app.use('/elements', (req, res, next) => express.static(ELEMENTS_DIR)(req, res, next));
app.use('/output', (req, res, next) => express.static(OUTPUT_DIR)(req, res, next));

// Serve Frontend Build
const DIST_DIR = path.join(ROOT_DIR, 'dist');
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
}

// Setup multer with clean UTF-8 name sanitization
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => {
    let originalUtf8 = file.originalname;
    try {
      originalUtf8 = Buffer.from(file.originalname, 'latin1').toString('utf8');
    } catch (e) {}

    const ext = path.extname(originalUtf8).toLowerCase();
    const base = path.basename(originalUtf8, ext)
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '') // remove accents
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .replace(/_+/g, '_')
      .slice(0, 36);

    cb(null, `${base || 'media'}_${Date.now()}${ext}`);
  }
});
const upload = multer({ storage });

// System & Hardware Status Endpoint (Auto-Detects GPU, NVENC, QSV, AMF, CPU)
app.get('/api/status', async (req, res) => {
  try {
    const hasWhisperModel = fs.existsSync(WHISPER_MODEL);
    const hw = await detectHardwareCapabilities();
    res.json({
      status: 'online',
      whisperModelLoaded: hasWhisperModel,
      gpuAcceleration: hw.encoderLabel,
      gpuName: hw.gpuName,
      encoder: hw.encoder,
      encoderType: hw.encoderType,
      encoderLabel: hw.encoderLabel,
      isHardwareAccelerated: hw.isHardwareAccelerated,
      cpuModel: hw.cpuModel || null,
      cpuCores: hw.cpuCores || null,
      cpuThreads: hw.cpuThreads || null,
      ramGB: hw.ramGB || null,
      ramSpeedMHz: hw.ramSpeedMHz || null,
      optimalOnnxThreads: hw.optimalOnnxThreads || null,
      calibratedAt: hw.calibratedAt || null,
      ffmpegAvailable: true
    });
  } catch (err) {
    res.json({
      status: 'online',
      whisperModelLoaded: false,
      gpuAcceleration: 'CPU Multi-Core',
      gpuName: 'Processador Universal',
      encoder: 'libx264',
      encoderType: 'cpu',
      encoderLabel: 'CPU Multi-Core',
      isHardwareAccelerated: false,
      ffmpegAvailable: true
    });
  }
});

app.get('/api/system-info', async (req, res) => {
  const hw = await detectHardwareCapabilities();
  res.json({ success: true, ...hw });
});

let cachedSystemFonts = null;

// List installed OS fonts (Windows Fonts + User Fonts)
app.get('/api/fonts', async (req, res) => {
  const fallbackFonts = ['Montserrat', 'Arial', 'Impact', 'Georgia', 'Courier New'];
  if (cachedSystemFonts) {
    return res.json({ success: true, fonts: cachedSystemFonts });
  }
  if (process.platform !== 'win32') {
    cachedSystemFonts = fallbackFonts;
    return res.json({ success: true, fonts: cachedSystemFonts });
  }

  try {
    const fonts = await new Promise((resolve) => {
      exec(
        'powershell.exe -NoProfile -Command "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; Add-Type -AssemblyName System.Drawing; (New-Object System.Drawing.Text.InstalledFontCollection).Families | Select-Object -ExpandProperty Name"',
        { timeout: 6000, maxBuffer: 1024 * 1024 },
        (err, stdout) => {
          if (err || !stdout) return resolve([]);
          const list = stdout
            .split(/\r?\n/)
            .map(s => s.trim())
            .filter(Boolean);
          resolve(list);
        }
      );
    });
    const merged = Array.from(new Set([...(fonts.length > 0 ? fonts : fallbackFonts)])).sort((a, b) =>
      a.localeCompare(b, 'pt-BR', { sensitivity: 'base' })
    );
    cachedSystemFonts = merged;
    res.json({ success: true, fonts: merged });
  } catch (err) {
    res.json({ success: true, fonts: fallbackFonts });
  }
});

// List all files in uploads directory (Media Pool)
app.get('/api/media', async (req, res) => {
  try {
    const files = fs.readdirSync(UPLOADS_DIR);
    const mediaList = [];
    let cacheDirty = false;

    for (const f of files) {
      const fullPath = path.join(UPLOADS_DIR, f);
      try {
        const stat = fs.statSync(fullPath);
        if (!stat.isFile()) continue;

        const ext = path.extname(f).toLowerCase();
        if (!['.mp3', '.wav', '.aac', '.m4a', '.ogg', '.jpg', '.jpeg', '.png', '.webp', '.gif', '.mp4', '.mov', '.avi', '.mkv', '.webm'].includes(ext)) {
          continue;
        }
        // Skip internal generated objects/wallpapers/emojis if any legacy ones are in UPLOADS_DIR
        if (/(?:^|_)(Wallpaper_|Emoji_|Objeto_)/i.test(f)) {
          continue;
        }

        let info = null;
        const cached = probeCache[f];
        if (cached && cached.size === stat.size && cached.mtimeMs === stat.mtimeMs && cached.info) {
          info = cached.info;
        } else {
          info = { duration: 0, width: 0, height: 0, hasVideo: false, hasAudio: false };
          try {
            info = await probeMedia(fullPath);
          } catch (e) {}
          probeCache[f] = { size: stat.size, mtimeMs: stat.mtimeMs, info };
          cacheDirty = true;
        }

        // Determine accurate media type from probe
        let type = 'video';
        if (['.mp3', '.wav', '.aac', '.m4a', '.ogg'].includes(ext) || (!info.hasVideo && info.hasAudio)) {
          type = 'audio';
        } else if (['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(ext) && (!info.hasVideo || info.duration <= 0.05 || info.fps <= 1)) {
          type = 'image';
        } else {
          type = 'video';
        }

        // If file is HEVC and an _h264 or web_ exists, skip the unplayable raw HEVC
        if (type === 'video' && info.codec === 'hevc') {
          const webVariant = files.find(candidate => candidate.includes(path.basename(f, ext)) && (candidate.includes('_h264') || candidate.startsWith('web_')));
          if (webVariant) {
            continue; // Skip the raw hevc in favor of the web variant
          }
        }

        const friendlyName = f.replace(/_\d+\.[^.]+$/, ext);

        mediaList.push({
          id: f,
          name: friendlyName,
          filename: f,
          path: fullPath,
          url: `/media/${encodeURIComponent(f)}`,
          type,
          duration: info.duration || 0,
          width: info.width || 0,
          height: info.height || 0,
          size: stat.size,
          mtime: stat.mtimeMs
        });
      } catch (err) {}
    }

    if (cacheDirty) {
      try {
        fs.writeFileSync(PROBE_CACHE_FILE, JSON.stringify(probeCache));
      } catch {}
    }

    mediaList.sort((a, b) => b.mtime - a.mtime);
    res.json({ success: true, media: mediaList });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Cached lightweight JPEG thumbnail for video cards (avoids spawning dozens of video decoders in UI)
app.get('/api/thumb', async (req, res) => {
  const urlParam = String(req.query.url || '').trim();
  const resolved = resolveInputMediaPath(urlParam);
  if (!resolved) return res.status(404).end();

  try {
    const stat = fs.statSync(resolved);
    const key = crypto.createHash('md5').update(`${resolved}:${stat.size}:${stat.mtimeMs}`).digest('hex') + '.jpg';
    const thumbPath = path.join(THUMBS_DIR, key);

    if (fs.existsSync(thumbPath)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000');
      return res.sendFile(thumbPath);
    }

    if (!pendingThumbs.has(key)) {
      const job = new Promise((resolve) => {
        const ff = spawn(getFFmpegPath(), [
          '-y', '-ss', '0.5', '-i', resolved,
          '-frames:v', '1', '-vf', 'scale=280:-2', '-q:v', '6',
          thumbPath
        ]);
        ff.on('close', (code) => {
          if (code === 0 && fs.existsSync(thumbPath)) return resolve(true);
          // Fallback to frame 0 for very short videos
          const ff0 = spawn(getFFmpegPath(), [
            '-y', '-i', resolved,
            '-frames:v', '1', '-vf', 'scale=280:-2', '-q:v', '6',
            thumbPath
          ]);
          ff0.on('close', () => resolve(fs.existsSync(thumbPath)));
        });
      }).finally(() => pendingThumbs.delete(key));
      pendingThumbs.set(key, job);
    }

    const ok = await pendingThumbs.get(key);
    if (ok && fs.existsSync(thumbPath)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000');
      return res.sendFile(thumbPath);
    }
    res.status(404).end();
  } catch {
    res.status(500).end();
  }
});

// Fast cached audio waveform peaks for long MP3s and video clips (avoids browser OOM on decodeAudioData)
app.get('/api/waveform', async (req, res) => {
  const urlParam = String(req.query.url || '').trim();
  const buckets = Math.max(40, Math.min(800, Number(req.query.buckets) || 240));
  const resolved = resolveInputMediaPath(urlParam);
  if (!resolved) return res.json({ peaks: [] });

  try {
    const stat = fs.statSync(resolved);
    const key = crypto.createHash('md5').update(`${resolved}:${stat.size}:${stat.mtimeMs}:${buckets}`).digest('hex') + '.wf.json';
    const wfPath = path.join(THUMBS_DIR, key);

    if (fs.existsSync(wfPath)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000');
      return res.sendFile(wfPath);
    }

    if (!pendingWaveforms.has(key)) {
      const job = (async () => {
        const fname = path.basename(resolved);
        let hasAudio = true;
        const cachedProbe = probeCache[fname];
        if (cachedProbe && cachedProbe.size === stat.size && cachedProbe.mtimeMs === stat.mtimeMs && cachedProbe.info) {
          hasAudio = !!cachedProbe.info.hasAudio;
        } else {
          try {
            const info = await probeMedia(resolved);
            hasAudio = !!info.hasAudio;
          } catch {}
        }

        if (!hasAudio) {
          fs.writeFileSync(wfPath, JSON.stringify({ peaks: [] }));
          return { peaks: [] };
        }

        return await new Promise((resolve) => {
          const ff = spawn(getFFmpegPath(), [
            '-i', resolved,
            '-vn', '-ac', '1', '-ar', '2000', '-f', 'f32le', 'pipe:1'
          ]);
          const chunks = [];
          ff.stdout.on('data', (d) => chunks.push(d));
          ff.on('close', () => {
            try {
              const buf = Buffer.concat(chunks);
              const totalFloats = Math.floor(buf.length / 4);
              if (totalFloats === 0) {
                const empty = { peaks: [] };
                fs.writeFileSync(wfPath, JSON.stringify(empty));
                return resolve(empty);
              }
              const blockSize = Math.max(1, Math.floor(totalFloats / buckets));
              const peaks = [];
              let globalMax = 0.001;
              for (let i = 0; i < buckets; i++) {
                const startIdx = i * blockSize;
                const endIdx = Math.min(totalFloats, startIdx + blockSize);
                const stride = Math.max(1, Math.floor((endIdx - startIdx) / 48));
                let max = 0;
                for (let j = startIdx; j < endIdx; j += stride) {
                  const v = Math.abs(buf.readFloatLE(j * 4));
                  if (v > max) max = v;
                }
                if (max > globalMax) globalMax = max;
                peaks.push(max);
              }
              const normalized = peaks.map(p => Number(Math.min(1, p / globalMax).toFixed(3)));
              const payload = { peaks: normalized };
              fs.writeFileSync(wfPath, JSON.stringify(payload));
              resolve(payload);
            } catch {
              resolve({ peaks: [] });
            }
          });
        });
      })().finally(() => pendingWaveforms.delete(key));
      pendingWaveforms.set(key, job);
    }

    const result = await pendingWaveforms.get(key);
    res.setHeader('Cache-Control', 'public, max-age=31536000');
    res.json(result);
  } catch {
    res.json({ peaks: [] });
  }
});

// Delete media file from uploads directory & clear dedup/probe caches
app.delete('/api/media/:filename', (req, res) => {
  try {
    const filename = path.basename(req.params.filename);
    const targetPath = path.join(UPLOADS_DIR, filename);

    // Clean from _media_index.json so re-importing the same source file re-transcodes fresh
    try {
      const mediaIndex = loadMediaIndex();
      let indexChanged = false;
      for (const [hash, entry] of Object.entries(mediaIndex)) {
        if (entry && (entry.filename === filename || entry.path === targetPath)) {
          delete mediaIndex[hash];
          indexChanged = true;
        }
      }
      if (indexChanged) saveMediaIndex(mediaIndex);
    } catch {}

    // Clean from probeCache
    try {
      if (probeCache[filename]) {
        delete probeCache[filename];
        fs.writeFileSync(PROBE_CACHE_FILE, JSON.stringify(probeCache));
      }
    } catch {}

    if (fs.existsSync(targetPath)) {
      fs.unlinkSync(targetPath);
      res.json({ success: true, message: 'Arquivo excluído com sucesso.' });
    } else {
      res.json({ success: true, message: 'Registro removido do índice.' });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const uploadProgressClients = new Map();
function loadMediaIndex() {
  try {
    if (fs.existsSync(MEDIA_INDEX_FILE)) {
      return JSON.parse(fs.readFileSync(MEDIA_INDEX_FILE, 'utf8'));
    }
  } catch (e) {}
  return {};
}

function saveMediaIndex(index) {
  try {
    fs.writeFileSync(MEDIA_INDEX_FILE, JSON.stringify(index, null, 2), 'utf8');
  } catch (e) {}
}

function computeFileHash(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

function sendUploadProgress(uploadId, payload) {
  if (!uploadId) return;
  const res = uploadProgressClients.get(uploadId);
  if (res) {
    try {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    } catch (e) {}
  }
}

app.get('/api/upload-progress/:uploadId', (req, res) => {
  const { uploadId } = req.params;
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  uploadProgressClients.set(uploadId, res);
  req.on('close', () => {
    uploadProgressClients.delete(uploadId);
  });
});

// Upload Video, Audio, or Image File (Auto-Transcodes non-browser codecs like HEVC via Hardware/CPU)
app.post('/api/upload', upload.single('file'), async (req, res) => {
  const uploadId = req.query.uploadId ? String(req.query.uploadId) : null;
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Nenhum arquivo enviado.' });
    }

    let originalUtf8 = req.file.originalname;
    try {
      originalUtf8 = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
    } catch (e) {}

    sendUploadProgress(uploadId, {
      stage: 'probing',
      percent: 5,
      message: 'Analisando codec e formato do arquivo...'
    });

    let filePath = req.file.path;
    let filename = req.file.filename;

    // Deduplication check by SHA-256 hash
    const fileHash = await computeFileHash(filePath);
    const mediaIndex = loadMediaIndex();
    const cached = mediaIndex[fileHash];
    if (cached && cached.path && fs.existsSync(cached.path)) {
      try {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      } catch (e) {}
      console.log(`[Upload] Arquivo duplicado detectado (hash ${fileHash.slice(0, 8)}). Reutilizando: ${cached.filename}`);
      sendUploadProgress(uploadId, {
        stage: 'done',
        percent: 100,
        message: 'Mídia já importada anteriormente! Reutilizando arquivo sem duplicar.'
      });
      return res.json({
        ...cached,
        success: true,
        reused: true,
        originalName: originalUtf8 || cached.originalName
      });
    }

    let info = await probeMedia(filePath);

    const ext = path.extname(filename).toLowerCase();
    let type = 'video';
    if (['.mp3', '.wav', '.aac', '.m4a', '.ogg'].includes(ext) || (!info.hasVideo && info.hasAudio)) {
      type = 'audio';
    } else if (['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(ext) && (!info.hasVideo || info.duration <= 0.05 || info.fps <= 1)) {
      type = 'image';
    } else {
      type = 'video';
    }

    // AUTO-TRANSCODE FOR FULL BROWSER PLAYABILITY:
    // If video is HEVC, MPEG-4, WMV, ProRes, AVI, MKV, or has incompatible pixel format/audio codec:
    const isBrowserCompatible = info.codec === 'h264' &&
      ['yuv420p', 'yuvj420p'].includes(info.pixFmt) &&
      ext === '.mp4' &&
      (!info.hasAudio || ['aac', 'mp3'].includes(info.audioCodec));

    if (type === 'video' && !isBrowserCompatible) {
      const codecName = (info.codec || ext.replace('.', '') || 'desconhecido').toUpperCase();
      console.log(`[Upload] Vídeo com codec incompatível com navegador (${info.codec}, ${info.pixFmt}). Transcodificando via hardware...`);
      const webFilename = `web_${path.basename(filename, ext)}.mp4`;
      const webPath = path.join(UPLOADS_DIR, webFilename);

      sendUploadProgress(uploadId, {
        stage: 'transcoding',
        percent: 1,
        codec: codecName,
        message: `Codec ${codecName} detectado. Iniciando decodificação por hardware para o player...`
      });

      try {
        await transcodeToWebCompatible(
          filePath,
          webPath,
          ({ percent, encoderLabel }) => {
            sendUploadProgress(uploadId, {
              stage: 'transcoding',
              percent,
              codec: codecName,
              encoder: encoderLabel,
              message: `Decodificando codec ${codecName} via ${encoderLabel}... ${percent}%`
            });
          },
          info.duration || 0
        );
        if (fs.existsSync(webPath) && fs.statSync(webPath).size > 1000) {
          // Remove raw incompatible original so uploads/ doesn't keep duplicate raw+web copies
          try {
            if (filePath !== webPath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
          } catch (e) {}
          filePath = webPath;
          filename = webFilename;
          info = await probeMedia(webPath);
          console.log(`[Upload] Transcodificação para H.264 concluída com sucesso: ${webFilename}`);
        }
      } catch (transcodeErr) {
        console.error('[Upload] Erro durante transcodificação web:', transcodeErr);
      }
    }

    const resultPayload = {
      success: true,
      reused: false,
      filename,
      originalName: originalUtf8,
      path: filePath,
      url: `/media/${encodeURIComponent(filename)}`,
      type,
      size: fs.statSync(filePath).size,
      info
    };

    mediaIndex[fileHash] = resultPayload;
    saveMediaIndex(mediaIndex);
    googleDrive.scheduleAutoSync(getSyncDirs);

    sendUploadProgress(uploadId, {
      stage: 'done',
      percent: 100,
      message: 'Vídeo pronto no player!'
    });

    res.json(resultPayload);
  } catch (err) {
    console.error('Erro no upload/probe:', err);
    sendUploadProgress(uploadId, { stage: 'error', message: err.message });
    res.status(500).json({ error: err.message });
  }
});

// Probe existing file
app.get('/api/probe', async (req, res) => {
  const filePath = req.query.path;
  if (!filePath || !fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Arquivo não encontrado' });
  }
  try {
    const info = await probeMedia(filePath);
    res.json(info);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Helper to resolve either absolute path or /media/<filename> URL
function resolveInputMediaPath(filePathOrUrl) {
  if (!filePathOrUrl) return null;
  if (fs.existsSync(filePathOrUrl)) return filePathOrUrl;
  if (typeof filePathOrUrl === 'string' && filePathOrUrl.includes('/media/')) {
    const fileName = decodeURIComponent(filePathOrUrl.split('/media/').pop().split('?')[0]);
    const candidate = path.join(UPLOADS_DIR, fileName);
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

// One-Click Audio Noise Remover (Speech Cleanup)
app.post('/api/denoise-audio', async (req, res) => {
  const { filePath, start = 0, end = null, level = 'medium' } = req.body;
  const resolved = resolveInputMediaPath(filePath);
  if (!resolved) {
    return res.status(400).json({ error: 'Arquivo de mídia não encontrado para remover ruídos.' });
  }

  try {
    const baseName = path.basename(resolved, path.extname(resolved)).replace(/[^a-zA-Z0-9_-]/g, '_');
    const outFileName = `clean_${baseName}_${Date.now()}.mp3`;
    const outPath = path.join(UPLOADS_DIR, outFileName);
    console.log(`[Denoise] Limpando ruídos (${level}) de: ${resolved}`);
    const info = await denoiseAudioFromMedia(resolved, outPath, start, end, level);
    res.json({
      success: true,
      audioUrl: `/media/${outFileName}`,
      filePath: outPath,
      audioName: `Áudio Limpo - ${path.basename(resolved, path.extname(resolved))}.mp3`,
      duration: info.duration
    });
  } catch (err) {
    console.error('[Denoise] Erro:', err);
    res.status(500).json({ error: err.message });
  }
});

// One-Click Vocal Remover / Playback Generator
app.post('/api/remove-vocals', async (req, res) => {
  const { filePath, start = 0, end = null, mode = 'ai' } = req.body;
  const resolved = resolveInputMediaPath(filePath);
  if (!resolved) {
    return res.status(400).json({ error: 'Arquivo de mídia não encontrado para remover o vocal.' });
  }

  try {
    const baseName = path.basename(resolved, path.extname(resolved)).replace(/[^a-zA-Z0-9_-]/g, '_');
    const outFileName = `playback_${baseName}_${Date.now()}.mp3`;
    const outPath = path.join(UPLOADS_DIR, outFileName);
    console.log(`[VocalRemover] Gerando playback (${mode}) de: ${resolved}`);
    const info = await removeVocalsFromMedia(resolved, outPath, start, end, mode);
    res.json({
      success: true,
      audioUrl: `/media/${outFileName}`,
      filePath: outPath,
      audioName: `Playback - ${path.basename(resolved, path.extname(resolved))}.mp3`,
      duration: info.duration
    });
  } catch (err) {
    console.error('[VocalRemover] Erro:', err);
    res.status(500).json({ error: err.message });
  }
});

// Whisper AI Transcription
app.post('/api/transcribe', async (req, res) => {
  const { filePath, language = 'auto', start = null, end = null, timelineOffset = 0, maxLen = 0 } = req.body;
  const resolved = resolveInputMediaPath(filePath);
  if (!resolved) {
    return res.status(400).json({ error: 'Arquivo de áudio/vídeo não encontrado' });
  }

  if (!fs.existsSync(WHISPER_MODEL)) {
    return res.status(400).json({ error: 'Modelo Whisper não encontrado em models/ggml-base.bin' });
  }

  try {
    console.log(`[Whisper] Iniciando transcrição (${language}) de: ${resolved}`);
    const subtitles = await transcribeWhisper(resolved, WHISPER_MODEL, language, {
      startSec: start,
      endSec: end,
      timelineOffset,
      maxLen
    });
    console.log(`[Whisper] Transcrição concluída com ${subtitles.length} legendas`);
    res.json({ success: true, subtitles });
  } catch (err) {
    console.error('[Whisper] Erro:', err);
    res.status(500).json({ error: err.message });
  }
});

// Silence Detection (Auto-cut silences)
app.post('/api/silences', async (req, res) => {
  const { filePath, noiseDb = -30, minDuration = 0.5 } = req.body;
  if (!filePath || !fs.existsSync(filePath)) {
    return res.status(400).json({ error: 'Arquivo não encontrado' });
  }

  try {
    const silences = await detectSilences(filePath, noiseDb, minDuration);
    res.json({ success: true, silences });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Export SRT file directly
app.post('/api/export-srt', (req, res) => {
  const { subtitles, filename = 'legendas.srt' } = req.body;
  if (!subtitles || !Array.isArray(subtitles)) {
    return res.status(400).json({ error: 'Legendas inválidas' });
  }

  const srtContent = generateSrtContent(subtitles);
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(srtContent);
});

// Extract Audio from video file
app.post('/api/extract-audio', async (req, res) => {
  const { filePath, startTime = null, endTime = null } = req.body;
  if (!filePath || !fs.existsSync(filePath)) {
    return res.status(400).json({ error: 'Arquivo de vídeo não encontrado' });
  }

  const audioFilename = `extracted_${Date.now()}.mp3`;
  const outputAudio = path.join(UPLOADS_DIR, audioFilename);

  try {
    await extractAudio(filePath, outputAudio, startTime, endTime);
    const info = await probeMedia(outputAudio);
    res.json({
      success: true,
      filename: audioFilename,
      path: outputAudio,
      url: `/media/${encodeURIComponent(audioFilename)}`,
      duration: info.duration
    });
  } catch (err) {
    console.error('Erro ao extrair áudio:', err);
    res.status(500).json({ error: err.message });
  }
});

// Check AI Upscaler availability
app.get('/api/ai-status', (req, res) => {
  res.json({ available: !!getRealEsrganPath() });
});

// AI Upscaling / Restoration (Real-ESRGAN Vulkan) with SSE Progress
app.post('/api/enhance-ai', async (req, res) => {
  const { inputPath, isImage = false, start = 0, end = 0, scale = 2, model = null } = req.body || {};
  if (!inputPath || !fs.existsSync(inputPath)) {
    return res.status(400).json({ error: 'Arquivo de mídia não encontrado' });
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  const sendEvent = (event, data) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  const outFilename = `ai_enhanced_${Date.now()}${isImage ? '.png' : '.mp4'}`;
  const outputPath = path.join(UPLOADS_DIR, outFilename);

  try {
    const result = await enhanceMediaWithAI({
      inputPath,
      outputPath,
      isImage,
      start,
      end,
      scale,
      model,
      onProgress: (prog) => sendEvent('progress', prog)
    });
    sendEvent('complete', {
      url: `/media/${outFilename}`,
      path: result.outputPath,
      duration: result.duration || null
    });
    res.end();
  } catch (err) {
    sendEvent('error', { error: err.message });
    res.end();
  }
});

function resolveEraseMediaPath(rawPath) {
  if (!rawPath || typeof rawPath !== 'string') return null;
  if (fs.existsSync(rawPath)) return rawPath;
  const decoded = decodeURIComponent(rawPath);
  if (fs.existsSync(decoded)) return decoded;
  const base = path.basename(decoded.split('?')[0]);
  for (const dir of [UPLOADS_DIR, ELEMENTS_DIR, OUTPUT_DIR]) {
    const candidate = path.join(dir, base);
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

// Magic Eraser: Quick Single-Frame Preview
app.post('/api/erase-preview', async (req, res) => {
  try {
    const { videoPath, timeSec = 0, regions = [] } = req.body || {};
    const resolvedPath = resolveEraseMediaPath(videoPath);
    if (!resolvedPath || !fs.existsSync(resolvedPath)) {
      return res.status(400).json({ error: 'Mídia não encontrada para prévia.' });
    }
    if (!Array.isArray(regions) || regions.length === 0) {
      return res.status(400).json({ error: 'Nenhuma área demarcada para remoção.' });
    }
    const outName = `erase_prev_${Date.now()}.jpg`;
    const outPath = path.join(OUTPUT_DIR, outName);
    await eraseObjectPreviewFrame(resolvedPath, Number(timeSec) || 0, regions, outPath);
    res.json({ ok: true, previewUrl: `/output/${outName}` });
  } catch (err) {
    console.error('[ErasePreview] Erro:', err);
    res.status(500).json({ error: err.message || 'Falha ao gerar prévia de remoção.' });
  }
});

// Magic Eraser: Bake object/text removal into a new clean video/image file (SSE progress)
app.post('/api/erase-object', async (req, res) => {
  const { videoPath, regions = [], useNvenc = true } = req.body || {};
  const resolvedPath = resolveEraseMediaPath(videoPath);

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  const sendEvent = (type, payload) => {
    res.write(`data: ${JSON.stringify({ type, ...payload })}\n\n`);
  };

  if (!resolvedPath || !fs.existsSync(resolvedPath)) {
    sendEvent('error', { error: 'Mídia não encontrada no servidor.' });
    return res.end();
  }
  if (!Array.isArray(regions) || regions.length === 0) {
    sendEvent('error', { error: 'Demarque ao menos uma área no vídeo antes de aplicar.' });
    return res.end();
  }

  const ext = path.extname(resolvedPath).toLowerCase();
  const isImg = ['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif'].includes(ext);
  const outFilename = `erased_${Date.now()}${isImg ? '.png' : '.mp4'}`;
  const outputPath = path.join(UPLOADS_DIR, outFilename);

  try {
    if (isImg) {
      sendEvent('progress', { percent: 30, message: 'Aplicando remoção mágica na imagem...' });
      await eraseObjectPreviewFrame(resolvedPath, 0, regions, outputPath);
      sendEvent('progress', { percent: 100, message: 'Remoção concluída!' });
    } else {
      await eraseObjectFromVideo(
        resolvedPath,
        outputPath,
        regions,
        (prog) => sendEvent('progress', prog),
        useNvenc !== false
      );
    }
    googleDrive.scheduleAutoSync(getSyncDirs);
    sendEvent('complete', {
      url: `/media/${outFilename}`,
      path: outputPath,
      filename: outFilename
    });
    res.end();
  } catch (err) {
    console.error('[EraseObject] Erro:', err);
    sendEvent('error', { error: err.message || 'Falha ao processar remoção.' });
    res.end();
  }
});

// Generate Quick 3s Preview
app.post('/api/preview', async (req, res) => {
  const { inputVideo, startTime = 0, enhancement = 'whatsapp_turbo' } = req.body;
  if (!inputVideo || !fs.existsSync(inputVideo)) {
    return res.status(400).json({ error: 'Vídeo não encontrado' });
  }
  const previewFilename = `preview_${Date.now()}.mp4`;
  const outputVideo = path.join(OUTPUT_DIR, previewFilename);

  try {
    await generateQuickPreview({ inputVideo, startTime, enhancement, outputVideo });
    res.json({ success: true, url: `/output/${previewFilename}` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Render Video with SSE Progress Updates
app.post('/api/render', async (req, res) => {
  const options = req.body;
  let { inputVideo } = options;

  const ALLOWED_FORMATS = new Set(['mp4', 'mkv', 'mov', 'webm', 'mp3', 'wav', 'ogg', 'm4a']);
  const fmt = ALLOWED_FORMATS.has(String(options.format || '').toLowerCase()) ? String(options.format).toLowerCase() : 'mp4';
  const isAudioOnly = ['mp3', 'wav', 'ogg', 'm4a'].includes(fmt);
  const hasAudioSources = (Array.isArray(options.audioClips) && options.audioClips.length > 0) || Boolean(options.audioTrack?.path);

  if ((!inputVideo || !fs.existsSync(inputVideo)) && Array.isArray(options.clips)) {
    const validClip = options.clips.find(c => c.videoPath && fs.existsSync(c.videoPath));
    if (validClip) inputVideo = validClip.videoPath;
  }

  if ((!inputVideo || !fs.existsSync(inputVideo)) && !(isAudioOnly && hasAudioSources)) {
    return res.status(400).json({ error: 'Arquivo de entrada inexistente' });
  }

  // Setup Server-Sent Events (SSE) with no timeout & keepalive heartbeat
  req.setTimeout(0);
  res.setTimeout(0);
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  if (typeof res.flushHeaders === 'function') res.flushHeaders();

  const keepaliveTimer = setInterval(() => {
    if (!res.writableEnded) {
      try { res.write(': keepalive\n\n'); } catch {}
    }
  }, 4000);
  res.on('close', () => clearInterval(keepaliveTimer));

  const sendEvent = (event, data) => {
    if (!res.writableEnded) {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    }
  };

  sendEvent('status', { message: 'Iniciando renderização...' });

  const rawName = String(options.filename || '').trim().replace(/\.(mp4|mkv|mov|webm|mp3|wav|ogg|m4a)$/i, '').replace(/[\\/:*?"<>|]+/g, '_').trim();
  const outFilename = rawName ? `${rawName}.${fmt}` : `StudioCut_Export_${Date.now()}.${fmt}`;
  const outputVideo = path.join(OUTPUT_DIR, outFilename);

  try {
    const result = await executeRender({
      ...options,
      outputFormat: fmt,
      outputVideo,
      onProgress: (prog) => {
        sendEvent('progress', prog);
      }
    });

    sendEvent('done', {
      success: true,
      filename: outFilename,
      url: `/output/${outFilename}`,
      outputPath: result.outputPath
    });
    clearInterval(keepaliveTimer);
    res.end();
  } catch (err) {
    console.error('Erro na renderização:', err);
    sendEvent('error', { error: err.message });
    clearInterval(keepaliveTimer);
    res.end();
  }
});

// Remix / Merge selected clips into a single unified MP4 media file
app.post('/api/remix-clips', async (req, res) => {
  try {
    const {
      clips = [],
      aspectRatio = '16:9',
      customAspectWidth,
      customAspectHeight,
      resolution = '1080p',
      name
    } = req.body || {};

    if (!Array.isArray(clips) || clips.length < 2) {
      return res.status(400).json({ error: 'Selecione pelo menos 2 trechos para remixar.' });
    }

    const firstValid = clips.find(c => c.videoPath && fs.existsSync(c.videoPath));
    if (!firstValid) {
      return res.status(400).json({ error: 'Nenhum arquivo de mídia válido encontrado nos trechos selecionados.' });
    }

    const rawName = String(name || `Remix_${Date.now()}`)
      .trim()
      .replace(/\.mp4$/i, '')
      .replace(/[\\/:*?"<>|]+/g, '_');
    const outFilename = `${rawName}.mp4`;
    const outputVideo = path.join(UPLOADS_DIR, outFilename);

    const result = await executeRender({
      inputVideo: firstValid.videoPath,
      clips,
      audioClips: [],
      subtitles: [],
      aspectRatio,
      customAspectWidth,
      customAspectHeight,
      resolution,
      outputFormat: 'mp4',
      outputVideo
    });

    const info = await probeMedia(result.outputPath);
    return res.json({
      success: true,
      media: {
        name: outFilename,
        url: `/uploads/${outFilename}`,
        path: result.outputPath,
        type: 'video',
        duration: info.duration || 0,
        width: info.width || 0,
        height: info.height || 0
      }
    });
  } catch (err) {
    console.error('Erro ao remixar trechos:', err);
    return res.status(500).json({ error: err.message || 'Erro ao remixar trechos' });
  }
});

// ============================================================
// FREE ONLINE STOCK MEDIA SEARCH & IMPORT (Openverse, Wikimedia, optional Pixabay)
// ============================================================
async function safeFetchJson(url, options = {}) {
  const resp = await fetch(url, options);
  const text = await resp.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }
  return { ok: resp.ok && data !== null, status: resp.status, data };
}

app.get('/api/stock/search', async (req, res) => {
  const type = String(req.query.type || 'audio');
  const q = String(req.query.q || 'music').trim() || 'nature';
  const pixabayKey = String(req.query.pixabayKey || '').trim();
  const sourceFilter = String(req.query.source || 'all'); // 'all' | 'pixabay' | 'other'

  try {
    if (sourceFilter === 'pixabay' && (!pixabayKey || type === 'audio')) {
      return res.json({ success: true, items: [], source: 'Pixabay' });
    }

    let pixabayItems = [];
    if (pixabayKey && (type === 'video' || type === 'image') && sourceFilter !== 'other') {
      const endpoint = type === 'video'
        ? `https://pixabay.com/api/videos/?key=${encodeURIComponent(pixabayKey)}&q=${encodeURIComponent(q)}&per_page=15`
        : `https://pixabay.com/api/?key=${encodeURIComponent(pixabayKey)}&q=${encodeURIComponent(q)}&per_page=15&image_type=photo`;
      const { ok, data: json } = await safeFetchJson(endpoint);
      if (!ok) {
        if (sourceFilter === 'pixabay') {
          return res.status(400).json({ error: json?.message || 'Chave Pixabay inválida ou limite atingido.' });
        }
      } else {
        pixabayItems = (json.hits || []).map((h) => {
          if (type === 'video') {
            const vidUrl = h.videos?.medium?.url || h.videos?.small?.url || h.videos?.large?.url;
            const thumb = h.videos?.medium?.thumbnail || h.videos?.small?.thumbnail || '';
            return {
              id: `px_v_${h.id}`,
              title: h.tags || `Pixabay Video ${h.id}`,
              author: h.user || 'Pixabay',
              duration: h.duration || 0,
              thumbnail: thumb,
              url: vidUrl,
              width: h.videos?.medium?.width || 1280,
              height: h.videos?.medium?.height || 720,
              source: 'Pixabay'
            };
          }
          return {
            id: `px_i_${h.id}`,
            title: h.tags || `Pixabay Photo ${h.id}`,
            author: h.user || 'Pixabay',
            thumbnail: h.previewURL || h.webformatURL,
            url: h.largeImageURL || h.webformatURL,
            width: h.imageWidth || 1280,
            height: h.imageHeight || 720,
            source: 'Pixabay'
          };
        }).filter((it) => Boolean(it.url));
      }
      if (sourceFilter === 'pixabay') {
        return res.json({ success: true, items: pixabayItems, source: 'Pixabay' });
      }
    }

    if (type === 'audio') {
      const { ok, status, data: json } = await safeFetchJson(
        `https://api.openverse.org/v1/audio/?q=${encodeURIComponent(q)}&page_size=20`,
        { headers: { 'User-Agent': 'StudioCut/1.0 (https://studiocut.local)' } }
      );
      if (!ok) {
        return res.status(502).json({ error: `Openverse Áudio indisponível no momento (HTTP ${status}). Tente novamente em instantes.` });
      }
      const items = (json.results || []).map((r) => ({
        id: `ov_a_${r.id}`,
        title: r.title || 'Áudio sem título',
        author: r.creator || 'Openverse / Jamendo',
        duration: r.duration ? Math.round(r.duration / 1000) : 0,
        thumbnail: r.thumbnail || '',
        url: r.url,
        source: r.source || 'Openverse'
      })).filter((it) => Boolean(it.url));
      return res.json({ success: true, items, source: 'Openverse' });
    }

    if (type === 'image') {
      const { ok, status, data: json } = await safeFetchJson(
        `https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=15`,
        { headers: { 'User-Agent': 'StudioCut/1.0 (https://studiocut.local)' } }
      );
      if (!ok && pixabayItems.length === 0) {
        return res.status(502).json({ error: `Openverse Imagens indisponível no momento (HTTP ${status}). Tente novamente em instantes.` });
      }
      const ovItems = ok ? (json.results || []).map((r) => ({
        id: `ov_i_${r.id}`,
        title: r.title || 'Imagem sem título',
        author: r.creator || 'Openverse',
        thumbnail: r.thumbnail || r.url,
        url: r.url,
        width: r.width || 0,
        height: r.height || 0,
        source: r.source || 'Openverse'
      })).filter((it) => Boolean(it.url)) : [];
      return res.json({ success: true, items: [...pixabayItems, ...ovItems], source: 'Mixed' });
    }

    // Video search via Wikimedia Commons (preferring browser-playable mp4/webm)
    const wmUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(q + ' filetype:video')}&gsrlimit=15&prop=videoinfo&viprop=url|mime|size|duration|thumburl&iiurlwidth=320&format=json&origin=*`;
    const { ok: wmOk, status: wmStatus, data: json } = await safeFetchJson(wmUrl, {
      headers: { 'User-Agent': 'StudioCut/1.0 (https://github.com/studiocut; contact@studiocut.local)' }
    });
    if (!wmOk && pixabayItems.length === 0) {
      return res.status(502).json({ error: `Wikimedia Vídeos indisponível no momento (HTTP ${wmStatus}). Tente outro termo ou configure uma chave gratuita do Pixabay.` });
    }
    const pages = wmOk ? Object.values(json?.query?.pages || {}) : [];
    const wmItems = pages.map((p) => {
      const vi = p.videoinfo?.[0];
      if (!vi || !vi.url) return null;
      const lowerUrl = vi.url.toLowerCase();
      const mime = String(vi.mime || '').toLowerCase();
      if (!lowerUrl.endsWith('.webm') && !lowerUrl.endsWith('.mp4') && !mime.includes('webm') && !mime.includes('mp4')) {
        return null;
      }
      return {
        id: `wm_v_${p.pageid}`,
        title: String(p.title || '').replace(/^File:/i, '').replace(/\.[^.]+$/, ''),
        author: 'Wikimedia Commons',
        duration: vi.duration ? Math.round(vi.duration) : 0,
        thumbnail: vi.thumburl || '',
        url: vi.url,
        source: 'Wikimedia Commons'
      };
    }).filter(Boolean);

    return res.json({ success: true, items: [...pixabayItems, ...wmItems], source: 'Mixed' });
  } catch (err) {
    console.error('[Stock Search] Erro:', err);
    res.status(500).json({ error: 'Falha ao buscar mídias online: ' + err.message });
  }
});

// Proxy thumbnails/previews to avoid external hotlink/CORS blocks in browser
app.get('/api/stock/proxy', async (req, res) => {
  const targetUrl = String(req.query.url || '').trim();
  if (!targetUrl || !targetUrl.startsWith('http')) {
    return res.status(400).end();
  }
  try {
    const upstream = await fetch(targetUrl, {
      headers: { 'User-Agent': 'StudioCut/1.0 (local video editor)' }
    });
    if (!upstream.ok) {
      return res.status(upstream.status).end();
    }
    const contentType = upstream.headers.get('content-type');
    if (contentType) res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.send(buf);
  } catch (err) {
    res.status(502).end();
  }
});

app.post('/api/stock/import', async (req, res) => {
  const { url, title = 'midia_online', type = 'video' } = req.body || {};
  if (!url) {
    return res.status(400).json({ error: 'URL da mídia é obrigatória.' });
  }

  try {
    const resp = await fetch(url, {
      headers: { 'User-Agent': 'StudioCut/1.0' }
    });
    if (!resp.ok) {
      return res.status(400).json({ error: `Falha ao baixar mídia online (HTTP ${resp.status}).` });
    }

    const contentType = resp.headers.get('content-type') || '';
    let ext = path.extname(new URL(url).pathname).toLowerCase();
    if (!ext || ext.length > 6) {
      if (contentType.includes('mpeg') || contentType.includes('mp3')) ext = '.mp3';
      else if (contentType.includes('ogg')) ext = '.ogg';
      else if (contentType.includes('wav')) ext = '.wav';
      else if (contentType.includes('png')) ext = '.png';
      else if (contentType.includes('webp')) ext = '.webp';
      else if (contentType.includes('jpeg') || contentType.includes('jpg')) ext = '.jpg';
      else if (contentType.includes('webm')) ext = '.webm';
      else ext = type === 'audio' ? '.mp3' : type === 'image' ? '.jpg' : '.mp4';
    }

    const safeBase = String(title)
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .replace(/_+/g, '_')
      .slice(0, 36) || 'stock_media';

    let filename = `${safeBase}_${Date.now()}${ext}`;
    let filePath = path.join(UPLOADS_DIR, filename);

    const arrayBuffer = await resp.arrayBuffer();
    fs.writeFileSync(filePath, Buffer.from(arrayBuffer));

    const fileHash = await computeFileHash(filePath);
    const mediaIndex = loadMediaIndex();
    const cached = mediaIndex[fileHash];
    if (cached && cached.path && fs.existsSync(cached.path)) {
      try {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      } catch (e) {}
      return res.json({
        ...cached,
        success: true,
        reused: true,
        originalName: title || cached.originalName
      });
    }

    let info = await probeMedia(filePath);
    let finalType = type;
    if (['.mp3', '.wav', '.aac', '.m4a', '.ogg'].includes(ext) || (!info.hasVideo && info.hasAudio)) {
      finalType = 'audio';
    } else if (['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(ext) && (!info.hasVideo || info.duration <= 0.05 || info.fps <= 1)) {
      finalType = 'image';
    } else {
      finalType = 'video';
    }

    const isBrowserCompatible = info.codec === 'h264' &&
      ['yuv420p', 'yuvj420p'].includes(info.pixFmt) &&
      ext === '.mp4' &&
      (!info.hasAudio || ['aac', 'mp3'].includes(info.audioCodec));

    if (finalType === 'video' && !isBrowserCompatible) {
      const webFilename = `web_${path.basename(filename, ext)}.mp4`;
      const webPath = path.join(UPLOADS_DIR, webFilename);
      try {
        await transcodeToWebCompatible(filePath, webPath, null, info.duration || 0);
        if (fs.existsSync(webPath) && fs.statSync(webPath).size > 1000) {
          if (filePath !== webPath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
          filePath = webPath;
          filename = webFilename;
          info = await probeMedia(webPath);
        }
      } catch (transcodeErr) {
        console.error('[Stock Import] Erro ao transcodificar vídeo online:', transcodeErr);
      }
    }

    const resultPayload = {
      success: true,
      reused: false,
      filename,
      originalName: `${safeBase}${path.extname(filename)}`,
      path: filePath,
      url: `/media/${encodeURIComponent(filename)}`,
      type: finalType,
      size: fs.statSync(filePath).size,
      info
    };

    mediaIndex[fileHash] = resultPayload;
    saveMediaIndex(mediaIndex);
    googleDrive.scheduleAutoSync(getSyncDirs);
    res.json(resultPayload);
  } catch (err) {
    console.error('[Stock Import] Erro:', err);
    res.status(500).json({ error: 'Erro ao importar mídia online: ' + err.message });
  }
});

// ============================================================
// CLOUD WORKSPACE & PORTABLE RELATIVE PATHS
// ============================================================
function detectCloudWorkspaceSuggestions() {
  const home = os.homedir();
  const candidates = [];
  const addIfBaseExists = (label, baseDir) => {
    if (baseDir && fs.existsSync(baseDir)) {
      candidates.push({ label, path: path.join(baseDir, 'StudioCut_Cloud') });
    }
  };
  try {
    const homeEntries = fs.readdirSync(home, { withFileTypes: true });
    homeEntries.forEach(ent => {
      if (!ent.isDirectory()) return;
      const n = ent.name;
      if (/^OneDrive/i.test(n)) addIfBaseExists(`OneDrive (${n})`, path.join(home, n));
      if (/^(Google Drive|Meu Drive|My Drive)/i.test(n)) addIfBaseExists(`Google Drive (${n})`, path.join(home, n));
    });
  } catch {}
  ['G:\\Meu Drive', 'G:\\My Drive', 'H:\\Meu Drive', 'H:\\My Drive'].forEach(drv => {
    addIfBaseExists('Google Drive', drv);
  });
  return candidates;
}

function copyDirRecursiveSync(src, dest) {
  let copied = 0;
  if (!fs.existsSync(src)) return copied;
  if (!fs.existsSync(dest)) fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copied += copyDirRecursiveSync(srcPath, destPath);
    } else if (!fs.existsSync(destPath)) {
      fs.copyFileSync(srcPath, destPath);
      copied++;
    }
  }
  return copied;
}

function dehydrateProjectData(val) {
  if (Array.isArray(val)) return val.map(dehydrateProjectData);
  if (val && typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = dehydrateProjectData(v);
    }
    return out;
  }
  if (typeof val === 'string') {
    const norm = val.replace(/\\/g, '/');
    const normUp = UPLOADS_DIR.replace(/\\/g, '/');
    const normEl = ELEMENTS_DIR.replace(/\\/g, '/');
    const normOut = OUTPUT_DIR.replace(/\\/g, '/');
    const isWin = process.platform === 'win32';
    const startsWithDir = (str, dir) =>
      isWin ? str.toLowerCase().startsWith(dir.toLowerCase() + '/') : str.startsWith(dir + '/');
    if (startsWithDir(norm, normUp)) return `studiocut://uploads/${norm.slice(normUp.length + 1)}`;
    if (startsWithDir(norm, normEl)) return `studiocut://elements/${norm.slice(normEl.length + 1)}`;
    if (startsWithDir(norm, normOut)) return `studiocut://output/${norm.slice(normOut.length + 1)}`;
  }
  return val;
}

function rehydrateProjectData(val) {
  if (Array.isArray(val)) return val.map(rehydrateProjectData);
  if (val && typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = rehydrateProjectData(v);
    }
    const isWin = process.platform === 'win32';
    const startsWithDir = (str, dir) =>
      isWin ? str.toLowerCase().startsWith(dir.toLowerCase() + '/') : str.startsWith(dir + '/');
    const syncPair = (pathKey, urlKey) => {
      const pVal = typeof out[pathKey] === 'string' ? out[pathKey] : '';
      const uVal = typeof out[urlKey] === 'string' ? out[urlKey] : '';
      if (pVal) {
        const normP = pVal.replace(/\\/g, '/');
        const normUp = UPLOADS_DIR.replace(/\\/g, '/');
        const normEl = ELEMENTS_DIR.replace(/\\/g, '/');
        if (startsWithDir(normP, normUp) && (!uVal || uVal.startsWith('blob:') || /^https?:\/\//i.test(uVal))) {
          const rel = normP.slice(normUp.length + 1).split('/').map(encodeURIComponent).join('/');
          out[urlKey] = `/media/${rel}`;
        } else if (startsWithDir(normP, normEl) && (!uVal || uVal.startsWith('blob:') || /^https?:\/\//i.test(uVal))) {
          const rel = normP.slice(normEl.length + 1).split('/').map(encodeURIComponent).join('/');
          out[urlKey] = `/elements/${rel}`;
        }
      }
      if (uVal && (!pVal || !fs.existsSync(pVal))) {
        const cleanU = uVal.split('?')[0];
        if (cleanU.startsWith('/media/')) {
          const fname = decodeURIComponent(cleanU.slice('/media/'.length));
          const candidate = path.join(UPLOADS_DIR, fname);
          if (fs.existsSync(candidate)) out[pathKey] = candidate;
        } else if (cleanU.startsWith('/elements/')) {
          const fname = decodeURIComponent(cleanU.slice('/elements/'.length));
          const candidate = path.join(ELEMENTS_DIR, fname);
          if (fs.existsSync(candidate)) out[pathKey] = candidate;
        }
      }
    };
    syncPair('videoPath', 'videoUrl');
    syncPair('originalVideoPath', 'originalVideoUrl');
    syncPair('path', 'url');
    return out;
  }
  if (typeof val === 'string') {
    if (val.startsWith('studiocut://uploads/')) {
      return path.join(UPLOADS_DIR, val.slice('studiocut://uploads/'.length));
    }
    if (val.startsWith('studiocut://elements/')) {
      return path.join(ELEMENTS_DIR, val.slice('studiocut://elements/'.length));
    }
    if (val.startsWith('studiocut://output/')) {
      return path.join(OUTPUT_DIR, val.slice('studiocut://output/'.length));
    }
    // Cross-PC legacy fallback: if an absolute path from another PC doesn't exist locally, re-link by subfolder
    const legacyMatch = val.match(/[\\/](uploads|elements|output)[\\/]([^\\/]+)$/i);
    if (legacyMatch && !fs.existsSync(val)) {
      const folder = legacyMatch[1].toLowerCase();
      const fname = legacyMatch[2];
      const base = folder === 'uploads' ? UPLOADS_DIR : folder === 'elements' ? ELEMENTS_DIR : OUTPUT_DIR;
      const candidate = path.join(base, fname);
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return val;
}

app.get('/api/workspace', (req, res) => {
  res.json({
    workspaceDir: USER_DATA_DIR,
    defaultDir: DEFAULT_DATA_DIR,
    isCustom: path.resolve(USER_DATA_DIR) !== path.resolve(DEFAULT_DATA_DIR),
    suggestions: detectCloudWorkspaceSuggestions()
  });
});

app.get('/api/workspace/pick-folder', (req, res) => {
  if (process.platform !== 'win32') {
    return res.json({ cancelled: true });
  }
  const psScript = `Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description = 'Escolha a pasta sincronizada (OneDrive / Google Drive) para os projetos do StudioCut'; $d.ShowNewFolderButton = $true; if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $d.SelectedPath }`;
  exec(`powershell -NoProfile -STA -Command "${psScript.replace(/"/g, '\\"')}"`, (err, stdout) => {
    const picked = String(stdout || '').trim();
    if (err || !picked) return res.json({ cancelled: true });
    return res.json({ cancelled: false, path: picked });
  });
});

app.post('/api/workspace', (req, res) => {
  try {
    const { workspaceDir, migrateExisting = true } = req.body || {};
    const prevDir = USER_DATA_DIR;
    const targetDir = (!workspaceDir || workspaceDir === 'default')
      ? DEFAULT_DATA_DIR
      : path.resolve(String(workspaceDir).trim());

    let migratedCount = 0;
    if (migrateExisting && path.resolve(targetDir) !== path.resolve(prevDir)) {
      if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });
      migratedCount += copyDirRecursiveSync(path.join(prevDir, 'projects'), path.join(targetDir, 'projects'));
      migratedCount += copyDirRecursiveSync(path.join(prevDir, 'uploads'), path.join(targetDir, 'uploads'));
      migratedCount += copyDirRecursiveSync(path.join(prevDir, 'elements'), path.join(targetDir, 'elements'));
    }

    const isDefault = path.resolve(targetDir) === path.resolve(DEFAULT_DATA_DIR);
    fs.writeFileSync(
      WORKSPACE_CONFIG_FILE,
      JSON.stringify({ workspaceDir: isDefault ? null : targetDir }, null, 2),
      'utf8'
    );
    applyWorkspaceDir(targetDir);
    console.log(`[StudioCut] Workspace alterado para: ${USER_DATA_DIR} (${migratedCount} arquivos migrados)`);
    return res.json({
      ok: true,
      workspaceDir: USER_DATA_DIR,
      isCustom: !isDefault,
      migratedCount
    });
  } catch (err) {
    console.error('Erro ao alterar workspace:', err);
    return res.status(500).json({ error: err.message || 'Falha ao configurar pasta de trabalho.' });
  }
});

// ============================================================
// PROJECTS & AUTO-SAVE ENDPOINTS
// ============================================================

function sanitizeProjectId(raw) {
  return String(raw || 'projeto')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64) || `projeto_${Date.now()}`;
}

// Auto-save routes MUST be defined before /api/projects/:id
app.get('/api/projects/autosave', (req, res) => {
  try {
    if (!fs.existsSync(AUTOSAVE_FILE)) {
      return res.json({ exists: false });
    }
    const raw = fs.readFileSync(AUTOSAVE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed?.data) parsed.data = rehydrateProjectData(parsed.data);
    res.json({ exists: true, ...parsed });
  } catch (err) {
    console.error('Erro ao ler autosave:', err);
    res.status(500).json({ error: 'Falha ao ler rascunho automático.' });
  }
});

app.post('/api/projects/autosave', (req, res) => {
  try {
    const { projectId = null, projectName = 'Sem título', data } = req.body || {};
    if (!data) {
      return res.status(400).json({ error: 'Dados do projeto ausentes.' });
    }
    const payload = {
      projectId,
      projectName,
      updatedAt: new Date().toISOString(),
      data: dehydrateProjectData(data)
    };
    fs.writeFileSync(AUTOSAVE_FILE, JSON.stringify(payload, null, 2), 'utf8');
    res.json({ ok: true, updatedAt: payload.updatedAt });
  } catch (err) {
    console.error('Erro ao salvar autosave:', err);
    res.status(500).json({ error: 'Falha ao salvar rascunho automático.' });
  }
});

app.delete('/api/projects/autosave', (req, res) => {
  try {
    if (fs.existsSync(AUTOSAVE_FILE)) {
      fs.unlinkSync(AUTOSAVE_FILE);
    }
    res.json({ ok: true });
  } catch (err) {
    console.error('Erro ao limpar autosave:', err);
    res.status(500).json({ error: 'Falha ao limpar rascunho.' });
  }
});

app.get('/api/projects', (req, res) => {
  try {
    if (!fs.existsSync(PROJECTS_DIR)) {
      return res.json({ projects: [] });
    }
    const files = fs.readdirSync(PROJECTS_DIR).filter(
      (f) => f.endsWith('.json') && f !== '_autosave_temp.json'
    );
    const projects = [];
    for (const file of files) {
      try {
        const raw = fs.readFileSync(path.join(PROJECTS_DIR, file), 'utf8');
        const parsed = JSON.parse(raw);
        const data = parsed.data || {};
        projects.push({
          id: parsed.id || file.replace(/\.json$/, ''),
          name: parsed.name || file.replace(/\.json$/, ''),
          updatedAt: parsed.updatedAt || fs.statSync(path.join(PROJECTS_DIR, file)).mtime.toISOString(),
          lastOpenedAt: parsed.lastOpenedAt || null,
          duration: Number(data.duration) || 0,
          clipCount: Array.isArray(data.clips) ? data.clips.length : 0,
          targetAspect: data.targetAspect || '9:16'
        });
      } catch (e) {
        // Ignore corrupted file
      }
    }
    projects.sort((a, b) => {
      const bTime = Math.max(new Date(b.lastOpenedAt || 0).getTime() || 0, new Date(b.updatedAt || 0).getTime() || 0);
      const aTime = Math.max(new Date(a.lastOpenedAt || 0).getTime() || 0, new Date(a.updatedAt || 0).getTime() || 0);
      return bTime - aTime;
    });
    res.json({ projects });
  } catch (err) {
    console.error('Erro ao listar projetos:', err);
    res.status(500).json({ error: 'Falha ao listar projetos.' });
  }
});

app.post('/api/projects', (req, res) => {
  try {
    const { id, name, data } = req.body || {};
    const cleanName = String(name || '').trim() || 'Projeto sem título';
    const safeId = id ? sanitizeProjectId(id) : sanitizeProjectId(cleanName);
    if (!data) {
      return res.status(400).json({ error: 'Dados do projeto ausentes.' });
    }
    const nowIso = new Date().toISOString();
    const payload = {
      id: safeId,
      name: cleanName,
      updatedAt: nowIso,
      lastOpenedAt: nowIso,
      data: dehydrateProjectData(data)
    };
    const filePath = path.join(PROJECTS_DIR, `${safeId}.json`);
    fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf8');
    googleDrive.scheduleAutoSync(getSyncDirs);
    res.json({ ok: true, id: safeId, name: cleanName, updatedAt: payload.updatedAt });
  } catch (err) {
    console.error('Erro ao salvar projeto:', err);
    res.status(500).json({ error: 'Falha ao salvar projeto.' });
  }
});

app.get('/api/projects/:id', (req, res) => {
  try {
    const safeId = sanitizeProjectId(req.params.id);
    const filePath = path.join(PROJECTS_DIR, `${safeId}.json`);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'Projeto não encontrado.' });
    }
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    try {
      parsed.lastOpenedAt = new Date().toISOString();
      fs.writeFileSync(filePath, JSON.stringify(parsed, null, 2), 'utf8');
      googleDrive.scheduleAutoSync(getSyncDirs);
    } catch {}
    if (parsed?.data) parsed.data = rehydrateProjectData(parsed.data);
    res.json(parsed);
  } catch (err) {
    console.error('Erro ao abrir projeto:', err);
    res.status(500).json({ error: 'Falha ao abrir projeto.' });
  }
});

app.delete('/api/projects/:id', (req, res) => {
  try {
    const safeId = sanitizeProjectId(req.params.id);
    const filePath = path.join(PROJECTS_DIR, `${safeId}.json`);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
    res.json({ ok: true });
  } catch (err) {
    console.error('Erro ao excluir projeto:', err);
    res.status(500).json({ error: 'Falha ao excluir projeto.' });
  }
});

// Save generated vector shape / emoji / wallpaper PNG to ELEMENTS_DIR (kept separate from external Media Pool)
app.post('/api/elements/save', (req, res) => {
  try {
    const { dataUrl, name = 'objeto', overwriteFilename = null } = req.body || {};
    if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/png;base64,')) {
      return res.status(400).json({ error: 'Imagem PNG inválida.' });
    }
    const base64Data = dataUrl.replace(/^data:image\/png;base64,/, '');
    const safeName = String(name)
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 32) || 'objeto';
    const cleanOverwrite = overwriteFilename ? path.basename(String(overwriteFilename)) : '';
    const filename = (cleanOverwrite && /^[a-zA-Z0-9_.-]+\.png$/i.test(cleanOverwrite))
      ? cleanOverwrite
      : `${safeName}_${Date.now()}.png`;
    const filePath = path.join(ELEMENTS_DIR, filename);
    fs.writeFileSync(filePath, Buffer.from(base64Data, 'base64'));
    googleDrive.scheduleAutoSync(getSyncDirs);
    res.json({
      success: true,
      filename,
      path: filePath,
      url: `/elements/${encodeURIComponent(filename)}?v=${Date.now()}`
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================
// GOOGLE ACCOUNT & GOOGLE DRIVE SYNC ENDPOINTS
// ============================================================

app.get('/api/google-auth/status', (req, res) => {
  res.json(googleDrive.getPublicStatus());
});

app.post('/api/google-auth/config', (req, res) => {
  try {
    const { clientId, clientSecret } = req.body || {};
    googleDrive.saveClientCredentials(clientId, clientSecret);
    res.json({ ok: true, ...googleDrive.getPublicStatus() });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

function getOAuthRedirectUri(req) {
  const host = req.get('x-forwarded-host') || req.get('host') || `127.0.0.1:${activePort}`;
  const proto = req.get('x-forwarded-proto') || req.protocol || 'http';
  if (/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host)) {
    const portMatch = host.match(/:(\d+)$/);
    const p = portMatch ? portMatch[1] : activePort;
    return `http://127.0.0.1:${p}/api/google-auth/callback`;
  }
  return `${proto}://${host}/api/google-auth/callback`;
}

app.post('/api/google-auth/login', (req, res) => {
  try {
    const redirectUri = getOAuthRedirectUri(req);
    const authUrl = googleDrive.createAuthUrl(redirectUri);
    if (process.platform === 'win32') {
      exec(`start "" "${authUrl}"`);
    } else if (process.platform === 'darwin') {
      exec(`open "${authUrl}"`);
    } else {
      exec(`xdg-open "${authUrl}"`);
    }
    res.json({ ok: true, authUrl });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/google-auth/callback', async (req, res) => {
  try {
    const redirectUri = getOAuthRedirectUri(req);
    const account = await googleDrive.handleOAuthCallback(req.query || {}, redirectUri);
    applyWorkspaceDir(account.workspaceDir);
    // Trigger initial background sync for this Google account
    googleDrive.syncNow(getSyncDirs).catch((err) => {
      console.warn('[GoogleAuth] Sincronização inicial falhou:', err.message);
    });
    res.send(`<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="utf-8"><title>StudioCut - Login Google</title></head>
<body style="background:#0f172a;color:#f8fafc;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;">
  <div style="text-align:center;background:#1e293b;padding:32px 40px;border-radius:16px;border:1px solid #334155;max-width:420px;">
    <h2 style="margin:0 0 12px;color:#34d399;">Conta Google conectada!</h2>
    <p style="margin:0 0 8px;color:#cbd5e1;">Conectado como <strong>${account.email}</strong></p>
    <p style="margin:0;font-size:13px;color:#94a3b8;">Você já pode fechar esta aba e voltar para o StudioCut.</p>
  </div>
</body>
</html>`);
  } catch (err) {
    res.status(400).send(`<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="utf-8"><title>StudioCut - Erro no Login</title></head>
<body style="background:#0f172a;color:#f8fafc;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;">
  <div style="text-align:center;background:#1e293b;padding:32px 40px;border-radius:16px;border:1px solid #7f1d1d;max-width:440px;">
    <h2 style="margin:0 0 12px;color:#f87171;">Não foi possível conectar</h2>
    <p style="margin:0;color:#fca5a5;">${err.message}</p>
  </div>
</body>
</html>`);
  }
});

app.post('/api/google-auth/switch', (req, res) => {
  try {
    const { accountId } = req.body || {};
    const account = googleDrive.switchAccount(accountId);
    applyWorkspaceDir(account.workspaceDir);
    googleDrive.syncNow(getSyncDirs).catch(() => {});
    res.json({ ok: true, ...googleDrive.getPublicStatus() });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/google-auth/logout', (req, res) => {
  try {
    const { accountId = null, remove = false } = req.body || {};
    googleDrive.logout(accountId, !!remove);
    let fallbackDir = DEFAULT_DATA_DIR;
    try {
      if (fs.existsSync(WORKSPACE_CONFIG_FILE)) {
        const cfg = JSON.parse(fs.readFileSync(WORKSPACE_CONFIG_FILE, 'utf8'));
        if (cfg?.workspaceDir) fallbackDir = path.resolve(cfg.workspaceDir);
      }
    } catch {}
    const nextActive = googleDrive.getActiveAccount();
    applyWorkspaceDir(nextActive?.workspaceDir || fallbackDir);
    res.json({ ok: true, ...googleDrive.getPublicStatus() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/google-auth/sync', async (req, res) => {
  try {
    const syncStatus = await googleDrive.syncNow(getSyncDirs);
    res.json({ ok: true, syncStatus });
  } catch (err) {
    res.status(500).json({ error: err.message, syncStatus: googleDrive.syncStatus });
  }
});

app.post('/api/google-auth/import-local', async (req, res) => {
  try {
    const active = googleDrive.getActiveAccount();
    if (!active) {
      return res.status(400).json({ error: 'Conecte uma conta Google primeiro.' });
    }
    // Pull latest remote files from Drive first so older local copies never overwrite newer cloud versions
    try {
      await googleDrive.syncNow(getSyncDirs);
    } catch {}

    const sources = [DEFAULT_DATA_DIR];
    try {
      if (fs.existsSync(WORKSPACE_CONFIG_FILE)) {
        const cfg = JSON.parse(fs.readFileSync(WORKSPACE_CONFIG_FILE, 'utf8'));
        if (cfg?.workspaceDir) sources.unshift(path.resolve(cfg.workspaceDir));
      }
    } catch {}

    let copiedCount = 0;
    const targetDirs = { projects: PROJECTS_DIR, uploads: UPLOADS_DIR, elements: ELEMENTS_DIR };

    for (const srcRoot of sources) {
      if (!srcRoot || path.resolve(srcRoot) === path.resolve(USER_DATA_DIR)) continue;
      for (const [sub, destDir] of Object.entries(targetDirs)) {
        const srcSub = path.join(srcRoot, sub);
        if (!fs.existsSync(srcSub)) continue;
        if (!fs.existsSync(destDir)) fs.mkdirSync(destDir, { recursive: true });
        for (const entry of fs.readdirSync(srcSub, { withFileTypes: true })) {
          if (!entry.isFile()) continue;
          const sp = path.join(srcSub, entry.name);
          const dp = path.join(destDir, entry.name);
          if (!fs.existsSync(dp)) {
            fs.copyFileSync(sp, dp);
            try {
              const st = fs.statSync(sp);
              fs.utimesSync(dp, st.atime, st.mtime);
            } catch {}
            copiedCount++;
          }
        }
      }
    }

    if (copiedCount > 0) {
      googleDrive.scheduleAutoSync(getSyncDirs);
    }
    res.json({ ok: true, copiedCount });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================
// LIGHTWEIGHT APP AUTO-UPDATER (app.asar delta patch)
// ============================================================

const RELEASE_MANIFEST_URL = 'https://falvesf.github.io/studiocut/release.json';

function readLocalBuildInfo() {
  const infoPath = path.join(ROOT_DIR, 'build_info.json');
  if (!fs.existsSync(infoPath)) return { version: '1.0.0', buildId: null };
  try {
    const raw = fs.readFileSync(infoPath, 'utf8').replace(/^\uFEFF/, '');
    return JSON.parse(raw);
  } catch {
    return { version: '1.0.0', buildId: null };
  }
}

app.get('/api/app-update/check', async (req, res) => {
  try {
    const localInfo = readLocalBuildInfo();
    const targetAsar = process.resourcesPath ? path.join(process.resourcesPath, 'app.asar') : null;
    const isPackaged = Boolean(targetAsar && fs.existsSync(targetAsar));

    const manifestRes = await fetch(`${RELEASE_MANIFEST_URL}?t=${Date.now()}`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!manifestRes.ok) {
      return res.json({ updateAvailable: false, isPackaged, localBuildId: localInfo.buildId });
    }
    const remote = await manifestRes.json();
    const remoteBuildId = remote.patchBuildId || null;
    const hasPatch = Boolean(remoteBuildId && remote.patchUrl && remote.patchSha256);

    let updateAvailable = false;
    if (hasPatch) {
      if (!localInfo.buildId) {
        updateAvailable = isPackaged;
      } else {
        updateAvailable = new Date(remoteBuildId).getTime() > new Date(localInfo.buildId).getTime();
      }
    }

    res.json({
      updateAvailable,
      isPackaged,
      version: remote.version || localInfo.version || '1.0.0',
      localBuildId: localInfo.buildId,
      remoteBuildId,
      patchSizeBytes: remote.patchSizeBytes || 0,
      patchUrl: remote.patchUrl || null,
    });
  } catch (err) {
    res.json({ updateAvailable: false, error: err.message });
  }
});

app.post('/api/app-update/apply', async (req, res) => {
  try {
    const manifestRes = await fetch(`${RELEASE_MANIFEST_URL}?t=${Date.now()}`, {
      signal: AbortSignal.timeout(10000),
    });
    if (!manifestRes.ok) {
      return res.status(502).json({ error: 'Não foi possível consultar o servidor de atualizações.' });
    }
    const remote = await manifestRes.json();
    if (!remote.patchUrl || !remote.patchSha256) {
      return res.status(404).json({ error: 'Nenhum pacote de atualização leve disponível.' });
    }

    let dlRes = await fetch(remote.patchUrl, { redirect: 'follow', signal: AbortSignal.timeout(120000) });
    if (!dlRes.ok) {
      return res.status(502).json({ error: `Falha ao baixar atualização (${dlRes.status}).` });
    }

    let contentType = dlRes.headers.get('content-type') || '';
    let rawBuf = Buffer.from(await dlRes.arrayBuffer());

    // Handle Google Drive confirmation HTML if present
    if (contentType.includes('text/html') && remote.patchFileId) {
      const html = rawBuf.toString('utf8');
      const confirmMatch = html.match(/confirm=([0-9A-Za-z_+-]+)/);
      const uuidMatch = html.match(/uuid=([0-9A-Za-z_+-]+)/);
      const retryUrl = `https://drive.usercontent.google.com/download?id=${remote.patchFileId}&export=download&confirm=${confirmMatch?.[1] || 't'}${uuidMatch ? `&uuid=${uuidMatch[1]}` : ''}`;
      dlRes = await fetch(retryUrl, { redirect: 'follow', signal: AbortSignal.timeout(120000) });
      if (!dlRes.ok) {
        return res.status(502).json({ error: `Falha ao baixar atualização do Drive (${dlRes.status}).` });
      }
      rawBuf = Buffer.from(await dlRes.arrayBuffer());
    }

    const asarBuf = zlib.gunzipSync(rawBuf);
    const actualHash = crypto.createHash('sha256').update(asarBuf).digest('hex');
    if (actualHash !== remote.patchSha256) {
      return res.status(400).json({ error: 'Arquivo de atualização corrompido (SHA-256 inválido).' });
    }

    const updateDir = path.join(DEFAULT_DATA_DIR, 'update');
    if (!fs.existsSync(updateDir)) fs.mkdirSync(updateDir, { recursive: true });
    const newAsarPath = path.join(updateDir, 'app.asar.new');
    fs.writeFileSync(newAsarPath, asarBuf);

    const targetAsar = process.resourcesPath ? path.join(process.resourcesPath, 'app.asar') : null;
    const isPackaged = Boolean(targetAsar && fs.existsSync(targetAsar));

    if (!isPackaged) {
      return res.json({
        ok: true,
        restarting: false,
        message: 'Patch validado com sucesso (em modo dev, o app.asar não é substituído).'
      });
    }

    const cmdPath = path.join(updateDir, 'apply_update.cmd');
    const exePath = process.execPath;
    const cmdContent = `@echo off\r\ntimeout /t 2 /nobreak >nul\r\n:waitloop\r\ncopy /y "${newAsarPath}" "${targetAsar}" >nul 2>&1\r\nif errorlevel 1 (\r\n  timeout /t 1 /nobreak >nul\r\n  goto waitloop\r\n)\r\ndel /f /q "${newAsarPath}" >nul 2>&1\r\nstart "" "${exePath}"\r\n`;
    fs.writeFileSync(cmdPath, cmdContent, 'utf8');

    const child = spawn('cmd.exe', ['/c', cmdPath], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();

    res.json({ ok: true, restarting: true });
    setTimeout(() => process.exit(0), 500);
  } catch (err) {
    console.error('[AppUpdate] Erro ao aplicar atualização:', err);
    res.status(500).json({ error: err.message });
  }
});

// SPA fallback for frontend routes
app.use((req, res, next) => {
  if (req.method !== 'GET') return next();
  if (req.path.startsWith('/api') || req.path.startsWith('/media') || req.path.startsWith('/elements') || req.path.startsWith('/output')) {
    return next();
  }
  const indexPath = path.join(DIST_DIR, 'index.html');
  if (fs.existsSync(indexPath)) {
    return res.sendFile(indexPath);
  }
  next();
});

export function startServer(listenPort = process.env.PORT ? Number(process.env.PORT) : PORT) {
  return new Promise((resolve, reject) => {
    const srv = app.listen(listenPort, () => {
      srv.requestTimeout = 0;
      srv.timeout = 0;
      const addr = srv.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : listenPort;
      activePort = actualPort;
      console.log(`Servidor StudioCut rodando em http://localhost:${actualPort}`);
      loadOrCalibrateHardwareProfile(DEFAULT_DATA_DIR).catch(() => {});
      setTimeout(() => { warmupLamaWorker().catch(() => {}); }, 2500);
      resolve({ server: srv, port: actualPort });
    });
    srv.on('error', reject);
  });
}

if (!process.env.STUDIOCUT_EMBEDDED) {
  startServer();
}
