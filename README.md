# AETHER LOBBY — Sala de Espera de Jogo com Firebase Realtime Database

Aplicação web feita em **HTML, CSS e JavaScript puro (Vanilla JS)** para simular uma sala de espera multiplayer de jogo com chat tático e sincronização em tempo real via **Firebase Realtime Database**.

## Funcionalidades

- **Navegador de Salas ao Vivo**: liste salas abertas em tempo real, crie uma nova sala com código único (`AET-XXXX`), modo de jogo e limite de vagas, ou entre por código/link de convite (`?room=AET-XXXX`).
- **Esquadrão e Status em Tempo Real**: lista de jogadores conectados com emblema, função (`Atacante`, `Suporte`, `Estrategista`, `Tanque`), coroa de líder (`host`), botão **Estou Pronto** com barra de progresso e remoção automática ao fechar a aba (`onDisconnect`).
- **Contagem Regressiva Sincronizada**: o líder pode iniciar (ou cancelar) a contagem regressiva de 5 segundos sincronizada entre todos os jogadores no lobby.
- **Chat Tático em Tempo Real**: mensagens instantâneas, indicador de *"está digitando..."*, respostas citadas (`reply`), atalhos rápidos (`GG!`, `Bora começar?`, etc.), seletor de emojis e eventos de sistema.
- **Modo Demo Local automático**: caso nenhuma credencial do Firebase esteja configurada ainda, o app funciona localmente entre múltiplas abas do navegador (`BroadcastChannel` + `localStorage`) e permite adicionar bots de teste.

---

## Estrutura do Projeto

```text
game-lobby-chat/
├── index.html              # Estrutura da aplicação e modais
├── css/styles.css          # Estilo dark tático responsivo
├── js/
│   ├── app.js              # Controlador de interface e eventos
│   ├── realtime-adapter.js # Adaptador Firebase RTDB e Modo Demo Local
│   └── env.js              # Template padrão de variáveis de ambiente
├── scripts/
│   └── build-env.mjs       # Injeta .env / Netlify Env Vars em dist/js/env.js
├── database.rules.json     # Regras recomendadas para o Realtime Database
├── .env.example            # Modelo de variáveis do Firebase
├── netlify.toml            # Configuração de build e publicação na Netlify
└── package.json
```

---

## Como Configurar o Firebase Realtime Database

1. Acesse o [Firebase Console](https://console.firebase.google.com/) e crie um projeto.
2. No menu lateral, vá em **Criação > Realtime Database** e clique em **Criar banco de dados** (pode iniciar no modo de teste ou aplicar as regras de `database.rules.json`).
3. Copie a URL do banco (ex.: `https://seu-projeto-default-rtdb.firebaseio.com`).
4. Vá em **Configurações do projeto (⚙) > Seus aplicativos > Web (`</>`)**, registre um app e copie os dados do `firebaseConfig`.
5. Crie um arquivo `.env` na raiz do projeto baseado no `.env.example`:

```env
FIREBASE_API_KEY=sua_api_key
FIREBASE_AUTH_DOMAIN=seu-projeto.firebaseapp.com
FIREBASE_DATABASE_URL=https://seu-projeto-default-rtdb.firebaseio.com
FIREBASE_PROJECT_ID=seu-projeto
FIREBASE_STORAGE_BUCKET=seu-projeto.appspot.com
FIREBASE_MESSAGING_SENDER_ID=1234567890
FIREBASE_APP_ID=1:1234567890:web:abcdef
```

---

## Rodando Localmente

- **Com `.env` configurado**:
  ```bash
  npm run preview
  ```
  Isso executa `scripts/build-env.mjs` (gerando a pasta `dist/` com suas variáveis do `.env`) e sobe um servidor local.

- **Sem `.env` (Modo Demo ou colando as chaves direto na tela)**:
  Basta servir a pasta raiz com qualquer servidor HTTP estático (ex.: `npm run dev` ou extensão Live Server do VS Code). Você também pode clicar em **"Modo Demo Local ⚙"** no canto superior direito da interface e colar seu objeto `firebaseConfig`.

---

## Publicação no GitHub e Netlify

### 1. Subir para o GitHub
```bash
git init
git add .
git commit -m "feat: sistema de sala de espera de jogo com Firebase Realtime Database"
git branch -M main
git remote add origin https://github.com/SEU_USUARIO/SEU_REPOSITORIO.git
git push -u origin main
```
*(O arquivo `.env` e a pasta `dist/` já estão no `.gitignore`, portanto suas chaves locais não vão para o repositório.)*

### 2. Publicar na Netlify
1. Acesse a [Netlify](https://app.netlify.com/) e clique em **Add new site > Import an existing project**.
2. Conecte seu repositório do GitHub.
3. A Netlify lerá automaticamente o `netlify.toml` (`Build command: node scripts/build-env.mjs`, `Publish directory: dist`).
4. Em **Site configuration > Environment variables**, adicione as mesmas variáveis do `.env`:
   - `FIREBASE_API_KEY`
   - `FIREBASE_AUTH_DOMAIN`
   - `FIREBASE_DATABASE_URL`
   - `FIREBASE_PROJECT_ID`
   - `FIREBASE_STORAGE_BUCKET`
   - `FIREBASE_MESSAGING_SENDER_ID`
   - `FIREBASE_APP_ID`
5. Faça o deploy e compartilhe o link gerado pela Netlify!
