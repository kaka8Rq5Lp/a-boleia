# Instalação da app A Boleia

## Android

O workflow `.github/workflows/android.yml` cria um APK nativo para cada push em `main`.
O ficheiro `A-Boleia.apk` fica na release mais recente do GitHub. No navegador Android,
abrir `https://a-boleia.onrender.com` sugere a instalação sem mostrar um cartão na página.
Se o browser já permitir notificações, aparece uma notificação do sistema; ao tocar nela,
o browser descarrega o APK em `/download/android`. Nos outros casos, aparece o diálogo
nativo do browser com a mesma opção de descarregar.

O browser não pede permissão de notificações automaticamente: os browsers exigem que esse
pedido venha de uma ação do utilizador. O diálogo nativo funciona sem permissão e não usa
CSS. A sugestão não aparece dentro da app Capacitor. No Chrome Android, a página verifica
a relação verificada entre o site e o pacote `ao.aboleia.app` antes de mostrar qualquer
sugestão e deixa de a mostrar quando a app está instalada. Não é necessário publicar na
Google Play.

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
