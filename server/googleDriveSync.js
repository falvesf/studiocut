import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const DEFAULT_REDIRECT_URI = 'http://127.0.0.1:4000/api/google-auth/callback';
const SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
].join(' ');

const CHUNK_SIZE = 4 * 1024 * 1024; // 4 MB chunks for resumable Drive uploads

export class GoogleDriveManager {
  constructor(defaultDataDir) {
    this.defaultDataDir = defaultDataDir;
    this.accountsFile = path.join(defaultDataDir, 'google_accounts.json');
    this.accountsRootDir = path.join(defaultDataDir, 'accounts');
    this.pendingStates = new Map(); // state -> { createdAt, resolve }
    this.syncStatus = {
      syncing: false,
      phase: 'idle',
      detail: '',
      lastSyncAt: null,
      uploadedCount: 0,
      downloadedCount: 0,
      error: null,
    };
    this._syncDebounceTimer = null;
  }

  getClientCredentials() {
    if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
      return {
        clientId: process.env.GOOGLE_CLIENT_ID.trim(),
        clientSecret: process.env.GOOGLE_CLIENT_SECRET.trim(),
      };
    }
    const candidates = [
      path.join(this.defaultDataDir, 'google_oauth.json'),
      process.resourcesPath ? path.join(process.resourcesPath, 'google_oauth.json') : null,
      path.resolve(process.cwd(), 'google_oauth.json'),
    ].filter(Boolean);
    for (const filePath of candidates) {
      if (!fs.existsSync(filePath)) continue;
      try {
        const raw = fs.readFileSync(filePath, 'utf-8').replace(/^\uFEFF/, '');
        const parsed = JSON.parse(raw);
        const installed = parsed.installed || parsed.web || parsed;
        const clientId = (installed.client_id || parsed.clientId || '').trim();
        const clientSecret = (installed.client_secret || parsed.clientSecret || '').trim();
        if (clientId && clientSecret) {
          return { clientId, clientSecret };
        }
      } catch {}
    }
    return { clientId: '', clientSecret: '' };
  }

  hasClientCredentials() {
    const { clientId, clientSecret } = this.getClientCredentials();
    return Boolean(clientId && clientSecret);
  }

  saveClientCredentials(clientId, clientSecret) {
    const cleanId = String(clientId || '').trim();
    const cleanSecret = String(clientSecret || '').trim();
    if (!cleanId || !cleanSecret) {
      throw new Error('Informe o ID do cliente e a Chave secreta do cliente.');
    }
    if (!fs.existsSync(this.defaultDataDir)) {
      fs.mkdirSync(this.defaultDataDir, { recursive: true });
    }
    const targetPath = path.join(this.defaultDataDir, 'google_oauth.json');
    fs.writeFileSync(
      targetPath,
      JSON.stringify({ client_id: cleanId, client_secret: cleanSecret }, null, 2)
    );
  }

  loadStore() {
    if (!fs.existsSync(this.accountsFile)) {
      return { activeAccountId: null, accounts: {} };
    }
    try {
      const data = JSON.parse(fs.readFileSync(this.accountsFile, 'utf-8'));
      return {
        activeAccountId: data.activeAccountId || null,
        accounts: data.accounts && typeof data.accounts === 'object' ? data.accounts : {},
      };
    } catch {
      return { activeAccountId: null, accounts: {} };
    }
  }

  saveStore(store) {
    if (!fs.existsSync(this.defaultDataDir)) {
      fs.mkdirSync(this.defaultDataDir, { recursive: true });
    }
    fs.writeFileSync(this.accountsFile, JSON.stringify(store, null, 2));
  }

  getActiveAccount() {
    const store = this.loadStore();
    if (!store.activeAccountId || !store.accounts[store.activeAccountId]) return null;
    return store.accounts[store.activeAccountId];
  }

  getPublicStatus() {
    const store = this.loadStore();
    const active = store.activeAccountId ? store.accounts[store.activeAccountId] : null;
    const sanitize = (acc) =>
      acc
        ? {
            id: acc.id,
            email: acc.email,
            name: acc.name,
            picture: acc.picture,
            workspaceDir: acc.workspaceDir,
          }
        : null;

    return {
      oauthConfigured: this.hasClientCredentials(),
      loggedIn: !!active,
      activeAccount: sanitize(active),
      accounts: Object.values(store.accounts).map(sanitize),
      syncStatus: { ...this.syncStatus },
    };
  }

  createAuthUrl(redirectUri = DEFAULT_REDIRECT_URI) {
    const { clientId, clientSecret } = this.getClientCredentials();
    if (!clientId || !clientSecret) {
      throw new Error('Credenciais Google OAuth não configuradas. Clique em "Configurar OAuth" para informar seu Client ID e Client Secret.');
    }
    const ts = Date.now().toString(36);
    const nonce = crypto.randomBytes(12).toString('hex');
    const sig = crypto
      .createHmac('sha256', clientSecret)
      .update(`${ts}.${nonce}`)
      .digest('hex')
      .slice(0, 24);
    const state = `${ts}.${nonce}.${sig}`;
    const finalRedirectUri = redirectUri || DEFAULT_REDIRECT_URI;
    this.pendingStates.set(state, { createdAt: Date.now(), redirectUri: finalRedirectUri });

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: finalRedirectUri,
      response_type: 'code',
      scope: SCOPES,
      access_type: 'offline',
      prompt: 'consent',
      state,
    });

    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  verifyState(state, clientSecret) {
    if (!state || typeof state !== 'string') return false;
    const parts = state.split('.');
    if (parts.length !== 3) return false;
    const [ts, nonce, sig] = parts;
    const createdAt = parseInt(ts, 36);
    if (!Number.isFinite(createdAt) || Date.now() - createdAt > 15 * 60 * 1000) {
      return false;
    }
    const expected = crypto
      .createHmac('sha256', clientSecret)
      .update(`${ts}.${nonce}`)
      .digest('hex')
      .slice(0, 24);
    return sig === expected;
  }

  async handleOAuthCallback({ code, state, error }, fallbackRedirectUri = DEFAULT_REDIRECT_URI) {
    if (error) {
      throw new Error(`Autorização Google cancelada ou negada: ${error}`);
    }
    const { clientId, clientSecret } = this.getClientCredentials();
    if (!code || !this.verifyState(state, clientSecret)) {
      throw new Error('Sessão de login expirada ou inválida. Tente novamente.');
    }
    const pending = this.pendingStates.get(state);
    this.pendingStates.delete(state);
    const finalRedirectUri = pending?.redirectUri || fallbackRedirectUri || DEFAULT_REDIRECT_URI;

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: finalRedirectUri,
        grant_type: 'authorization_code',
      }),
    });

    const tokenData = await tokenRes.json();
    if (!tokenRes.ok || !tokenData.access_token) {
      throw new Error(tokenData.error_description || tokenData.error || 'Falha ao obter token do Google');
    }

    const userRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    const userInfo = await userRes.json();
    if (!userRes.ok || !userInfo.id) {
      throw new Error('Não foi possível obter os dados da conta Google');
    }

    const store = this.loadStore();
    const existing = store.accounts[userInfo.id];
    const safeEmail = (userInfo.email || userInfo.id).replace(/[^a-zA-Z0-9._-]/g, '_');
    const workspaceDir = existing?.workspaceDir || path.join(this.accountsRootDir, safeEmail);
    if (!fs.existsSync(workspaceDir)) {
      fs.mkdirSync(workspaceDir, { recursive: true });
    }

    store.accounts[userInfo.id] = {
      id: userInfo.id,
      email: userInfo.email,
      name: userInfo.name || userInfo.email,
      picture: userInfo.picture || '',
      access_token: tokenData.access_token,
      refresh_token: tokenData.refresh_token || existing?.refresh_token || '',
      expires_at: Date.now() + (Number(tokenData.expires_in) || 3600) * 1000,
      workspaceDir,
    };
    store.activeAccountId = userInfo.id;
    this.saveStore(store);

    return store.accounts[userInfo.id];
  }

  switchAccount(accountId) {
    const store = this.loadStore();
    if (!store.accounts[accountId]) {
      throw new Error('Conta Google não encontrada.');
    }
    store.activeAccountId = accountId;
    this.saveStore(store);
    return store.accounts[accountId];
  }

  logout(accountId = null, removeFromList = false) {
    const store = this.loadStore();
    const targetId = accountId || store.activeAccountId;
    if (removeFromList && targetId && store.accounts[targetId]) {
      delete store.accounts[targetId];
    }
    if (!accountId || store.activeAccountId === targetId) {
      store.activeAccountId = null;
    }
    this.saveStore(store);
  }

  async getValidAccessToken(accountId) {
    const store = this.loadStore();
    const account = store.accounts[accountId];
    if (!account) throw new Error('Conta Google não conectada.');

    if (account.access_token && Date.now() < (account.expires_at || 0) - 60_000) {
      return account.access_token;
    }

    if (!account.refresh_token) {
      throw new Error('Sessão Google expirada. Faça login novamente.');
    }

    const { clientId, clientSecret } = this.getClientCredentials();
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: account.refresh_token,
        grant_type: 'refresh_token',
      }),
    });

    const data = await res.json();
    if (!res.ok || !data.access_token) {
      throw new Error(data.error_description || 'Falha ao renovar acesso do Google Drive.');
    }

    account.access_token = data.access_token;
    account.expires_at = Date.now() + (Number(data.expires_in) || 3600) * 1000;
    store.accounts[accountId] = account;
    this.saveStore(store);
    return account.access_token;
  }

  async findOrCreateFolder(token, name, parentId = null) {
    const qParts = [
      `name = '${name.replace(/'/g, "\\'")}'`,
      `mimeType = 'application/vnd.google-apps.folder'`,
      'trashed = false',
    ];
    if (parentId) qParts.push(`'${parentId}' in parents`);

    const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
      qParts.join(' and ')
    )}&fields=files(id,name)&spaces=drive`;

    const searchRes = await fetch(searchUrl, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const searchData = await searchRes.json();
    if (!searchRes.ok) {
      throw new Error(searchData.error?.message || `Erro ao buscar pasta ${name} no Drive`);
    }
    if (searchData.files && searchData.files.length > 0) {
      return searchData.files[0].id;
    }

    const createRes = await fetch('https://www.googleapis.com/drive/v3/files', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name,
        mimeType: 'application/vnd.google-apps.folder',
        ...(parentId ? { parents: [parentId] } : {}),
      }),
    });
    const createData = await createRes.json();
    if (!createRes.ok || !createData.id) {
      throw new Error(createData.error?.message || `Erro ao criar pasta ${name} no Drive`);
    }
    return createData.id;
  }

  async listFolderFiles(token, folderId) {
    const files = [];
    let pageToken = '';
    do {
      const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
        `'${folderId}' in parents and trashed = false and mimeType != 'application/vnd.google-apps.folder'`
      )}&fields=nextPageToken,files(id,name,md5Checksum,modifiedTime,size)&pageSize=1000${
        pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''
      }`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error?.message || 'Erro ao listar arquivos do Google Drive');
      }
      if (Array.isArray(data.files)) files.push(...data.files);
      pageToken = data.nextPageToken || '';
    } while (pageToken);
    return files;
  }

  computeFileMd5(filePath) {
    const hash = crypto.createHash('md5');
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.allocUnsafe(1024 * 1024);
    try {
      let bytesRead = 0;
      while ((bytesRead = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
        hash.update(buf.subarray(0, bytesRead));
      }
    } finally {
      fs.closeSync(fd);
    }
    return hash.digest('hex');
  }

  async uploadFileResumable(token, folderId, filePath, fileName, existingFileId = null) {
    const stat = fs.statSync(filePath);
    const totalSize = stat.size;

    const initUrl = existingFileId
      ? `https://www.googleapis.com/upload/drive/v3/files/${existingFileId}?uploadType=resumable`
      : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable';

    const initRes = await fetch(initUrl, {
      method: existingFileId ? 'PATCH' : 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Length': String(totalSize),
      },
      body: JSON.stringify(
        existingFileId ? { name: fileName } : { name: fileName, parents: [folderId] }
      ),
    });

    if (!initRes.ok) {
      const errText = await initRes.text();
      throw new Error(`Falha ao iniciar upload de ${fileName}: ${errText}`);
    }

    const uploadUrl = initRes.headers.get('location');
    if (!uploadUrl) {
      throw new Error(`URL de upload resumable ausente para ${fileName}`);
    }

    if (totalSize === 0) {
      const emptyRes = await fetch(uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Length': '0' },
      });
      if (!emptyRes.ok) throw new Error(`Falha ao enviar arquivo vazio ${fileName}`);
      return await emptyRes.json();
    }

    const fd = fs.openSync(filePath, 'r');
    try {
      let offset = 0;
      while (offset < totalSize) {
        const end = Math.min(offset + CHUNK_SIZE, totalSize);
        const len = end - offset;
        const buf = Buffer.allocUnsafe(len);
        fs.readSync(fd, buf, 0, len, offset);

        const putRes = await fetch(uploadUrl, {
          method: 'PUT',
          headers: {
            'Content-Length': String(len),
            'Content-Range': `bytes ${offset}-${end - 1}/${totalSize}`,
          },
          body: buf,
        });

        if (putRes.status === 308) {
          offset = end;
          continue;
        }
        if (!putRes.ok) {
          const errText = await putRes.text();
          throw new Error(`Falha no upload de ${fileName}: ${errText}`);
        }
        return await putRes.json();
      }
    } finally {
      fs.closeSync(fd);
    }
  }

  async downloadFile(token, fileId, destPath, modifiedTime = null) {
    const res = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      throw new Error(`Falha ao baixar arquivo do Drive (${res.status})`);
    }
    const tmpPath = `${destPath}.tmp`;
    const arrayBuf = await res.arrayBuffer();
    fs.writeFileSync(tmpPath, Buffer.from(arrayBuf));
    fs.renameSync(tmpPath, destPath);
    if (modifiedTime) {
      const dt = new Date(modifiedTime);
      if (!Number.isNaN(dt.getTime())) {
        fs.utimesSync(destPath, dt, dt);
      }
    }
  }

  scheduleAutoSync(getLocalDirsFn) {
    if (!this.getActiveAccount()) return;
    if (this._syncDebounceTimer) clearTimeout(this._syncDebounceTimer);
    this._syncDebounceTimer = setTimeout(() => {
      this.syncNow(getLocalDirsFn).catch((err) => {
        console.warn('[GoogleDriveSync] Auto-sync falhou:', err.message);
      });
    }, 2000);
  }

  async syncNow(getLocalDirsFn) {
    const account = this.getActiveAccount();
    if (!account) {
      throw new Error('Nenhuma conta Google conectada.');
    }
    if (this.syncStatus.syncing) {
      return this.syncStatus;
    }

    this.syncStatus = {
      syncing: true,
      phase: 'connecting',
      detail: `Conectando ao Drive de ${account.email}...`,
      lastSyncAt: this.syncStatus.lastSyncAt,
      uploadedCount: 0,
      downloadedCount: 0,
      error: null,
    };

    try {
      const token = await this.getValidAccessToken(account.id);
      const localDirs = getLocalDirsFn(); // { projectsDir, uploadsDir, elementsDir }

      const rootFolderId = await this.findOrCreateFolder(token, 'StudioCut');
      const folderMap = [
        { key: 'projects', dir: localDirs.projectsDir, extFilter: '.json' },
        { key: 'uploads', dir: localDirs.uploadsDir, extFilter: null },
        { key: 'elements', dir: localDirs.elementsDir, extFilter: null },
      ];

      let uploadedCount = 0;
      let downloadedCount = 0;

      for (const item of folderMap) {
        if (!fs.existsSync(item.dir)) fs.mkdirSync(item.dir, { recursive: true });
        this.syncStatus.phase = `sync_${item.key}`;
        this.syncStatus.detail = `Verificando ${item.key}...`;

        const remoteFolderId = await this.findOrCreateFolder(token, item.key, rootFolderId);
        const remoteFiles = await this.listFolderFiles(token, remoteFolderId);
        const remoteByName = new Map(remoteFiles.map((f) => [f.name, f]));

        const localEntries = fs
          .readdirSync(item.dir, { withFileTypes: true })
          .filter((e) => e.isFile() && !e.name.endsWith('.tmp'))
          .filter((e) => !item.extFilter || e.name.toLowerCase().endsWith(item.extFilter));
        const localByName = new Map(localEntries.map((e) => [e.name, e]));

        // 1. Download missing or newer remote files
        for (const rFile of remoteFiles) {
          if (item.extFilter && !rFile.name.toLowerCase().endsWith(item.extFilter)) continue;
          const localPath = path.join(item.dir, rFile.name);
          if (!fs.existsSync(localPath)) {
            this.syncStatus.detail = `Baixando ${rFile.name}...`;
            await this.downloadFile(token, rFile.id, localPath, rFile.modifiedTime);
            downloadedCount++;
          } else {
            const localStat = fs.statSync(localPath);
            const remoteMtime = new Date(rFile.modifiedTime).getTime();
            const localMtime = localStat.mtimeMs;
            if (remoteMtime - localMtime > 2000) {
              const localMd5 = this.computeFileMd5(localPath);
              if (localMd5 !== rFile.md5Checksum) {
                this.syncStatus.detail = `Atualizando ${rFile.name} do Drive...`;
                await this.downloadFile(token, rFile.id, localPath, rFile.modifiedTime);
                downloadedCount++;
              }
            }
          }
        }

        // 2. Upload new or newer local files
        for (const [name] of localByName) {
          const localPath = path.join(item.dir, name);
          const localStat = fs.statSync(localPath);
          const rFile = remoteByName.get(name);
          if (!rFile) {
            this.syncStatus.detail = `Enviando ${name} para o Drive...`;
            const uploaded = await this.uploadFileResumable(token, remoteFolderId, localPath, name, null);
            if (uploaded?.modifiedTime) {
              const dt = new Date(uploaded.modifiedTime);
              if (!Number.isNaN(dt.getTime())) fs.utimesSync(localPath, dt, dt);
            }
            uploadedCount++;
          } else {
            const remoteMtime = new Date(rFile.modifiedTime).getTime();
            if (localStat.mtimeMs - remoteMtime > 2000) {
              const localMd5 = this.computeFileMd5(localPath);
              if (localMd5 !== rFile.md5Checksum) {
                this.syncStatus.detail = `Enviando atualização de ${name}...`;
                const uploaded = await this.uploadFileResumable(
                  token,
                  remoteFolderId,
                  localPath,
                  name,
                  rFile.id
                );
                if (uploaded?.modifiedTime) {
                  const dt = new Date(uploaded.modifiedTime);
                  if (!Number.isNaN(dt.getTime())) fs.utimesSync(localPath, dt, dt);
                }
                uploadedCount++;
              }
            }
          }
        }
      }

      this.syncStatus = {
        syncing: false,
        phase: 'done',
        detail: `Sincronizado (${uploadedCount} enviado(s), ${downloadedCount} baixado(s))`,
        lastSyncAt: new Date().toISOString(),
        uploadedCount,
        downloadedCount,
        error: null,
      };
      return this.syncStatus;
    } catch (err) {
      this.syncStatus = {
        syncing: false,
        phase: 'error',
        detail: err.message,
        lastSyncAt: this.syncStatus.lastSyncAt,
        uploadedCount: 0,
        downloadedCount: 0,
        error: err.message,
      };
      throw err;
    }
  }
}
