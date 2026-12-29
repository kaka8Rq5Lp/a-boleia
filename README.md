# A Boleia — Angola

App universal Expo/React Native (Android, iOS e web) com **backend próprio** em Node.js, sem dados de demonstração: autenticação por email + OTP, perfil com telefone angolano, verificação documental, geocodificação e rotas reais (OpenStreetMap/OSRM), reservas, pagamentos registados (dinheiro ou transferência), chat privado por reserva e avaliações. A interface está em português; campos e modelos usam inglês em `snake_case`.

A app **não cobra nem movimenta dinheiro**: o pagamento é combinado diretamente entre passageiro e motorista (cash ou transferência) e a app apenas regista a forma escolhida e a confirmação de recebimento pelo motorista.

## Requisitos

- Node.js 24+ (usa `node:sqlite` e type stripping nativo)
- npm 10+
- Expo CLI (incluída via `npx expo`)

## Arranque rápido

```sh
npm install

# 1) Arrancar o servidor (porta 4000, DB em data/a-boleia.db, uploads em uploads/)
npm run server

# 2) Arrancar a app noutro terminal
npm start          # escolhe Android/iOS/web
npm run web        # navegador
npm run android    # emulador Android (usa http://10.0.2.2:4000 por defeito)
npm run ios        # simulador iOS (macOS)
```

### Web instalável no iPhone

Gera a versão web e publica `dist/` num domínio HTTPS. O alojamento deve encaminhar `/api` e `/uploads` para o backend. No iPhone, abre o domínio no Safari e escolhe **Partilhar → Adicionar ao ecrã principal**. A web usa o próprio domínio para a API e inclui manifesto, ícone, área segura e cache do ecrã inicial.

Para uma pré-visualização local no PC:

```sh
npm run phone:build
npm run phone
```

Esta pré-visualização não é a instalação final do iPhone; a instalação PWA requer HTTPS.

### Android nativo

Os perfis EAS geram um APK para instalação e testes internos e um AAB para publicação na Google Play:

```sh
npm run android:apk       # APK instalável
npm run android:aab       # AAB para Google Play
```

Os builds Android usam por defeito a API HTTPS já publicada em Render. Se mudares de backend, define `EXPO_PUBLIC_API_URL` nos ambientes **preview** e **production** do projecto EAS. O projecto também precisa de estar ligado a uma conta Expo/EAS.

Em desenvolvimento, sem envio de email configurado, o código OTP é impresso no log do servidor.

```
[SMS] gateway não configurado — código OTP para +2449XXXXXXXX: 123456
```

### Bootstrap de administrador (obrigatório na primeira vez)

```sh
# 1) Entra na app com o email e completa o perfil, incluindo o telemóvel +244
# 2) Torna esse utilizador administrador:
npm run cli -- make-admin +2449XXXXXXXX
# 3) Na app: Perfil → Administração (ou CLI abaixo) aprova/rejeita verificações
```

## CLI de administração

```sh
npm run cli -- make-admin <telefone>       # torna um utilizador administrador
npm run cli -- remove-admin <telefone>     # remove permissões de administrador
npm run cli -- pending                     # lista pedidos de verificação pendentes
npm run cli -- approve <verification_id>   # aprova um pedido
npm run cli -- reject <verification_id> [motivo]  # rejeita (motivos: bi_photo_blurry,
                                           #   selfie_mismatch, license_expired,
                                           #   vehicle_doc_invalid, name_mismatch)
npm run cli -- users                       # lista utilizadores registados
```

Também podes rever verificações na própria app: Perfil → Administração (apenas para administradores).

## Configuração

### App (`.env` na raiz, lido pelo Expo via `EXPO_PUBLIC_`)

Copia `.env.example` para `.env` e ajusta:

- `EXPO_PUBLIC_API_URL` — URL opcional para substituir a API. A web usa o próprio domínio; o Android usa `https://a-boleia.onrender.com`.

### Servidor (`server/.env`, copia de `server/.env.example`)

