import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import {
  AppState as RNAppState,
  Pressable,
  Platform,
  SafeAreaView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  API_URL,
  ApiError,
  api,
  clearStoredToken,
  errorMessage,
  loadStoredToken,
  setApiToken,
  setUnauthorizedHandler,
  storeToken,
} from "./src/api";
import { BottomTabBar, type TabId } from "./src/components/BottomTabBar";
import { EmptyState } from "./src/components/EmptyState";
import { PrimaryButton } from "./src/components/PrimaryButton";
import {
  canAccessBookingThread,
  canBookRide,
  canPublishRide,
  MIN_RIDE_PRICE_KZ,
  PRICE_ROUNDING_STEP_KZ,
  type AppState as AppSnapshot,
  type AuthSessionResponse,
  type Booking,
  type ChatMessage,
  type ChatThread,
  type DeviceLocation,
  type MeResponse,
  type Payment,
  type PaymentMethod,
  type PendingVerification,
  type PopularRoute,
  type PublicProfile,
  type Rating,
  type RequestOffer,
  type Ride,
  type Route,
  type RouteVisibility,
  type TripRequest,
  type User,
  type VerificationLevel,
} from "./src/domain/carpooling";
import {
  angolaDateKey,
  buildDepartureIso,
  formatDepartureTime,
  normalizeText,
  parseDateLabel,
  parseTimeLabel,
} from "./src/format";
import { rejectionReasonLabel } from "./src/labels";
import { AdminScreen, type OfficialRouteInput } from "./src/screens/AdminScreen";
import { AuthScreen } from "./src/screens/AuthScreen";
import { ChatListScreen } from "./src/screens/ChatListScreen";
import { ChatScreen } from "./src/screens/ChatScreen";
import { EditProfileScreen, type EditProfileInput } from "./src/screens/EditProfileScreen";
import { HomeScreen, type SearchFilters } from "./src/screens/HomeScreen";
import { MyRidesScreen, type MyRidesTab } from "./src/screens/MyRidesScreen";
import { OnboardingScreen, type OnboardingProfileInput } from "./src/screens/OnboardingScreen";
import { ProfileScreen } from "./src/screens/ProfileScreen";
import { PublishRequestScreen, type PublishRequestInput } from "./src/screens/PublishRequestScreen";
import {
  PublishRideScreen,
  type CreateRouteInput,
  type PublishRideInput,
} from "./src/screens/PublishRideScreen";
import { RateScreen } from "./src/screens/RateScreen";
import { RequestsScreen, type RequestsTab } from "./src/screens/RequestsScreen";
import { RideDetailScreen } from "./src/screens/RideDetailScreen";
import { SearchResultsScreen } from "./src/screens/SearchResultsScreen";
import { VerificationScreen, type VerificationPayload } from "./src/screens/VerificationScreen";
import { theme } from "./src/theme";
import { useLocationSharing } from "./src/useLocationSharing";
import { useRideLocations } from "./src/useRideLocations";

type Phase = "booting" | "signed_out" | "onboarding" | "ready" | "unreachable";

type Overlay =
  | { kind: "ride_detail"; rideId: string }
  | { kind: "my_rides"; initialTab: MyRidesTab }
  | { kind: "chat_list" }
  | { kind: "chat"; threadId: string }
  | { kind: "edit_profile" }
  | { kind: "verification"; defaultLevel?: VerificationLevel }
  | { kind: "admin" }
  | { kind: "publish_request" }
  | { kind: "requests"; initialTab?: RequestsTab }
  | { kind: "rate"; rideId: string; rateeId: string; title: string; subtitle: string };

interface PublishBlock {
  reason: string;
  resolveBlockedLabel?: string;
  action?: () => void;
}

const defaultFilters = (): SearchFilters => ({
  origin: "",
  destination: "",
  date: "",
  time: "",
  seats: 1,
});

const EMPTY_RIDES: Ride[] = [];
const EMPTY_ROUTES: Route[] = [];
const EMPTY_BOOKINGS: Booking[] = [];
const EMPTY_PAYMENTS: Payment[] = [];
const EMPTY_THREADS: ChatThread[] = [];
const EMPTY_MESSAGES: ChatMessage[] = [];
const EMPTY_RATINGS: Rating[] = [];
const EMPTY_PROFILES: Record<string, PublicProfile> = {};
const EMPTY_POPULAR: PopularRoute[] = [];
const EMPTY_PENDING: PendingVerification[] = [];
const EMPTY_DEVICE_LOCATIONS: DeviceLocation[] = [];
const EMPTY_REQUESTS: TripRequest[] = [];
const EMPTY_OFFERS: RequestOffer[] = [];
const ANDROID_INSTALL_PROMPT_DISMISSED_UNTIL_KEY = "a_boleia_android_install_prompt_dismissed_until";
const ANDROID_INSTALL_PROMPT_SESSION_KEY = "a_boleia_android_install_prompt_shown";
const ANDROID_INSTALL_PROMPT_DISMISS_MS = 24 * 60 * 60 * 1000;

type InstalledRelatedApp = { id?: string; platform?: string };
type NavigatorWithInstalledRelatedApps = Navigator & {
  getInstalledRelatedApps?: () => Promise<InstalledRelatedApp[]>;
};

