// Arquivo padrão quando nenhuma variável de ambiente foi injetada.
// Em produção (Netlify) ou rodando `npm run build`, `scripts/build-env.mjs`
// gera `dist/js/env.js` com os valores do `.env` ou do painel da Netlify.
window.__FIREBASE_ENV__ = {
  apiKey: '',
  authDomain: '',
  databaseURL: '',
  projectId: '',
  storageBucket: '',
  messagingSenderId: '',
  appId: ''
};
