# Instalação da app A Boleia

## Android

O workflow `.github/workflows/android.yml` cria um APK nativo para cada push em `main`.
O ficheiro `A-Boleia.apk` fica na release mais recente do GitHub. No telemóvel Android,
abre `https://a-boleia.onrender.com` e toca em **Descarregar app Android**, ou abre
`https://a-boleia.onrender.com/download/android` diretamente.

O APK usa o ID `ao.aboleia.app`. A chave Android fixa fica guardada nos secrets do GitHub,
para que novas versões possam ser instaladas por cima da anterior sem apagar os dados.
O workflow gera e verifica a versão do pacote antes de publicar a release.

## iPhone

No iPhone, abre `https://a-boleia.onrender.com` no Safari, toca em **Partilhar** e escolhe
**Adicionar ao ecrã principal**. O site usa o manifesto PWA e abre em modo de app.

## Desenvolvimento Android

Requer Node.js, JDK 21 e Android SDK 37:

```powershell
npm ci
npm run android:sync
cd android
.\gradlew assembleDebug
```

O APK local fica em `android/app/build/outputs/apk/debug/app-debug.apk`.