export default function App() {
  const [phase, setPhase] = useState<Phase>("booting");
  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null);
  const [onboardingUser, setOnboardingUser] = useState<User | null>(null);
  const [authNotice, setAuthNotice] = useState("");
  const [startupError, setStartupError] = useState("");
  const [syncError, setSyncError] = useState("");
  const [loggingOut, setLoggingOut] = useState(false);
  const [appActive, setAppActive] = useState<boolean>(() => RNAppState.currentState !== "background");

  useEffect(() => {
    if (Platform.OS !== "web" || Capacitor.isNativePlatform()) return;
    if (typeof window === "undefined" || typeof navigator === "undefined" || !/Android/i.test(navigator.userAgent)) {
      return;
    }

    let promptTimer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const offerAndroidInstall = async () => {
      const getInstalledRelatedApps = (navigator as NavigatorWithInstalledRelatedApps).getInstalledRelatedApps;
      if (getInstalledRelatedApps) {
        try {
          const relatedApps = await getInstalledRelatedApps.call(navigator);
          const nativeAppInstalled = relatedApps.some((app) => app.platform === "play" && app.id === "ao.aboleia.app");
          if (nativeAppInstalled) {
            try {
              window.localStorage.removeItem(ANDROID_INSTALL_PROMPT_DISMISSED_UNTIL_KEY);
              window.sessionStorage.removeItem(ANDROID_INSTALL_PROMPT_SESSION_KEY);
            } catch {
              // Detection still suppresses the prompt if browser storage is unavailable.
            }
            return;
          }
        } catch {
          // Browsers without installed-app detection continue with the install suggestion.
        }
      }

      if (cancelled) return;

      try {
        const dismissedUntil = Number(window.localStorage.getItem(ANDROID_INSTALL_PROMPT_DISMISSED_UNTIL_KEY) || "0");
        if (dismissedUntil > Date.now()) return;
        if (window.sessionStorage.getItem(ANDROID_INSTALL_PROMPT_SESSION_KEY) === "1") return;
      } catch {
        return;
      }

      try {
        window.sessionStorage.setItem(ANDROID_INSTALL_PROMPT_SESSION_KEY, "1");
      } catch {
        // The notification can still be shown if session storage is disabled.
      }

      promptTimer = setTimeout(() => {
        if (cancelled || document.visibilityState === "hidden") return;
        const dismissForOneDay = () => {
          try {
            window.localStorage.setItem(
              ANDROID_INSTALL_PROMPT_DISMISSED_UNTIL_KEY,
              String(Date.now() + ANDROID_INSTALL_PROMPT_DISMISS_MS),
            );
          } catch {
            // The current browser session still prevents repeated prompts.
          }
        };

        const showBrowserInstallPrompt = () => {
          const installNow = window.confirm(
            "Instala a app A Boleia no Android? Ao continuar, o browser descarrega o APK.",
          );
          dismissForOneDay();
          if (installNow) window.location.assign("/download/android");
        };

        if ("Notification" in window && Notification.permission === "granted" && "serviceWorker" in navigator) {
          void navigator.serviceWorker.ready
            .then((registration) =>
              registration.showNotification("Instala a app A Boleia", {
                body: "Toca aqui para descarregar a aplicação Android.",
                icon: "/icon.png",
                badge: "/icon.png",
                tag: "a-boleia-android-install",
                data: { url: "/download/android" },
              }),
            )
            .then(dismissForOneDay)
            .catch(showBrowserInstallPrompt);
          return;
        }

        // Browsers require a user gesture before asking for notification permission.
        // The browser-owned dialog is the install prompt when OS notifications are unavailable.
        showBrowserInstallPrompt();
      }, 900);
    };

    void offerAndroidInstall();
    return () => {
      cancelled = true;
      if (promptTimer) clearTimeout(promptTimer);
    };
  }, []);

  const [tab, setTab] = useState<TabId>("home");
  const [stack, setStack] = useState<Overlay[]>([]);
  const [filters, setFilters] = useState<SearchFilters>(defaultFilters);

  const [toast, setToast] = useState("");
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bootRunRef = useRef(0);
  const phaseRef = useRef<Phase>(phase);
  phaseRef.current = phase;
  const refreshInFlight = useRef<Promise<boolean> | null>(null);
  const markReadInFlight = useRef<Set<string>>(new Set());

  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 3200);
  }, []);

  // ---------------------------------------------------------------------------
  // Session lifecycle
  // ---------------------------------------------------------------------------
  const resetToSignedOut = useCallback((notice: string) => {
    setApiToken(null);
    void clearStoredToken();
    setSnapshot(null);
    setOnboardingUser(null);
    setStack([]);
    setTab("home");
    setSyncError("");
    setStartupError("");
    setAuthNotice(notice);
    setPhase("signed_out");
  }, []);

  const bootstrap = useCallback(async () => {
    const run = ++bootRunRef.current;
    const isCurrent = () => bootRunRef.current === run;
    setPhase("booting");
    setStartupError("");
    const token = await loadStoredToken();
    if (!isCurrent()) return;
    if (!token) {
      setApiToken(null);
      setPhase("signed_out");
      return;
    }
    setApiToken(token);
    try {
      const me = await api.get<MeResponse>("/api/me", { handleUnauthorized: false });
      if (!isCurrent()) return;
      if (!me.profile_complete) {
        setOnboardingUser(me.user);
        setPhase("onboarding");
        return;
      }
      const state = await api.get<AppSnapshot>("/api/state", { handleUnauthorized: false });
      if (!isCurrent()) return;
      setSnapshot(state);
      setSyncError("");
      setPhase("ready");
    } catch (err) {
      if (!isCurrent()) return;
      if (err instanceof ApiError && err.status === 401) {
        setApiToken(null);
        await clearStoredToken();
        if (!isCurrent()) return;
        setAuthNotice("A tua sessão expirou. Entra novamente com o teu número.");
        setPhase("signed_out");
        return;
      }
      setStartupError(errorMessage(err));
      setPhase("unreachable");
    }
  }, []);

  useEffect(() => {
    void bootstrap();
    return () => {
      bootRunRef.current += 1;
    };
  }, [bootstrap]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      resetToSignedOut("A tua sessão expirou. Entra novamente com o teu número.");
    });
    return () => setUnauthorizedHandler(null);
  }, [resetToSignedOut]);

  // ---------------------------------------------------------------------------
  // Synchronised state (polling + refresh after actions)
  // ---------------------------------------------------------------------------
  const fetchState = useCallback(async (): Promise<boolean> => {
    try {
      const state = await api.get<AppSnapshot>("/api/state");
      setSnapshot(state);
      setSyncError("");
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return false;
      if (err instanceof ApiError && err.status === 409 && err.code === "profile_incomplete") {
        try {
          const me = await api.get<MeResponse>("/api/me");
          setOnboardingUser(me.user);
          setSnapshot(null);
          setPhase("onboarding");
        } catch {
          // ignore; the next poll or action will surface the error
        }
        return false;
      }
      setSyncError(errorMessage(err));
      return false;
    }
  }, []);

  const refreshState = useCallback(
    async (force = false): Promise<boolean> => {
      const existing = refreshInFlight.current;
      if (existing) {
        const ok = await existing;
        if (!force) return ok;
      }
      const promise = fetchState();
      refreshInFlight.current = promise;
      try {
        return await promise;
      } finally {
        if (refreshInFlight.current === promise) refreshInFlight.current = null;
      }
    },
    [fetchState],
  );

  useEffect(() => {
    const subscription = RNAppState.addEventListener("change", (next) => {
      const active = next === "active";
      setAppActive(active);
      if (active && phaseRef.current === "ready") void refreshState(true);
    });
    return () => subscription.remove();
  }, [refreshState]);

  useEffect(() => {
    if (phase !== "ready" || !appActive) return;
    const timer = setInterval(() => {
      void refreshState(false);
    }, 4000);
    return () => clearInterval(timer);
  }, [phase, appActive, refreshState]);

  // ---------------------------------------------------------------------------
  // Derived state
  // ---------------------------------------------------------------------------
  const me = snapshot?.me ?? null;
  const currentUserId = me?.user_id ?? "";
  const rides = snapshot?.rides ?? EMPTY_RIDES;
  const routes = snapshot?.routes ?? EMPTY_ROUTES;
  const bookings = snapshot?.bookings ?? EMPTY_BOOKINGS;
  const payments = snapshot?.payments ?? EMPTY_PAYMENTS;
  const threads = snapshot?.threads ?? EMPTY_THREADS;
  const messages = snapshot?.messages ?? EMPTY_MESSAGES;
  const ratings = snapshot?.ratings ?? EMPTY_RATINGS;
  const popularRoutes = snapshot?.popular_routes ?? EMPTY_POPULAR;
  const pendingVerifications = snapshot?.pending_verifications ?? EMPTY_PENDING;
  const vehicle = snapshot?.vehicle ?? null;
  const deviceLocations = snapshot?.device_locations ?? EMPTY_DEVICE_LOCATIONS;
  const tripRequests = snapshot?.requests ?? EMPTY_REQUESTS;
  const requestOffers = snapshot?.offers ?? EMPTY_OFFERS;
  const adminRoutes = snapshot?.admin_routes ?? EMPTY_ROUTES;
  const canDrive = Boolean(me && canPublishRide(me));
  const canBook = Boolean(me && canBookRide(me));

  const locationSharing = useLocationSharing({
    rides,
    appActive,
    onUploaded: () => refreshState(false),
  });

  useEffect(() => {
    if (phase !== "ready") locationSharing.stopSharing();
  }, [phase, locationSharing.stopSharing]);

  // Real-time GPS stream (SSE) for the ride detail currently open on screen.
  const activeOverlay = stack.length > 0 ? stack[stack.length - 1] : null;
  const activeRideId = activeOverlay && activeOverlay.kind === "ride_detail" ? activeOverlay.rideId : null;
  const activeRide = activeRideId ? rides.find((item) => item.ride_id === activeRideId) : undefined;
  const activeRideLocations = useMemo(
    () =>
      activeRideId
        ? deviceLocations.filter((location) => location.ride_id === activeRideId)
        : EMPTY_DEVICE_LOCATIONS,
    [deviceLocations, activeRideId],
  );
  const activeRideStream = useRideLocations(
    activeRideId,
    activeRideLocations,
    Boolean(
      appActive &&
        phase === "ready" &&
        activeRide &&
        (activeRide.status === "active" || activeRide.status === "full"),
    ),
  );

  const routesById = useMemo(() => new Map(routes.map((route) => [route.route_id, route])), [routes]);

  const profiles = useMemo<Record<string, PublicProfile>>(() => {
    if (!snapshot) return EMPTY_PROFILES;
    const map: Record<string, PublicProfile> = { ...snapshot.profiles };
    for (const ride of snapshot.rides) {
      if (!map[ride.driver_id]) map[ride.driver_id] = ride.driver_public;
      for (const passenger of ride.passengers_public) {
        if (!map[passenger.user_id]) map[passenger.user_id] = passenger;
      }
    }
    return map;
  }, [snapshot]);

  const accessibleThreadIds = useMemo(() => {
    const ids = new Set<string>();
    if (!currentUserId) return ids;
    for (const thread of threads) {
      if (thread.driver_id !== currentUserId && thread.passenger_id !== currentUserId) continue;
      const booking = bookings.find((item) => item.booking_id === thread.booking_id);
      const ride = rides.find((item) => item.ride_id === thread.ride_id);
      if (booking && ride && canAccessBookingThread(thread, booking, ride, currentUserId, "read")) {
        ids.add(thread.thread_id);
      }
    }
    return ids;
  }, [threads, bookings, rides, currentUserId]);

  const hasActiveFilters =
    filters.origin.trim() !== "" ||
    filters.destination.trim() !== "" ||
    filters.date.trim() !== "" ||
    filters.time.trim() !== "" ||
    filters.seats !== 1;

  const filteredRides = useMemo(() => {
    const originQuery = normalizeText(filters.origin);
    const destinationQuery = normalizeText(filters.destination);
    const seatsNeeded = Math.max(1, filters.seats);
    const dateKey = filters.date.trim() ? parseDateLabel(filters.date) : null;
    const timeFrom = filters.time.trim() ? parseTimeLabel(filters.time) : null;
    const now = Date.now();
    return rides
      .filter((ride) => {
        if (ride.status !== "active" && ride.status !== "full") return false;
        if (Date.parse(ride.departure_at) <= now) return false;
        if (ride.seats_available < seatsNeeded) return false;
        const route = routesById.get(ride.route_id);
        if (!route) return false;
        // Origin may match the route origin or any stop; destination may match any stop or
        // the route destination, but the route order must be respected (origin before destination).
        const orderedStops = [...route.stops].sort((a, b) => a.order - b.order);
        const routePoints = [route.origin, ...orderedStops, route.destination];
        if (originQuery || destinationQuery) {
          const originMatches = originQuery
            ? routePoints
                .map((point, index) => (index < routePoints.length - 1 && normalizeText(point.name).includes(originQuery) ? index : -1))
                .filter((index) => index >= 0)
            : [];
          const destinationMatches = destinationQuery
            ? routePoints
                .map((point, index) => (index > 0 && normalizeText(point.name).includes(destinationQuery) ? index : -1))
                .filter((index) => index >= 0)
            : [];
          if (originQuery && originMatches.length === 0) return false;
          if (destinationQuery && destinationMatches.length === 0) return false;
          if (
            originQuery &&
            destinationQuery &&
            !originMatches.some((originIndex) => destinationMatches.some((destinationIndex) => destinationIndex > originIndex))
          ) {
            return false;
          }
        }
        if (dateKey && angolaDateKey(ride.departure_at) !== dateKey) return false;
        if (timeFrom && formatDepartureTime(ride.departure_at) < timeFrom) return false;
        return true;
      })
      .sort((a, b) => Date.parse(a.departure_at) - Date.parse(b.departure_at));
  }, [rides, routesById, filters]);

  // ---------------------------------------------------------------------------
  // Navigation helpers
  // ---------------------------------------------------------------------------
  const pushOverlay = (overlay: Overlay) => setStack((current) => [...current, overlay]);
  const popOverlay = () => setStack((current) => current.slice(0, -1));
  const openRootOverlay = (overlay: Overlay) => setStack([overlay]);

  const handleTabChange = (next: TabId) => {
    setTab(next);
    setStack([]);
  };

  const openRide = (rideId: string) => pushOverlay({ kind: "ride_detail", rideId });
  const openChat = (threadId: string) => pushOverlay({ kind: "chat", threadId });
  const openChatListPush = () => pushOverlay({ kind: "chat_list" });

  const handleMyRidesTabChange = (nextTab: MyRidesTab) => {
    setStack((current) => {
      if (current.length === 0) return current;
      const top = current[current.length - 1];
      if (top.kind !== "my_rides") return current;
      return [...current.slice(0, -1), { ...top, initialTab: nextTab }];
    });
  };

  const goFindRides = () => {
    setStack([]);
    setTab("search");
  };

  const goPublish = () => {
    setStack([]);
    setTab("publish");
  };

  const handleSearch = (next: SearchFilters) => {
    const dateText = next.date.trim();
    const timeText = next.time.trim();
    if (dateText && !parseDateLabel(dateText)) {
      showToast("Data inválida. Usa o formato DD/MM/AAAA.");
      return;
    }
    const parsedTime = timeText ? parseTimeLabel(timeText) : "";
    if (timeText && !parsedTime) {
      showToast("Hora inválida. Usa o formato HH:MM.");
      return;
    }
    setFilters({
      origin: next.origin.trim(),
      destination: next.destination.trim(),
      date: dateText,
      time: parsedTime ?? "",
      seats: next.seats,
    });
    setTab("search");
    setStack([]);
  };

  const handleSelectPopular = (popular: PopularRoute) => {
    setFilters({
      origin: popular.origin,
      destination: popular.destination,
      date: "",
      time: "",
      seats: 1,
    });
    setTab("search");
    setStack([]);
  };

  // ---------------------------------------------------------------------------
  // Auth handlers
  // ---------------------------------------------------------------------------
  const handleAuthenticated = async (result: AuthSessionResponse) => {
    setApiToken(result.token);
    await storeToken(result.token);
    setAuthNotice("");
    if (!result.profile_complete) {
      setOnboardingUser(result.user);
      setSnapshot(null);
      setPhase("onboarding");
      return;
    }
    const state = await api.get<AppSnapshot>("/api/state");
    setSnapshot(state);
    setSyncError("");
    setPhase("ready");
  };

  const handleOnboarding = async (input: OnboardingProfileInput): Promise<string | null> => {
    try {
      await api.patch<MeResponse>("/api/me", input);
      const state = await api.get<AppSnapshot>("/api/state");
      setSnapshot(state);
      setOnboardingUser(null);
      setSyncError("");
      setPhase("ready");
      return null;
    } catch (err) {
      return errorMessage(err);
    }
  };

  const handleUpdateProfile = async (input: EditProfileInput): Promise<string | null> => {
    try {
      await api.patch<MeResponse>("/api/me", input);
      const ok = await refreshState(true);
      if (!ok) return "As alterações foram guardadas, mas não foi possível atualizar o estado. Tenta novamente.";
      showToast("Perfil atualizado.");
      return null;
    } catch (err) {
      return errorMessage(err);
    }
  };

  const handleLogout = async () => {
    if (loggingOut) return;
    bootRunRef.current += 1;
    setLoggingOut(true);
    try {
      await api.post("/api/auth/logout", {}, { handleUnauthorized: false });
    } catch {
      // Even if the network fails, the local session is cleared.
    } finally {
      setLoggingOut(false);
    }
    resetToSignedOut("");
  };

  // ---------------------------------------------------------------------------
  // Ride, booking, payment, rating and chat handlers
  // ---------------------------------------------------------------------------
  const handleReserve = async (rideId: string, method: PaymentMethod): Promise<string | null> => {
    try {
      await api.post<{ booking_id: string; thread_id: string; total_price_kz: number }>(
        `/api/rides/${rideId}/book`,
        { payment_method: method },
      );
      await refreshState(true);
      showToast("Lugar reservado. Já podes falar com o motorista.");
      setStack([{ kind: "my_rides", initialTab: "passenger" }]);
      return null;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return null;
      return errorMessage(err);
    }
  };

  const handleSpeakToDriver = (rideId: string) => {
    if (!me) return;
    const ride = rides.find((item) => item.ride_id === rideId);
    if (!ride) {
      showToast("Boleia indisponível.");
      return;
    }
    if (ride.driver_id === currentUserId) {
      showToast("Esta boleia é tua. Responde aos passageiros nas tuas conversas.");
      return;
    }
    const booking = bookings.find(
      (item) =>
        item.ride_id === rideId &&
        item.passenger_id === currentUserId &&
        (item.status === "confirmed" || item.status === "completed"),
    );
    if (!booking) {
      showToast("Reserva um lugar para falar com o motorista.");
      return;
    }
    const existing = threads.find((item) => item.booking_id === booking.booking_id);
    if (existing) {
      if (canAccessBookingThread(existing, booking, ride, currentUserId, "read")) {
        openChat(existing.thread_id);
      } else {
        showToast("A conversa já não está disponível. O chat fecha 2 horas após a viagem terminar.");
      }
      return;
    }
    showToast("A conversa desta reserva ainda não está disponível.");
  };

  const handleSendMessage = async (threadId: string, body: string): Promise<string | null> => {
    const text = body.trim();
    if (!text) return "Escreve uma mensagem antes de enviar.";
    if (text.length > 1000) return "A mensagem é demasiado longa (máximo 1000 caracteres).";
    try {
      await api.post(`/api/threads/${threadId}/messages`, { body: text });
      await refreshState(true);
      return null;
    } catch (err) {
      return errorMessage(err);
    }
  };

  const handleMarkRead = (threadId: string) => {
    if (markReadInFlight.current.has(threadId)) return;
    markReadInFlight.current.add(threadId);
    void (async () => {
      try {
        await api.post(`/api/threads/${threadId}/read`);
        await refreshState(true);
      } catch {
        // The conversation may have closed meanwhile; ignore.
      } finally {
        markReadInFlight.current.delete(threadId);
      }
    })();
  };

  const handleCancelBooking = async (bookingId: string): Promise<string | null> => {
    try {
      await api.post(`/api/bookings/${bookingId}/cancel`);
      await refreshState(true);
      showToast("Reserva cancelada. O lugar voltou a ficar livre.");
      return null;
    } catch (err) {
      return errorMessage(err);
    }
  };

  const handleCancelRide = async (rideId: string): Promise<string | null> => {
    try {
      await api.post(`/api/rides/${rideId}/cancel`);
      await refreshState(true);
      showToast("Boleia cancelada. Os passageiros foram avisados pelo chat.");
      return null;
    } catch (err) {
      return errorMessage(err);
    }
  };

  const handleCompleteRide = async (rideId: string): Promise<string | null> => {
    try {
      await api.post(`/api/rides/${rideId}/complete`);
      await refreshState(true);
      showToast("Viagem concluída. Já podes avaliar os passageiros.");
      return null;
    } catch (err) {
      return errorMessage(err);
    }
  };

  const handleMarkPaid = async (paymentId: string): Promise<string | null> => {
    try {
      await api.post(`/api/payments/${paymentId}/mark-paid`);
      await refreshState(true);
      showToast("Recebimento confirmado.");
      return null;
    } catch (err) {
      return errorMessage(err);
    }
  };

  const handleRate = async (
    rideId: string,
    rateeId: string,
    stars: number,
    comment: string,
  ): Promise<string | null> => {
    try {
      await api.post("/api/ratings", { ride_id: rideId, ratee_id: rateeId, stars, comment });
      await refreshState(true);
      popOverlay();
      showToast("Avaliação enviada. Obrigado!");
      return null;
    } catch (err) {
      return errorMessage(err);
    }
  };

  // ---------------------------------------------------------------------------
  // Publish and verification handlers
  // ---------------------------------------------------------------------------
  const handlePublish = async (input: PublishRideInput): Promise<string | null> => {
    if (!me) return "Sessão indisponível. Entra novamente.";
    if (!canPublishRide(me)) return "A tua conta precisa de verificação de motorista aprovada para publicar.";
    if (!vehicle) return "Regista o teu veículo na verificação de motorista antes de publicar.";
    const routeId = input.routeId?.trim() ?? "";
    const originName = input.originName.trim();
    const destinationName = input.destinationName.trim();
    const stops = input.stops.map((stop) => stop.trim()).filter(Boolean);
    if (stops.length > 10) return "Uma rota pode ter no máximo 10 paragens.";
    if (!routeId) {
      if (!originName || !destinationName) return "Indica a origem e o destino da rota.";
      if (normalizeText(originName) === normalizeText(destinationName)) {
        return "A origem e o destino têm de ser diferentes.";
      }
      if ([originName, destinationName, ...stops].some((name) => name.length > 80)) {
        return "Os nomes dos locais não podem ter mais de 80 caracteres.";
      }
      const normalizedNames = [originName, ...stops, destinationName].map((name) => normalizeText(name));
      if (new Set(normalizedNames).size !== normalizedNames.length) {
        return "As paragens têm de ser diferentes entre si, da origem e do destino.";
      }
    }
    if (!Number.isInteger(input.seats) || input.seats < 1 || input.seats > vehicle.seats_total) {
      return `Podes oferecer entre 1 e ${vehicle.seats_total} lugares.`;
    }
    if (!Number.isInteger(input.priceKz) || input.priceKz < MIN_RIDE_PRICE_KZ) {
      return `O preço da rota completa tem de ser um número inteiro igual ou superior a ${MIN_RIDE_PRICE_KZ} Kz.`;
    }
    if (input.priceKz % PRICE_ROUNDING_STEP_KZ !== 0) {
      return `O preço da rota completa tem de ser um múltiplo de ${PRICE_ROUNDING_STEP_KZ} Kz.`;
    }
    const normalizedTime = parseTimeLabel(input.time);
    const departureAt = buildDepartureIso(input.date, input.time);
    if (!departureAt || !normalizedTime) return "Data ou hora inválida. Usa DD/MM/AAAA e HH:MM.";
    if (Date.parse(departureAt) <= Date.now()) return "A hora de partida tem de estar no futuro.";
    try {
      await api.post<{ ride_id: string }>("/api/rides", {
        ...(routeId
          ? { route_id: routeId }
          : {
              origin_name: originName,
              destination_name: destinationName,
              stops,
              visibility: input.routeVisibility,
            }),
        max_detour_min: input.maxDetourMin,
        date: input.date,
        time: normalizedTime,
        seats: input.seats,
        price_kz: input.priceKz,
        allows_luggage: input.allowsLuggage,
        women_only: input.womenOnly,
        recurring: input.recurring,
        ...(input.recurring ? { weekdays: ["mon", "tue", "wed", "thu", "fri"] } : {}),
        ...(input.notes?.trim() ? { notes: input.notes.trim() } : {}),
      });
      await refreshState(true);
      setFilters(defaultFilters());
      setTab("search");
      setStack([]);
      showToast("Boleia publicada com sucesso.");
      return null;
    } catch (err) {
      return errorMessage(err);
    }
  };

  const handleCreateRoute = async (
    input: CreateRouteInput,
  ): Promise<{ routeId: string | null; error: string | null }> => {
    if (!me) return { routeId: null, error: "Sessão indisponível. Entra novamente." };
    if (!canPublishRide(me)) {
      return { routeId: null, error: "A tua conta precisa de verificação de motorista aprovada para criar rotas." };
    }
    try {
      const result = await api.post<{ route_id: string }>("/api/routes", {
        origin_name: input.originName.trim(),
        destination_name: input.destinationName.trim(),
        stops: input.stops.map((stop) => stop.trim()).filter(Boolean),
        max_detour_min: input.maxDetourMin,
        visibility: input.visibility,
        departure_time: input.departureTime,
        recurring: input.recurring,
        ...(input.recurring ? { weekdays: ["mon", "tue", "wed", "thu", "fri"] } : {}),
      });
      await refreshState(true);
      return { routeId: result.route_id, error: null };
    } catch (err) {
      return { routeId: null, error: errorMessage(err) };
    }
  };

  const handleUpdateRouteVisibility = async (
    routeId: string,
    visibility: RouteVisibility,
  ): Promise<string | null> => {
    try {
      await api.patch(`/api/routes/${routeId}`, { visibility });
      await refreshState(true);
      return null;
    } catch (err) {
      return errorMessage(err);
    }
  };

  const handleCreateOfficialRoute = async (input: OfficialRouteInput): Promise<string | null> => {
    if (!me || !snapshot?.is_admin) return "Apenas administradores podem criar rotas oficiais.";
    try {
      await api.post("/api/admin/routes/official", {
        origin_name: input.originName.trim(),
        destination_name: input.destinationName.trim(),
        stops: input.stops.map((stop) => stop.trim()).filter(Boolean),
        max_detour_min: input.maxDetourMin,
        departure_time: input.departureTime,
        recurring: input.recurring,
        ...(input.recurring ? { weekdays: ["mon", "tue", "wed", "thu", "fri"] } : {}),
      });
      await refreshState(true);
      return null;
    } catch (err) {
      return errorMessage(err);
    }
  };

  const handlePromoteRoute = async (routeId: string): Promise<string | null> => {
    if (!me || !snapshot?.is_admin) return "Apenas administradores podem promover rotas.";
    try {
      await api.post(`/api/admin/routes/${routeId}/promote`, {});
      await refreshState(true);
      return null;
    } catch (err) {
      return errorMessage(err);
    }
  };

  const handleDemoteRoute = async (routeId: string): Promise<string | null> => {
    if (!me || !snapshot?.is_admin) return "Apenas administradores podem alterar rotas oficiais.";
    try {
      await api.post(`/api/admin/routes/${routeId}/demote`, { visibility: "private" });
      await refreshState(true);
      return null;
    } catch (err) {
      return errorMessage(err);
    }
  };

  const handlePublishRequest = async (input: PublishRequestInput): Promise<string | null> => {
    if (!me) return "Sessão indisponível. Entra novamente.";
    if (!canBookRide(me)) {
      return "A tua conta precisa de verificação de passageiro aprovada para publicar pedidos.";
    }
    const originName = input.originName.trim();
    const destinationName = input.destinationName.trim();
    const exactPickupName = input.exactPickupName?.trim() ?? "";
    if (!originName || !destinationName) return "Indica a zona aproximada de origem e o destino do pedido.";
    if ([originName, destinationName, exactPickupName].some((name) => name.length > 80)) {
      return "Os nomes dos locais não podem ter mais de 80 caracteres.";
    }
    if (normalizeText(originName) === normalizeText(destinationName)) {
      return "A origem e o destino têm de ser diferentes.";
    }
    if (!Number.isInteger(input.seats) || input.seats < 1 || input.seats > 8) {
      return "O pedido pode ser para entre 1 e 8 lugares.";
    }
    if (!Number.isInteger(input.offeredPriceKz) || input.offeredPriceKz < MIN_RIDE_PRICE_KZ) {
      return `O valor oferecido tem de ser um número inteiro igual ou superior a ${MIN_RIDE_PRICE_KZ} Kz.`;
    }
    if (input.offeredPriceKz % PRICE_ROUNDING_STEP_KZ !== 0) {
      return `O valor oferecido tem de ser um múltiplo de ${PRICE_ROUNDING_STEP_KZ} Kz.`;
    }
    const normalizedTime = parseTimeLabel(input.time);
    const departureAt = buildDepartureIso(input.date, input.time);
    if (!departureAt || !normalizedTime) return "Data ou hora inválida. Usa DD/MM/AAAA e HH:MM.";
    if (Date.parse(departureAt) <= Date.now()) return "A hora de partida tem de estar no futuro.";
    try {
      await api.post("/api/requests", {
        origin_name: originName,
        destination_name: destinationName,
        ...(exactPickupName ? { exact_pickup_name: exactPickupName } : {}),
        date: input.date,
        time: normalizedTime,
        seats: input.seats,
        offered_price_kz: input.offeredPriceKz,
        max_detour_min: input.maxDetourMin,
        ...(input.notes?.trim() ? { notes: input.notes.trim() } : {}),
      });
      await refreshState(true);
      setStack([{ kind: "requests", initialTab: "mine" }]);
      showToast("Pedido publicado. Os motoristas verificados já o podem ver.");
      return null;
    } catch (err) {
      return errorMessage(err);
    }
  };

  const handleSetExactPickup = async (requestId: string, exactPickupName: string): Promise<string | null> => {
    const name = exactPickupName.trim();
    if (!name) return "Indica o ponto exato de recolha.";
    if (name.length > 80) return "O nome do ponto de recolha não pode ter mais de 80 caracteres.";
    try {
      await api.post(`/api/requests/${requestId}/pickup`, { exact_pickup_name: name });
      await refreshState(true);
      showToast("Ponto exato confirmado.");
      return null;
    } catch (err) {
      return errorMessage(err);
    }
  };

  const handleCancelRequest = async (requestId: string): Promise<string | null> => {
    try {
      await api.post(`/api/requests/${requestId}/cancel`);
      await refreshState(true);
      showToast("Pedido cancelado.");
      return null;
    } catch (err) {
      return errorMessage(err);
    }
  };

  const handleAcceptOffer = async (
    offerId: string,
    method: PaymentMethod,
    exactPickupName?: string,
  ): Promise<string | null> => {
    const exact = exactPickupName?.trim() ?? "";
    try {
      await api.post<{ booking_id: string; thread_id: string }>(`/api/offers/${offerId}/accept`, {
        payment_method: method,
        ...(exact ? { exact_pickup_name: exact } : {}),
      });
      await refreshState(true);
      setStack([{ kind: "my_rides", initialTab: "passenger" }]);
      showToast("Oferta aceite. Reserva confirmada e chat criado.");
      return null;
    } catch (err) {
      return errorMessage(err);
    }
  };

  const handleDeclineOffer = async (offerId: string): Promise<string | null> => {
    try {
      await api.post(`/api/offers/${offerId}/decline`);
      await refreshState(true);
      showToast("Oferta recusada.");
      return null;
    } catch (err) {
      return errorMessage(err);
    }
  };

  const handleWithdrawOffer = async (offerId: string): Promise<string | null> => {
    try {
      await api.post(`/api/offers/${offerId}/withdraw`);
      await refreshState(true);
      showToast("Oferta retirada.");
      return null;
    } catch (err) {
      return errorMessage(err);
    }
  };

  const handleMakeOffer = async (
    requestId: string,
    rideId: string,
    priceKz: number,
    pickupName?: string,
  ): Promise<string | null> => {
    const pickup = pickupName?.trim() ?? "";
    try {
      await api.post(`/api/requests/${requestId}/offers`, {
        ride_id: rideId,
        price_kz: priceKz,
        ...(pickup ? { pickup_name: pickup } : {}),
      });
      await refreshState(true);
      showToast("Oferta enviada ao passageiro.");
      return null;
    } catch (err) {
      return errorMessage(err);
    }
  };

  const handleVerificationSubmit = async (payload: VerificationPayload): Promise<string | null> => {
    try {
      await api.post("/api/verification", payload);
      await refreshState(true);
      showToast("Pedido submetido. A equipa vai rever os teus documentos.");
      return null;
    } catch (err) {
      return errorMessage(err);
    }
  };

  const handleReviewVerification = async (
    verificationId: string,
    action: "approve" | "reject",
    reason?: string,
  ): Promise<string | null> => {
    try {
      await api.post(`/api/admin/verifications/${verificationId}/review`, {
        action,
        ...(reason ? { reason } : {}),
      });
      await refreshState(true);
      showToast(action === "approve" ? "Verificação aprovada." : "Verificação rejeitada.");
      return null;
    } catch (err) {
      return errorMessage(err);
    }
  };

  // ---------------------------------------------------------------------------
  // Publish gating
  // ---------------------------------------------------------------------------
  let publishBlock: PublishBlock | null = null;
  if (me && !(canPublishRide(me) && vehicle)) {
    const v = me.verification;
    const roleAllowsPublish = me.role === "driver" || me.role === "both";
    if (!roleAllowsPublish) {
      publishBlock = {
        reason:
          "A tua conta está definida como passageiro e o tipo de conta não pode ser alterado. Para publicares boleias, cria uma nova conta de motorista.",
      };
    } else if (v.status === "pending") {
      publishBlock = {
        reason:
          "A tua verificação está em análise pela equipa A Boleia. Assim que for aprovada vais poder publicar boleias.",
        resolveBlockedLabel: "Ver perfil",
        action: () => {
          setStack([]);
          setTab("profile");
        },
      };
    } else if (v.status === "rejected") {
      const reason = rejectionReasonLabel(v.rejection_reason);
      publishBlock = {
        reason: `A tua verificação foi rejeitada${reason ? `: ${reason.toLowerCase()}` : ""}. Corrige os documentos e submete novamente.`,
        resolveBlockedLabel: "Corrigir verificação",
        action: () => openRootOverlay({ kind: "verification", defaultLevel: "driver" }),
      };
    } else if (v.status === "expired") {
      publishBlock = {
        reason: "A tua verificação expirou. Renova os documentos para voltares a publicar boleias.",
        resolveBlockedLabel: "Renovar verificação",
        action: () => openRootOverlay({ kind: "verification", defaultLevel: "driver" }),
      };
    } else if (v.status === "approved") {
      if (v.level === "passenger" || !v.license_verified || !v.vehicle_doc_verified) {
        publishBlock = {
          reason:
            "A tua verificação atual é de passageiro. Envia a carta de condução e os dados do veículo para começares a publicar boleias.",
          resolveBlockedLabel: "Pedir verificação de motorista",
          action: () => openRootOverlay({ kind: "verification", defaultLevel: "driver" }),
        };
      } else {
        publishBlock = {
          reason: "Falta registar o teu veículo. Completa os dados do veículo na verificação para poderes publicar.",
          resolveBlockedLabel: "Registar veículo",
          action: () => openRootOverlay({ kind: "verification", defaultLevel: "driver" }),
        };
      }
    } else {
      publishBlock = {
        reason:
          "Precisas de verificação de motorista aprovada para publicar boleias. Envia o BI, uma selfie, a carta de condução e os documentos do veículo.",
        resolveBlockedLabel: "Submeter verificação",
        action: () => openRootOverlay({ kind: "verification", defaultLevel: "driver" }),
      };
    }
  }

  // ---------------------------------------------------------------------------
  // Passenger trip request gating
  // ---------------------------------------------------------------------------
  let bookBlock: PublishBlock | null = null;
  if (me && !canBookRide(me)) {
    const v = me.verification;
    const roleAllowsBook = me.role === "passenger" || me.role === "both";
    if (!roleAllowsBook) {
      bookBlock = {
        reason:
          "A tua conta está definida como motorista e o tipo de conta não pode ser alterado. Para publicares pedidos de viagem, cria uma nova conta de passageiro.",
      };
    } else if (v.status === "pending") {
      bookBlock = {
        reason:
          "A tua verificação está em análise pela equipa A Boleia. Assim que for aprovada vais poder publicar pedidos de viagem.",
        resolveBlockedLabel: "Ver perfil",
        action: () => {
          setStack([]);
          setTab("profile");
        },
      };
    } else if (v.status === "rejected") {
      const reason = rejectionReasonLabel(v.rejection_reason);
      bookBlock = {
        reason: `A tua verificação foi rejeitada${reason ? `: ${reason.toLowerCase()}` : ""}. Corrige os documentos e submete novamente.`,
        resolveBlockedLabel: "Corrigir verificação",
        action: () => openRootOverlay({ kind: "verification", defaultLevel: v.level }),
      };
    } else if (v.status === "expired") {
      bookBlock = {
        reason: "A tua verificação expirou. Renova os documentos para voltares a publicar pedidos de viagem.",
        resolveBlockedLabel: "Renovar verificação",
        action: () => openRootOverlay({ kind: "verification", defaultLevel: v.level }),
      };
    } else if (v.status === "approved") {
      bookBlock = {
        reason:
          "A tua verificação está aprovada, mas falta confirmar o telefone ou email, adicionar foto de perfil ou renovar a validade dos documentos.",
        resolveBlockedLabel: "Ver perfil",
        action: () => {
          setStack([]);
          setTab("profile");
        },
      };
    } else {
      bookBlock = {
        reason:
          "Precisas de verificação de passageiro aprovada para publicar pedidos de viagem. Envia o BI e uma selfie na verificação.",
        resolveBlockedLabel: "Submeter verificação",
        action: () => openRootOverlay({ kind: "verification", defaultLevel: "passenger" }),
      };
    }
  }

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  const renderFallback = (title: string, detail: string, icon: string) => (
    <View style={styles.fallback}>
      <EmptyState icon={icon} title={title} detail={detail} actionLabel="Voltar" onAction={popOverlay} />
    </View>
  );

  const loadingScreen = (
    <View style={styles.centerPage}>
      <Text style={styles.bootMark}>B</Text>
      <Text style={styles.bootTitle}>A Boleia</Text>
      <Text style={styles.bootText}>A abrir a aplicação...</Text>
    </View>
  );

  let body: React.ReactNode;

  if (phase === "booting") {
    body = loadingScreen;
  } else if (phase === "signed_out") {
    body = <AuthScreen notice={authNotice} onAuthenticated={handleAuthenticated} />;
  } else if (phase === "onboarding" && onboardingUser) {
    body = (
      <OnboardingScreen
        user={onboardingUser}
        onComplete={handleOnboarding}
        onLogout={() => {
          void handleLogout();
        }}
      />
    );
  } else if (phase === "unreachable") {
    body = (
      <View style={styles.centerPage}>
        <EmptyState
          icon="!"
          title="Não foi possível contactar o servidor"
          detail={`${startupError || "Verifica a tua ligação à internet."}\nServidor: ${API_URL}`}
          actionLabel="Tentar novamente"
          onAction={() => {
            void bootstrap();
          }}
        />
        <PrimaryButton
          label="Entrar com outro número"
          variant="outline"
          onPress={() => {
            void handleLogout();
          }}
        />
      </View>
    );
  } else if (phase === "ready" && snapshot && me) {
    const top = stack.length > 0 ? stack[stack.length - 1] : null;
    let content: React.ReactNode;

    if (top) {
      if (top.kind === "ride_detail") {
        const ride = rides.find((item) => item.ride_id === top.rideId);
        const route = ride ? routesById.get(ride.route_id) : undefined;
        if (!ride || !route) {
          content = renderFallback("Boleia não encontrada", "Esta boleia já não está disponível.", "⌕");
        } else {
          const alreadyBooked = bookings.some(
            (item) =>
              item.ride_id === ride.ride_id &&
              item.passenger_id === currentUserId &&
              (item.status === "confirmed" || item.status === "completed"),
          );
          content = (
            <RideDetailScreen
              ride={ride}
              route={route}
              alreadyBooked={alreadyBooked}
              isOwnRide={ride.driver_id === currentUserId}
              currentUserId={currentUserId}
              bookings={bookings}
              deviceLocations={activeRideStream.locations}
              locationStreamConnected={activeRideStream.connected}
              sharingLocation={locationSharing.sharingRideId === ride.ride_id}
              startingLocationShare={locationSharing.startingRideId === ride.ride_id}
              locationShareError={locationSharing.errorRideId === ride.ride_id ? locationSharing.error : ""}
              sharingLastSentAt={
                locationSharing.sharingRideId === ride.ride_id ? locationSharing.lastSentAt : null
              }
              onStartLocationShare={() => {
                void locationSharing.startSharing(ride.ride_id);
              }}
              onStopLocationShare={locationSharing.stopSharing}
              onBack={popOverlay}
              onReserve={(method) => handleReserve(ride.ride_id, method)}
              onSpeakToDriver={() => handleSpeakToDriver(ride.ride_id)}
            />
          );
        }
      } else if (top.kind === "my_rides") {
        content = (
          <MyRidesScreen
            currentUserId={currentUserId}
            initialTab={top.initialTab}
            bookings={bookings}
            rides={rides}
            routesById={routesById}
            threads={threads}
            messages={messages}
            payments={payments}
            ratings={ratings}
            profiles={profiles}
            onBack={popOverlay}
            onOpenRide={openRide}
            onOpenChat={openChat}
            onCancelBooking={handleCancelBooking}
            onOpenChatList={openChatListPush}
            onMarkPaid={handleMarkPaid}
            onCompleteRide={handleCompleteRide}
            onCancelRide={handleCancelRide}
            onRate={(rideId, rateeId, title, subtitle) =>
              pushOverlay({ kind: "rate", rideId, rateeId, title, subtitle })
            }
            onTabChange={handleMyRidesTabChange}
            onFindRides={goFindRides}
            onPublish={goPublish}
          />
        );
      } else if (top.kind === "chat_list") {
        content = (
          <ChatListScreen
            currentUserId={currentUserId}
            threads={threads}
            bookings={bookings}
            rides={rides}
            routesById={routesById}
            messages={messages}
            profiles={profiles}
            onBack={popOverlay}
            onOpenChat={openChat}
            onFindRides={goFindRides}
          />
        );
      } else if (top.kind === "chat") {
        const thread = threads.find((item) => item.thread_id === top.threadId);
        const booking = thread ? bookings.find((item) => item.booking_id === thread.booking_id) : undefined;
        const ride = thread ? rides.find((item) => item.ride_id === thread.ride_id) : undefined;
        const route = ride ? routesById.get(ride.route_id) : undefined;
        if (!thread || !booking || !ride || !route) {
          content = renderFallback("Conversa não encontrada", "Esta conversa já não está disponível.", "✉");
        } else {
          content = (
            <ChatScreen
              thread={thread}
              booking={booking}
              ride={ride}
              route={route}
              messages={messages}
              profiles={profiles}
              currentUserId={currentUserId}
              onBack={popOverlay}
              onSend={(bodyText) => handleSendMessage(thread.thread_id, bodyText)}
              onMarkRead={handleMarkRead}
            />
          );
        }
      } else if (top.kind === "edit_profile") {
        content = <EditProfileScreen user={me} onBack={popOverlay} onSave={handleUpdateProfile} />;
      } else if (top.kind === "verification") {
        content = (
          <VerificationScreen
            user={me}
            vehicle={vehicle}
            defaultLevel={top.defaultLevel}
            onBack={popOverlay}
            onSubmit={handleVerificationSubmit}
          />
        );
      } else if (top.kind === "admin") {
        content = (
          <AdminScreen
            verifications={pendingVerifications}
            routes={adminRoutes}
            onBack={popOverlay}
            onReview={handleReviewVerification}
            onCreateOfficialRoute={handleCreateOfficialRoute}
            onPromoteRoute={handlePromoteRoute}
            onDemoteRoute={handleDemoteRoute}
            onUpdateRouteVisibility={handleUpdateRouteVisibility}
          />
        );
      } else if (top.kind === "publish_request") {
        content = (
          <PublishRequestScreen
            onPublish={handlePublishRequest}
            onBack={popOverlay}
            blockedReason={bookBlock?.reason}
            resolveBlockedLabel={bookBlock?.resolveBlockedLabel}
            onResolveBlocked={bookBlock?.action}
            initialOrigin={filters.origin}
            initialDestination={filters.destination}
            initialDate={filters.date}
            initialTime={filters.time}
            initialSeats={filters.seats}
          />
        );
      } else if (top.kind === "requests") {
        content = (
          <RequestsScreen
            currentUserId={currentUserId}
            initialTab={top.initialTab}
            requests={tripRequests}
            offers={requestOffers}
            rides={rides}
            routesById={routesById}
            canDrive={canDrive}
            canBook={canBook}
            bookBlockReason={bookBlock?.reason}
            bookBlockLabel={bookBlock?.resolveBlockedLabel}
            onResolveBookBlock={bookBlock?.action}
            onBack={popOverlay}
            onOpenPublishRequest={() => pushOverlay({ kind: "publish_request" })}
            onSetExactPickup={handleSetExactPickup}
            onCancelRequest={handleCancelRequest}
            onAcceptOffer={handleAcceptOffer}
            onDeclineOffer={handleDeclineOffer}
            onWithdrawOffer={handleWithdrawOffer}
            onMakeOffer={handleMakeOffer}
          />
        );
      } else {
        const target = profiles[top.rateeId];
        if (!target) {
          content = renderFallback("Utilizador não encontrado", "Não foi possível abrir a avaliação.", "★");
        } else {
          content = (
            <RateScreen
              title={top.title}
              subtitle={top.subtitle}
              target={target}
              onBack={popOverlay}
              onSubmit={(stars, comment) => handleRate(top.rideId, top.rateeId, stars, comment)}
            />
          );
        }
      }
    } else {
      switch (tab) {
        case "home":
          content = (
            <HomeScreen
              filters={filters}
              onChangeFilters={setFilters}
              onSearch={handleSearch}
              popularRoutes={popularRoutes}
              onSelectPopular={handleSelectPopular}
              onOpenMyRides={() => openRootOverlay({ kind: "my_rides", initialTab: "passenger" })}
              onOpenChats={() => openRootOverlay({ kind: "chat_list" })}
              onOpenPublishRequest={() => openRootOverlay({ kind: "publish_request" })}
              onOpenRequests={(requestTab) =>
                openRootOverlay({
                  kind: "requests",
                  initialTab: requestTab ?? (canBook ? "mine" : canDrive ? "feed" : "mine"),
                })
              }
              conversationsCount={accessibleThreadIds.size}
            />
          );
          break;
        case "search":
          content = (
            <SearchResultsScreen
              rides={filteredRides}
              routesById={routesById}
              filters={filters}
              hasActiveFilters={hasActiveFilters}
              onOpenRide={openRide}
              onEditSearch={() => {
                setTab("home");
                setStack([]);
              }}
              onResetFilters={() => setFilters(defaultFilters())}
              onPublishRequest={() => openRootOverlay({ kind: "publish_request" })}
            />
          );
          break;
        case "publish":
          content = (
            <PublishRideScreen
              onPublish={handlePublish}
              onCreateRoute={handleCreateRoute}
              onUpdateRouteVisibility={handleUpdateRouteVisibility}
              routes={routes}
              currentUserId={currentUserId}
              maxSeats={vehicle?.seats_total ?? 4}
              blockedReason={publishBlock?.reason}
              resolveBlockedLabel={publishBlock?.resolveBlockedLabel}
              onResolveBlocked={publishBlock?.action}
            />
          );
          break;
        case "profile":
          content = (
            <ProfileScreen
              user={me}
              vehicle={vehicle}
              isAdmin={snapshot.is_admin}
              pendingVerificationsCount={pendingVerifications.length}
              loggingOut={loggingOut}
              onOpenMyRides={() => openRootOverlay({ kind: "my_rides", initialTab: "passenger" })}
              onEditProfile={() => openRootOverlay({ kind: "edit_profile" })}
              onOpenVerification={() => openRootOverlay({ kind: "verification" })}
              onOpenAdmin={() => openRootOverlay({ kind: "admin" })}
              onLogout={() => {
                void handleLogout();
              }}
            />
          );
          break;
        default:
          content = null;
      }
    }

    body = (
      <View style={styles.shell}>
        <View style={styles.content}>
          {syncError ? (
            <View style={styles.syncBanner}>
              <Text style={styles.syncBannerText} numberOfLines={2}>
                Sem ligação ao servidor: {syncError}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Tentar sincronizar novamente"
                onPress={() => {
                  void refreshState(true);
                }}
                style={({ pressed }) => [styles.syncRetry, pressed && styles.pressed]}
              >
                <Text style={styles.syncRetryText}>Tentar novamente</Text>
              </Pressable>
            </View>
          ) : null}
          {content}
          {toast ? (
            <View pointerEvents="none" style={styles.toast}>
              <Text style={styles.toastText}>{toast}</Text>
            </View>
          ) : null}
        </View>
        <BottomTabBar activeTab={tab} onChange={handleTabChange} />
      </View>
    );
  } else {
    body = loadingScreen;
  }

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="dark-content" />
      {body}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.background },
  shell: {
    flex: 1,
    width: "100%",
    maxWidth: theme.sizes.screenMaxWidth,
    alignSelf: "center",
    backgroundColor: theme.colors.background,
  },
  content: { flex: 1, position: "relative" },
  fallback: { flex: 1, padding: theme.spacing.xl, justifyContent: "center" },
  centerPage: {
    flex: 1,
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
    justifyContent: "center",
    padding: theme.spacing.xl,
    gap: theme.spacing.lg,
  },
  bootMark: {
    alignSelf: "center",
    width: 64,
    height: 64,
    borderRadius: 20,
    backgroundColor: theme.colors.primary,
    color: theme.colors.onPrimary,
    fontSize: 36,
    fontWeight: "900",
    textAlign: "center",
    lineHeight: 64,
    overflow: "hidden",
  },
  bootTitle: { ...theme.typography.title, textAlign: "center" },
  bootText: { ...theme.typography.small, textAlign: "center" },
  syncBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing.md,
    backgroundColor: theme.colors.accentSoft,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.sm,
  },
  syncBannerText: { ...theme.typography.small, flex: 1, color: theme.colors.text },
  syncRetry: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.pill,
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
  },
  syncRetryText: { ...theme.typography.smallStrong, fontSize: 12, color: theme.colors.primary },
  pressed: { opacity: 0.75 },
  toast: {
    position: "absolute",
    left: theme.spacing.xl,
    right: theme.spacing.xl,
    bottom: theme.spacing.xl,
    backgroundColor: theme.colors.primaryDark,
    borderRadius: theme.radius.button,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
    zIndex: 20,
    ...theme.shadows.card,
  },
  toastText: { ...theme.typography.smallStrong, color: theme.colors.onPrimary, textAlign: "center" },
});
