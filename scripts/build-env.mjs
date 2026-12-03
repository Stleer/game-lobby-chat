import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');

function parseDotEnv(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const content = fs.readFileSync(filePath, 'utf8');
  const vars = {};

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex === -1) continue;

    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    vars[key] = value;
  }

  return vars;
}

function copyRecursive(src, dest) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

const fileEnv = parseDotEnv(path.join(rootDir, '.env'));
const getVar = (name) => process.env[name] || fileEnv[name] || '';

const firebaseEnv = {
  apiKey: getVar('FIREBASE_API_KEY'),
  authDomain: getVar('FIREBASE_AUTH_DOMAIN'),
  databaseURL: getVar('FIREBASE_DATABASE_URL'),
  projectId: getVar('FIREBASE_PROJECT_ID'),
  storageBucket: getVar('FIREBASE_STORAGE_BUCKET'),
  messagingSenderId: getVar('FIREBASE_MESSAGING_SENDER_ID'),
  appId: getVar('FIREBASE_APP_ID')
};

fs.rmSync(distDir, { recursive: true, force: true });
fs.mkdirSync(distDir, { recursive: true });

for (const item of ['index.html', 'css', 'js']) {
  copyRecursive(path.join(rootDir, item), path.join(distDir, item));
}

const envOutput = `// Gerado automaticamente por scripts/build-env.mjs\nwindow.__FIREBASE_ENV__ = ${JSON.stringify(firebaseEnv, null, 2)};\n`;
fs.writeFileSync(path.join(distDir, 'js', 'env.js'), envOutput, 'utf8');

const configured = Boolean(firebaseEnv.apiKey && firebaseEnv.databaseURL);
console.log(
  `[build-env] dist/ gerado com sucesso (${configured ? 'Firebase RTDB configurado' : 'Sem credenciais Firebase — Modo Demo ativo'}).`
);
