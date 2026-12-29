const { app, BrowserWindow, shell, powerSaveBlocker } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');

// Prevent Chromium from throttling or suspending rendering/SSE streams when window loses focus
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

let mainWindow = null;
let httpServer = null;
let powerSaveId = null;

async function createWindow() {
  process.env.STUDIOCUT_EMBEDDED = '1';

  const serverPath = path.join(__dirname, '..', 'server', 'server.js');
  const { startServer } = await import(pathToFileURL(serverPath).href);
  let server, port;
  try {
    ({ server, port } = await startServer(4000));
  } catch (err) {
    if (err && err.code === 'EADDRINUSE') {
      ({ server, port } = await startServer(0));
    } else {
      throw err;
    }
  }
  httpServer = server;

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    title: 'StudioCut - Editor de Vídeo',
    backgroundColor: '#090b12',
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      backgroundThrottling: false
    }
  });

  mainWindow.maximize();
  await mainWindow.loadURL(`http://127.0.0.1:${port}`);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  try { powerSaveId = powerSaveBlocker.start('prevent-app-suspension'); } catch {}
  createWindow();
});

app.on('window-all-closed', () => {
  if (powerSaveId !== null) {
    try { powerSaveBlocker.stop(powerSaveId); } catch {}
    powerSaveId = null;
  }
  if (httpServer) {
    try { httpServer.close(); } catch {}
    httpServer = null;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});
