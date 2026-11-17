const fs = require('fs');
const path = require('path');
const { buildSync: esbuildSync } = require('esbuild');
const { execSync } = require('child_process');

console.log('--- [1/3] Compiling Server with ESBuild ---');
if (!fs.existsSync('dist-server')) fs.mkdirSync('dist-server', { recursive: true });

esbuildSync({
  entryPoints: [
    'src/server/hardwareDaemon.ts',
    'src/server/nativeScanners.ts',
    'src/server/directoryExplorer.ts',
    'src/server/titleMatch.ts',
    'src/server/metadataProviders.ts',
  ],
  platform: 'node',
  format: 'cjs',
  outdir: 'dist-server',
  outExtension: { '.js': '.cjs' },
  bundle: true,
  packages: 'external',
});

console.log('--- [2/3] Copying PowerShell Daemons & FSE Identity ---');
fs.copyFileSync('src/server/persistentWorker.ps1', 'dist-server/persistentWorker.ps1');
if (!fs.existsSync('fse-identity/AllyDeck.identity.appx') && fs.existsSync('scripts/build-fse-identity.ps1')) {
  try {
    execSync('powershell -NoProfile -ExecutionPolicy Bypass -File scripts/build-fse-identity.ps1', { stdio: 'inherit' });
  } catch (e) {
    console.warn('Warning: could not rebuild fse-identity package:', e.message);
  }
}

console.log('--- [3/3] Building Frontend with Vite ---');
execSync('npx.cmd vite build', { stdio: 'inherit' });

console.log('All builds completed successfully!');
