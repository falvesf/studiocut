import fs from 'fs';
import path from 'path';
import os from 'os';
import zlib from 'zlib';
import crypto from 'crypto';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';
import { GoogleDriveManager } from '../server/googleDriveSync.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

function getDefaultDataDir() {
  if (process.env.STUDIOCUT_DATA_DIR) return path.resolve(process.env.STUDIOCUT_DATA_DIR);
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(localAppData, 'StudioCut');
  }
  return path.join(os.homedir(), '.local', 'share', 'StudioCut');
}

async function ensureAnyoneReaderPermission(token, fileId) {
  const res = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}/permissions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ role: 'reader', type: 'anyone' }),
  });
  if (!res.ok) {
    const txt = await res.text();
    console.warn(`[PublishPatch] Aviso ao definir permissão pública: ${txt}`);
  }
}

async function main() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
  const buildId = new Date().toISOString();

  // Write build_info.json so the packaged app.asar knows its exact buildId
  fs.writeFileSync(
    path.join(ROOT_DIR, 'build_info.json'),
    JSON.stringify({ version: pkg.version || '1.0.0', buildId }, null, 2),
    'utf8'
  );

  if (!process.argv.includes('--skip-build')) {
    console.log('[PublishPatch] Compilando frontend e empacotando app.asar...');
    execSync('npm run build', { cwd: ROOT_DIR, stdio: 'inherit' });
    execSync('npx electron-builder --win --dir', { cwd: ROOT_DIR, stdio: 'inherit' });
  }

  const asarPath = path.join(ROOT_DIR, 'release', 'win-unpacked', 'resources', 'app.asar');
  if (!fs.existsSync(asarPath)) {
    throw new Error(`Arquivo não encontrado: ${asarPath}`);
  }

  console.log('[PublishPatch] Comprimindo app.asar...');
  const rawBuf = fs.readFileSync(asarPath);
  const gzBuf = zlib.gzipSync(rawBuf, { level: 9 });
  const sha256 = crypto.createHash('sha256').update(rawBuf).digest('hex');

  const gzPath = path.join(ROOT_DIR, 'release', 'StudioCut-App-Patch.asar.gz');
  fs.writeFileSync(gzPath, gzBuf);

  const drive = new GoogleDriveManager(getDefaultDataDir());
  const account = drive.getActiveAccount();
  if (!account) {
    throw new Error('Nenhuma conta Google conectada no StudioCut. Entre com sua conta Google primeiro.');
  }

  console.log(`[PublishPatch] Enviando patch (${(gzBuf.length / (1024 * 1024)).toFixed(1)} MB) para o Drive de ${account.email}...`);
  const token = await drive.getValidAccessToken(account.id);
  const folderId = await drive.findOrCreateFolder(token, 'StudioCut Releases');
  const existingFiles = await drive.listFolderFiles(token, folderId);

  const remoteName = 'StudioCut-App-Patch.asar.gz';
  const existing = existingFiles.find((f) => f.name === remoteName);
  const uploaded = await drive.uploadFileResumable(
    token,
    folderId,
    gzPath,
    remoteName,
    existing ? existing.id : null
  );

  const patchFileId = uploaded?.id || existing?.id;
  if (!patchFileId) throw new Error('Falha ao obter ID do patch no Google Drive.');

  await ensureAnyoneReaderPermission(token, patchFileId);

  const patchUrl = `https://drive.google.com/uc?export=download&id=${patchFileId}`;
  const releaseJsonPath = path.join(ROOT_DIR, 'docs', 'release.json');
  let prevMeta = {};
  if (fs.existsSync(releaseJsonPath)) {
    try {
      prevMeta = JSON.parse(fs.readFileSync(releaseJsonPath, 'utf8'));
    } catch {}
  }

  const nextMeta = {
    ...prevMeta,
    version: pkg.version || '1.0.0',
    patchBuildId: buildId,
    patchFileId,
    patchUrl,
    patchSizeBytes: gzBuf.length,
    patchSha256: sha256,
    patchUpdatedAt: buildId,
  };

  fs.writeFileSync(releaseJsonPath, JSON.stringify(nextMeta, null, 2), 'utf8');
  console.log('\n[PublishPatch] Atualização leve publicada com sucesso!');
  console.log(`- Build ID: ${buildId}`);
  console.log(`- Tamanho do patch: ${(gzBuf.length / (1024 * 1024)).toFixed(1)} MB`);
  console.log(`- Link direto: ${patchUrl}`);
  console.log(`- Atualizado: docs/release.json (faça Commit & Push para notificar os usuários)`);
}

main().catch((err) => {
  console.error('[PublishPatch] Erro:', err.message);
  process.exit(1);
});