- `PORT`, `HOST` — escuta do servidor (por defeito 4000 / 0.0.0.0)
- `DB_PATH`, `UPLOADS_DIR` — local da base de dados SQLite e dos uploads (usa volumes persistentes em produção)
- `PUBLIC_BASE_URL` — URL público da API, necessário atrás de um proxy HTTPS para gerar URLs corretas de imagens
- `CORS_ORIGIN` — origem permitida para pedidos do browser (em produção: domínio da app web)
- `OTP_SECRET` — **obrigatório em produção**: segredo usado para assinar OTP e sessões (gera um valor aleatório longo)
- `KAMBASMS_API_KEY` — gateway de SMS via KambaSMS (Angola; Unitel/Movicel/Africell; chaves `kamba_test_...` são sandbox). Recomendado: 3 SMS grátis após aprovação do Sender ID
- `EASYSENDSMS_API_KEY`, `EASYSENDSMS_SENDER` — gateway de SMS via EasySendSMS (15 créditos grátis no registo; remetente até 11 caracteres, por defeito `ABoleia`)
- `BREVO_API_KEY`, `BREVO_SMS_SENDER` — gateway de SMS via Brevo (API transacional v3; exige comprar créditos SMS na Brevo; remetente até 11 caracteres, por defeito `ABoleia`)
- `BREVO_EMAIL_SENDER` — endereço de remetente verificado na Brevo para enviar códigos de acesso por email (usa `BREVO_API_KEY`)
- `BREVO_EMAIL_SENDER_NAME` — nome apresentado no remetente, por defeito `A Boleia`
- `SMS_WEBHOOK_URL`, `SMS_WEBHOOK_TOKEN` — gateway de SMS genérico: recebe `POST { "to": "+2449...", "message": "..." }` e devolve 2xx. Sem nenhum gateway, os OTP aparecem no log (apenas desenvolvimento)
- `NOMINATIM_USER_AGENT` — identificação exigida pela política de uso do Nominatim (OpenStreetMap)
- `NODE_USE_ENV_PROXY=1` + `HTTPS_PROXY` — apenas se a máquina precisar de um proxy para sair para a internet

### Código de acesso por email

O login envia códigos usando a API transacional da Brevo. Define `BREVO_API_KEY` e `BREVO_EMAIL_SENDER` em `server/.env`; o endereço remetente tem de estar verificado na Brevo. Em desenvolvimento, se não estiver configurado, o código aparece no log do servidor.

### Gateways SMS (para fluxos telefónicos futuros)

Gateways suportados (o primeiro configurado ganha, por esta ordem):

- **KambaSMS** (`KAMBASMS_API_KEY`) — focado em Angola. Registo em https://www.kambasms.ao/register; inclui 3 SMS grátis após aprovação do Sender ID e sandbox grátis com chaves `kamba_test_...`.
- **EasySendSMS** (`EASYSENDSMS_API_KEY` + `EASYSENDSMS_SENDER`) — 15 créditos grátis no registo em https://www.easysendsms.com/register.
- **Brevo** (`BREVO_API_KEY` + `BREVO_SMS_SENDER`) — API transacional v3; a Brevo não oferece SMS grátis (é preciso comprar créditos SMS).
- **Webhook próprio** (`SMS_WEBHOOK_URL` + `SMS_WEBHOOK_TOKEN`) — recebe `POST { "to": "...", "message": "..." }`.

O código OTP nunca é devolvido pela API. Sem gateway, o OTP só aparece nos logs em desenvolvimento; em produção, o envio falha sem registar o código.

## Como funciona (resumo técnico)

