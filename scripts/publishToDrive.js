import fs from 'fs';
import path from 'path';
import os from 'os';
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

function findSetupInstaller(releaseDir) {
  if (!fs.existsSync(releaseDir)) return null;
  const files = fs
    .readdirSync(releaseDir)
    .filter((f) => /^StudioCut\s+Setup.*\.exe$/i.test(f))
    .map((f) => {
      const fullPath = path.join(releaseDir, f);
      return { name: f, path: fullPath, mtime: fs.statSync(fullPath).mtimeMs, size: fs.statSync(fullPath).size };
    })
    .sort((a, b) => b.mtime - a.mtime);
  return files[0] || null;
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
    console.warn(`[PublishDrive] Aviso ao definir permissão pública: ${txt}`);
  }
}

async function main() {
  const shouldBuild = process.argv.includes('--build');
  if (shouldBuild) {
    console.log('[PublishDrive] Compilando Setup do StudioCut (npm run dist:win)...');
    execSync('npm run dist:win', { cwd: ROOT_DIR, stdio: 'inherit' });
  }

  const releaseDir = path.join(ROOT_DIR, 'release');
  const installer = findSetupInstaller(releaseDir);
  if (!installer) {
    console.error('[PublishDrive] Nenhum instalador "StudioCut Setup *.exe" encontrado em release/.');
    console.error('Execute "npm run dist:win" primeiro ou rode "node scripts/publishToDrive.js --build".');
    process.exit(1);
  }

  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
  const defaultDataDir = getDefaultDataDir();
  const drive = new GoogleDriveManager(defaultDataDir);
  const account = drive.getActiveAccount();
  if (!account) {
    console.error('[PublishDrive] Nenhuma conta Google conectada no StudioCut.');
    console.error('Abra o StudioCut, entre com sua conta Google em Projetos e tente novamente.');
    process.exit(1);
  }

  console.log(`[PublishDrive] Conta Google ativa: ${account.email}`);
  console.log(`[PublishDrive] Arquivo encontrado: ${installer.name} (${(installer.size / (1024 * 1024)).toFixed(1)} MB)`);

  const token = await drive.getValidAccessToken(account.id);
  const folderId = await drive.findOrCreateFolder(token, 'StudioCut Releases');
  const existingFiles = await drive.listFolderFiles(token, folderId);

  const remoteName = 'StudioCut-Setup-Latest.exe';
  const existing = existingFiles.find((f) => f.name === remoteName);

  console.log(
    existing
      ? `[PublishDrive] Atualizando versão existente no Drive (ID: ${existing.id})...`
      : `[PublishDrive] Enviando novo instalador para a pasta "StudioCut Releases" no Drive...`
  );

  const uploaded = await drive.uploadFileResumable(
    token,
    folderId,
    installer.path,
    remoteName,
    existing ? existing.id : null
  );

  const fileId = uploaded?.id || existing?.id;
  if (!fileId) {
    throw new Error('Não foi possível obter o ID do arquivo no Google Drive.');
  }

  await ensureAnyoneReaderPermission(token, fileId);

  const downloadUrl = `https://drive.google.com/uc?export=download&id=${fileId}`;
  const viewUrl = `https://drive.google.com/file/d/${fileId}/view?usp=sharing`;

  const releaseMeta = {
    version: pkg.version || '1.0.0',
    fileName: installer.name,
    remoteName,
    fileId,
    sizeBytes: installer.size,
    updatedAt: new Date().toISOString(),
    downloadUrl,
    viewUrl,
  };

  const releaseJsonPath = path.join(ROOT_DIR, 'docs', 'release.json');
  let prevMeta = {};
  if (fs.existsSync(releaseJsonPath)) {
    try {
      prevMeta = JSON.parse(fs.readFileSync(releaseJsonPath, 'utf8'));
    } catch {}
  }
  const mergedMeta = { ...prevMeta, ...releaseMeta };
  fs.writeFileSync(releaseJsonPath, JSON.stringify(mergedMeta, null, 2), 'utf8');

  console.log('\n[PublishDrive] Publicação concluída com sucesso!');
  console.log(`- Link direto (fixo): ${downloadUrl}`);
  console.log(`- Link de visualização: ${viewUrl}`);
  console.log(`- Metadados salvos em: docs/release.json`);
}

main().catch((err) => {
  console.error('[PublishDrive] Erro:', err.message);
  process.exit(1);
});