- **Backend sem dependências**: `node:http`, `node:sqlite`, `node:crypto`; reutiliza as regras de domínio de `src/domain/carpooling.ts` e `src/format.ts` via type stripping nativo do Node 24.
- **Autenticação**: email normalizado + OTP de 6 dígitos (HMAC-SHA256, TTL 10 min, cooldown 60 s, máx. 5/hora, 5 tentativas). O telefone angolano é recolhido no perfil. Sessões bearer com token SHA-256 e TTL 30 dias.
- **Verificação**: BI + selfie (passageiro); carta de condução + documento do veículo + dados do veículo (motorista). Revisão manual por administrador; validade 12 meses. O tipo de conta escolhido no primeiro acesso é definitivo; para usar a app com outro tipo é necessário criar outra conta.
- **Geo**: Nominatim (restrito a Angola, throttle 1,1 s, cache em SQLite) + OSRM para distâncias/durações/polylines reais. Falhas devolvem erro — nada é simulado.
- **Localização em direto (GPS do dispositivo)**: `@capacitor-community/background-geolocation` (serviço em primeiro plano Android com notificação persistente, continua com o ecrã bloqueado/app em segundo plano) + `@capacitor/geolocation` como fallback; na web usa a API de geolocalização do browser. O botão **Partilhar a minha localização** (detalhes da boleia) envia lat/lng, precisão, altitude, rumo e velocidade para `POST /api/rides/:rideId/locations` (usa `CapacitorHttp` no Android para os envios continuarem em segundo plano); a tabela `device_locations` guarda o histórico recente (últimas 120 amostras por participante) e `/api/state` inclui as posições mais recentes em `device_locations`. Só o motorista e os passageiros confirmados dessa boleia veem as posições (o motorista vê os passageiros; o passageiro vê o motorista e a própria); a partilha para quando a boleia termina ou é cancelada. A app Android pede `ACCESS_FINE_LOCATION`/`ACCESS_COARSE_LOCATION`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION` e `POST_NOTIFICATIONS`. Alguns fabricantes (Xiaomi, Huawei, Samsung, etc.) podem matar o serviço de fundo: desativar a otimização de bateria para a app mantém a partilha estável.
- **Localização em direto (tempo real + mapa)**: `GET /api/rides/:rideId/locations/stream` é um canal SSE (autenticado, filtrado por privacidade) que empurra as posições assim que são enviadas; a app subscreve-o no ecrã da boleia e reconecta automaticamente (com o polling de 4 s como fallback). O mapa dentro da app usa **Google Maps** quando `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` (ou o secret `GOOGLE_MAPS_API_KEY` no GitHub Actions) está definido; sem chave usa **OpenStreetMap/Leaflet** com cache de tiles em `Cache API` para zonas já vistas continuarem a aparecer sem rede. O cartão mostra pins do motorista/passageiros, rota, distância, ETA aproximada (~22 km/h) e aviso de proximidade (< 250 m).
- **Mapa Google (opcional)**: cria uma chave na Google Maps Platform com a **Maps JavaScript API** ativada (para testes podes deixar sem restrição; em produção restringe por HTTP referrer, incluindo `https://localhost/*` do WebView Android e o domínio web). Define `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` no `.env` local ou o secret `GOOGLE_MAPS_API_KEY` no GitHub. Sem chave, o mapa continua a funcionar com OpenStreetMap.
- **Uploads**: `POST /api/uploads` (base64 JPG/PNG/WebP, validação por magic bytes, máx. 4 MB) para fotos de perfil, documentos e veículo.
- **Estado**: `GET /api/state` devolve um snapshot completo; a app faz polling de 4 s quando ativa e um refresh forçado após cada ação.
- **Ciclo de vida**: boleias expiram 3 h após a partida; reservas ficam `no_show`; o chat fecha 2 h após a conclusão; avaliações só após a conclusão; pagamento pendente pode ser confirmado pelo motorista mesmo depois da viagem concluída.
- **Preços**: por passageiro, proporcional à distância percorrida, mínimo 300 Kz, arredondamento a 50 Kz; o preço da rota completa tem de ser múltiplo de 50 Kz.

## Testes e validação

```sh
npm test               # 11 testes de integração da API (fluxo real completo)
npm run typecheck      # tsc --noEmit
npm run export:web     # build web estático (dist/)
```

Os testes arranam um servidor real em porta aleatória com base de dados temporária e cobrem: registo/OTP/onboarding, publicação com geocodificação, reserva com preço proporcional, chat, marcação de pagamento, conclusão, avaliação, cancelamentos, boleia partida e bloqueio de alteração do tipo de conta.

> Nota: por trás de um proxy corporativo, os testes que usam serviços externos podem precisar de `NODE_USE_ENV_PROXY=1`.

## Estrutura

- `index.ts` / `App.tsx`: ponto de entrada e interface (fases de boot, autenticação, onboarding, app principal).
- `src/domain/carpooling.ts`: modelos, validadores e regras de domínio (partilhados com o servidor).
- `src/api.ts`: cliente HTTP (token, erros, timeouts), `src/media.ts`: uploads base64, `src/labels.ts`: rótulos PT.
- `src/screens/`, `src/components/`: ecrãs e componentes da UI.
- `server/`: API (`app.mjs`, `model.mjs`, `state.mjs`, `auth.mjs`, `geo.mjs`, `sms.mjs`, `uploads.mjs`, `admin.mjs`), CLI (`cli.mjs`) e testes (`test/api.test.mjs`).

## Builds nativas e produção

```sh
npm run export:web            # site estático em dist/ (serve atrás de qualquer CDN/proxy)
npx eas build -p android      # requer conta Expo/EAS
npx eas build -p ios
```

Para produção: serve a API em HTTPS, define `PUBLIC_BASE_URL` e `CORS_ORIGIN`, usa um `OTP_SECRET` aleatório longo, monta volumes persistentes para `data/` e `uploads/` e configura um gateway real de SMS/email. A web usa o domínio publicado e o Android usa a API Render por defeito. As notificações push exigem uma conta EAS/FCM e não estão incluídas nesta versão.
