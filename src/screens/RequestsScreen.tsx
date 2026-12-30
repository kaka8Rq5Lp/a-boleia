import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { api, errorMessage } from "../api";
import { AvatarVerified } from "../components/AvatarVerified";
import { EmptyState } from "../components/EmptyState";
import { PrimaryButton } from "../components/PrimaryButton";
import { ScreenHeader } from "../components/ScreenHeader";
import { TextInputField } from "../components/TextInputField";
import {
  MAX_DETOUR_KM,
  MIN_RIDE_PRICE_KZ,
  PRICE_ROUNDING_STEP_KZ,
  type PaymentMethod,
  type RequestMatch,
  type RequestOffer,
  type Ride,
  type Route,
  type TripRequest,
} from "../domain/carpooling";
import { formatDepartureDate, formatDepartureTime, formatKz } from "../format";
import { theme } from "../theme";

export type RequestsTab = "mine" | "feed";

export interface RequestsScreenProps {
  currentUserId: string;
  initialTab?: RequestsTab;
  requests: TripRequest[];
  offers: RequestOffer[];
  rides: Ride[];
  routesById: Map<string, Route>;
  canDrive: boolean;
  canBook: boolean;
  bookBlockReason?: string;
  bookBlockLabel?: string;
  onResolveBookBlock?: () => void;
  onBack: () => void;
  onOpenPublishRequest: () => void;
  onSetExactPickup: (requestId: string, exactPickupName: string) => Promise<string | null>;
  onCancelRequest: (requestId: string) => Promise<string | null>;
  onAcceptOffer: (offerId: string, method: PaymentMethod, exactPickupName?: string) => Promise<string | null>;
  onDeclineOffer: (offerId: string) => Promise<string | null>;
  onWithdrawOffer: (offerId: string) => Promise<string | null>;
  onMakeOffer: (requestId: string, rideId: string, priceKz: number, pickupName?: string) => Promise<string | null>;
}

const REQUEST_STATUS_LABEL: Record<TripRequest["status"], string> = {
  open: "Aberto",
  accepted: "Aceite",
  cancelled: "Cancelado",
  expired: "Expirado",
};

const OFFER_STATUS_LABEL: Record<RequestOffer["status"], string> = {
  pending: "Pendente",
  accepted: "Aceite",
  declined: "Recusada",
  withdrawn: "Retirada",
  expired: "Expirada",
};

const PAYMENT_OPTIONS: { value: PaymentMethod; label: string }[] = [
  { value: "cash", label: "Dinheiro ao motorista" },
  { value: "transfer", label: "Transferência bancária" },
];

function StatusPill({ label, tone }: { label: string; tone: "green" | "yellow" | "red" | "muted" }) {
  return (
    <View
      style={[
        styles.pill,
        tone === "green" && styles.pillGreen,
        tone === "yellow" && styles.pillYellow,
        tone === "red" && styles.pillRed,
        tone === "muted" && styles.pillMuted,
      ]}
    >
      <Text
        style={[
          styles.pillText,
          tone === "red" && styles.pillTextRed,
          tone === "muted" && styles.pillTextMuted,
        ]}
      >
        {label}
      </Text>
    </View>
  );
}

function requestTone(status: TripRequest["status"]): "green" | "yellow" | "red" | "muted" {
  if (status === "open") return "yellow";
  if (status === "accepted") return "green";
  return "muted";
}

function offerTone(status: RequestOffer["status"]): "green" | "yellow" | "red" | "muted" {
  if (status === "pending") return "yellow";
  if (status === "accepted") return "green";
  return status === "declined" ? "red" : "muted";
}

function routePointsLabel(route: Route): string {
  const stops = [...route.stops].sort((a, b) => a.order - b.order);
  return [route.origin.name, ...stops.map((stop) => stop.name), route.destination.name].join(" → ");
}

export function RequestsScreen({
  currentUserId,
  initialTab = "mine",
  requests,
  offers,
  rides,
  routesById,
  canDrive,
  canBook,
  bookBlockReason,
  bookBlockLabel,
  onResolveBookBlock,
  onBack,
  onOpenPublishRequest,
  onSetExactPickup,
  onCancelRequest,
  onAcceptOffer,
  onDeclineOffer,
  onWithdrawOffer,
  onMakeOffer,
}: RequestsScreenProps) {
  const [tab, setTab] = useState<RequestsTab>(initialTab === "feed" && canDrive ? "feed" : initialTab);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");

  // Passenger: exact pickup editing and offer acceptance.
  const [pickupEditId, setPickupEditId] = useState<string | null>(null);
  const [pickupEditText, setPickupEditText] = useState("");
  const [acceptingOfferId, setAcceptingOfferId] = useState<string | null>(null);
  const [acceptMethod, setAcceptMethod] = useState<PaymentMethod>("cash");
  const [acceptExactName, setAcceptExactName] = useState("");

  // Driver: matching and offer/counter-proposal form.
  const [matches, setMatches] = useState<RequestMatch[]>([]);
  const [matchesLoading, setMatchesLoading] = useState(false);
  const [matchesError, setMatchesError] = useState("");
  const [matchesVersion, setMatchesVersion] = useState(0);
  const [offerRequestId, setOfferRequestId] = useState<string | null>(null);
  const [offerRideId, setOfferRideId] = useState("");
  const [offerPrice, setOfferPrice] = useState("");
  const [offerPickup, setOfferPickup] = useState("");

  const myRequests = useMemo(
    () =>
      requests
        .filter((request) => request.passenger_id === currentUserId)
        .sort((a, b) => {
          const openDelta = Number(b.status === "open") - Number(a.status === "open");
          return openDelta || Date.parse(a.departure_at) - Date.parse(b.departure_at);
        }),
    [requests, currentUserId],
  );

  const feedRequests = useMemo(
    () => requests.filter((request) => request.passenger_id !== currentUserId && request.status === "open"),
    [requests, currentUserId],
  );

  const openFeedSignature = feedRequests
    .map(
      (request) =>
        `${request.request_id}:${request.updated_at}:${request.seats}:${request.origin.name}:${request.destination.name}:${request.departure_at}`,
    )
    .join("|");

  useEffect(() => {
    if (tab !== "feed" || !canDrive) return;
    let cancelled = false;
    setMatchesLoading(true);
    setMatchesError("");
    void api
      .get<{ matches: RequestMatch[] }>("/api/requests/matches")
      .then((result) => {
        if (cancelled) return;
        setMatches(Array.isArray(result.matches) ? result.matches : []);
      })
      .catch((err) => {
        if (cancelled) return;
        setMatchesError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setMatchesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tab, canDrive, openFeedSignature, matchesVersion]);

  const matchesByRequest = useMemo(() => {
    const map = new Map<string, RequestMatch[]>();
    for (const match of matches) {
      const list = map.get(match.request_id) ?? [];
      list.push(match);
      map.set(match.request_id, list);
    }
    for (const list of map.values()) {
      list.sort(
        (a, b) =>
          Number(b.compatible) - Number(a.compatible) ||
          a.detour_min - b.detour_min ||
          a.detour_km - b.detour_km,
      );
    }
    return map;
  }, [matches]);

  const sortedFeedRequests = useMemo(() => {
    const rank = (request: TripRequest) => {
      const list = matchesByRequest.get(request.request_id) ?? [];
      return list.some((match) => match.compatible) ? 0 : 1;
    };
    return [...feedRequests].sort(
      (a, b) => rank(a) - rank(b) || Date.parse(a.departure_at) - Date.parse(b.departure_at),
    );
  }, [feedRequests, matchesByRequest]);

  const myActiveRides = useMemo(() => {
    const now = Date.now();
    return rides
      .filter(
        (ride) =>
          ride.driver_id === currentUserId &&
          (ride.status === "active" || ride.status === "full") &&
          Date.parse(ride.departure_at) > now,
      )
      .sort((a, b) => Date.parse(a.departure_at) - Date.parse(b.departure_at));
  }, [rides, currentUserId]);

  const runAction = useCallback(
    async (key: string, action: () => Promise<string | null>, onSuccess?: () => void) => {
      if (busyKey) return;
      setBusyKey(key);
      setActionError("");
      try {
        const message = await action();
        if (message) setActionError(message);
        else onSuccess?.();
      } catch (err) {
        setActionError(errorMessage(err));
      } finally {
        setBusyKey(null);
      }
    },
    [busyKey],
  );

  const startPickupEdit = (request: TripRequest) => {
    setPickupEditId(request.request_id);
    setPickupEditText(request.exact_pickup?.name ?? "");
    setActionError("");
  };

  const savePickup = (requestId: string) => {
    const name = pickupEditText.trim();
    if (!name) {
      setActionError("Indica o ponto exato de recolha.");
      return;
    }
    void runAction(
      `pickup:${requestId}`,
      () => onSetExactPickup(requestId, name),
      () => {
        setPickupEditId(null);
        setPickupEditText("");
      },
    );
  };

  const startAccept = (request: TripRequest, offer: RequestOffer) => {
    setAcceptingOfferId(offer.offer_id);
    setAcceptMethod("cash");
    setAcceptExactName(request.exact_pickup?.name ?? "");
    setActionError("");
  };

  const confirmAccept = (offer: RequestOffer) => {
    const exact = acceptExactName.trim();
    const request = requests.find((item) => item.request_id === offer.request_id);
    if (!exact && !request?.exact_pickup) {
      setActionError("Confirma o ponto exato de recolha antes de aceitar a oferta.");
      return;
    }
    void runAction(
      `accept:${offer.offer_id}`,
      () => onAcceptOffer(offer.offer_id, acceptMethod, exact || undefined),
      () => {
        setAcceptingOfferId(null);
        setAcceptExactName("");
      },
    );
  };

  const startOffer = (request: TripRequest) => {
    const list = matchesByRequest.get(request.request_id) ?? [];
    const eligible = myActiveRides.filter((ride) => ride.seats_available >= request.seats);
    const preferred =
      list.find((match) => match.compatible && eligible.some((ride) => ride.ride_id === match.ride_id)) ??
      list.find((match) => eligible.some((ride) => ride.ride_id === match.ride_id));
    const preferredRide = preferred ?? eligible[0];
    setOfferRequestId(request.request_id);
    setOfferRideId(preferredRide?.ride_id ?? "");
    setOfferPrice(String(request.offered_price_kz));
    setOfferPickup(request.origin.name);
    setActionError("");
  };

  const submitOffer = (request: TripRequest) => {
    if (!offerRideId) {
      setActionError("Escolhe uma boleia tua para responder a este pedido.");
      return;
    }
    const priceValue = Number(offerPrice.trim());
    if (!Number.isInteger(priceValue) || priceValue < MIN_RIDE_PRICE_KZ) {
      setActionError(`O valor da oferta tem de ser um número inteiro igual ou superior a ${MIN_RIDE_PRICE_KZ} Kz.`);
      return;
    }
    if (priceValue % PRICE_ROUNDING_STEP_KZ !== 0) {
      setActionError(`O valor da oferta tem de ser um múltiplo de ${PRICE_ROUNDING_STEP_KZ} Kz.`);
      return;
    }
    void runAction(
      `offer:${request.request_id}`,
      () => onMakeOffer(request.request_id, offerRideId, priceValue, offerPickup.trim() || undefined),
      () => {
        setOfferRequestId(null);
        setOfferRideId("");
      },
    );
  };

  const renderMyRequest = (request: TripRequest) => {
    const requestOffers = offers
      .filter((offer) => offer.request_id === request.request_id)
      .sort(
        (a, b) =>
          Number(b.status === "pending") - Number(a.status === "pending") ||
          Date.parse(b.created_at) - Date.parse(a.created_at),
      );
    return (
      <View key={request.request_id} style={styles.card}>
        <View style={styles.cardTop}>
          <View style={styles.cardTopCopy}>
            <Text style={styles.routeTitle} numberOfLines={2}>
              {request.origin.name} → {request.destination.name}
            </Text>
            <Text style={styles.meta}>
              {formatDepartureDate(request.departure_at)} às {formatDepartureTime(request.departure_at)} ·{" "}
              {request.seats} {request.seats === 1 ? "lugar" : "lugares"}
            </Text>
          </View>
          <StatusPill label={REQUEST_STATUS_LABEL[request.status]} tone={requestTone(request.status)} />
        </View>

        <View style={styles.factRow}>
          <View style={styles.factBox}>
            <Text style={styles.factLabel}>Valor oferecido</Text>
            <Text style={styles.factValue}>{formatKz(request.offered_price_kz)}</Text>
          </View>
          <View style={styles.factBox}>
            <Text style={styles.factLabel}>Desvio máx.</Text>
            <Text style={styles.factValue}>
              {request.max_detour_min} min · {MAX_DETOUR_KM} km
            </Text>
          </View>
        </View>

        {request.notes ? <Text style={styles.notes}>“{request.notes}”</Text> : null}

        <View style={styles.pickupBox}>
          <Text style={styles.pickupLabel}>Ponto exato de recolha (privado)</Text>
          <Text style={styles.pickupValue}>
            {request.exact_pickup ? request.exact_pickup.name : "Ainda por confirmar"}
          </Text>
          {pickupEditId === request.request_id ? (
            <View style={styles.inlineForm}>
              <TextInputField
                label="Ponto exato"
                value={pickupEditText}
                onChangeText={setPickupEditText}
                placeholder="Ex: Rua da Igreja, Estalagem"
                autoCapitalize="words"
                editable={busyKey === null}
                containerStyle={styles.inlineField}
                hint="Nunca aparece na boleia pública antes da reserva."
              />
              <View style={styles.actionRow}>
                <PrimaryButton
                  label={busyKey === `pickup:${request.request_id}` ? "A guardar..." : "Guardar ponto"}
                  small
                  onPress={() => savePickup(request.request_id)}
                  disabled={busyKey !== null}
                />
                <PrimaryButton
                  label="Cancelar"
                  variant="outline"
                  small
                  onPress={() => {
                    setPickupEditId(null);
                    setActionError("");
                  }}
                  disabled={busyKey !== null}
                />
              </View>
            </View>
          ) : request.status === "open" ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => startPickupEdit(request)}
              disabled={busyKey !== null}
              style={({ pressed }) => [styles.linkButton, pressed && styles.pressed]}
            >
              <Text style={styles.linkButtonText}>
                {request.exact_pickup ? "Alterar ponto exato" : "Confirmar ponto exato"}
              </Text>
            </Pressable>
          ) : null}
        </View>

        {request.status === "open" ? (
          <PrimaryButton
            label={busyKey === `cancelRequest:${request.request_id}` ? "A cancelar..." : "Cancelar pedido"}
            variant="outline"
            small
            onPress={() =>
              void runAction(`cancelRequest:${request.request_id}`, () => onCancelRequest(request.request_id))
            }
            disabled={busyKey !== null}
            style={styles.spacedButton}
          />
        ) : null}

        <View style={styles.divider} />
        <Text style={styles.sectionLabel}>
          {requestOffers.length === 0
            ? "Ainda sem ofertas de motoristas"
            : `${requestOffers.length} ${requestOffers.length === 1 ? "oferta recebida" : "ofertas recebidas"}`}
        </Text>

        {requestOffers.map((offer) => {
          const ride = rides.find((item) => item.ride_id === offer.ride_id);
          const route = ride ? routesById.get(ride.route_id) : undefined;
          const accepting = acceptingOfferId === offer.offer_id;
          const canActOnOffer = request.status === "open" && offer.status === "pending";
          return (
            <View key={offer.offer_id} style={styles.offerCard}>
              <View style={styles.offerTop}>
                <View style={styles.offerDriver}>
                  {offer.driver_public ? (
                    <AvatarVerified profile={offer.driver_public} size={36} showTrips={false} />
                  ) : null}
                  <View style={styles.offerCopy}>
                    <Text style={styles.offerPrice}>{formatKz(offer.price_kz)}</Text>
                    <Text style={styles.meta} numberOfLines={1}>
                      Recolha: {offer.pickup.name}
                    </Text>
                    <Text style={styles.meta}>
                      +{offer.detour_min} min · {offer.detour_km} km de desvio
                      {route ? ` · ${route.origin.name} → ${route.destination.name}` : ""}
                    </Text>
                    {ride ? (
                      <Text style={styles.meta}>
                        Boleia: {formatDepartureDate(ride.departure_at)} às {formatDepartureTime(ride.departure_at)}
                      </Text>
                    ) : null}
                  </View>
                </View>
                <StatusPill label={OFFER_STATUS_LABEL[offer.status]} tone={offerTone(offer.status)} />
              </View>

              {canActOnOffer ? (
                <View style={styles.actionRow}>
                  <PrimaryButton
                    label={accepting ? "A selecionar..." : "Aceitar"}
                    small
                    onPress={() => startAccept(request, offer)}
                    disabled={busyKey !== null}
                    style={styles.flexButton}
                  />
                  <PrimaryButton
                    label={busyKey === `decline:${offer.offer_id}` ? "A recusar..." : "Recusar"}
                    variant="outline"
                    small
                    onPress={() => void runAction(`decline:${offer.offer_id}`, () => onDeclineOffer(offer.offer_id))}
                    disabled={busyKey !== null}
                    style={styles.flexButton}
                  />
                </View>
              ) : null}

              {accepting && canActOnOffer ? (
                <View style={styles.acceptPanel}>
                  <Text style={styles.sectionLabel}>Confirmar reserva com esta oferta</Text>
                  <Text style={styles.meta}>
                    Forma de pagamento
                  </Text>
                  <View style={styles.chipRow}>
                    {PAYMENT_OPTIONS.map((option) => {
                      const active = acceptMethod === option.value;
                      return (
                        <Pressable
                          key={option.value}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: active, selected: active }}
                          onPress={() => setAcceptMethod(option.value)}
                          disabled={busyKey !== null}
                          style={({ pressed }) => [styles.chip, active && styles.chipActive, pressed && styles.pressed]}
                        >
                          <Text style={[styles.chipText, active && styles.chipTextActive]}>{option.label}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  <TextInputField
                    label="Ponto exato de recolha"
                    value={acceptExactName}
                    onChangeText={setAcceptExactName}
                    placeholder="Ex: Rua da Igreja, Estalagem"
                    autoCapitalize="words"
                    editable={busyKey === null}
                    containerStyle={styles.inlineField}
                    hint="Obrigatório. O desvio é recalculado com este ponto antes de criar a reserva."
                  />
                  <View style={styles.actionRow}>
                    <PrimaryButton
                      label={busyKey === `accept:${offer.offer_id}` ? "A confirmar..." : "Confirmar reserva"}
                      small
                      onPress={() => confirmAccept(offer)}
                      disabled={busyKey !== null}
                      style={styles.flexButton}
                    />
                    <PrimaryButton
                      label="Fechar"
                      variant="outline"
                      small
                      onPress={() => {
                        setAcceptingOfferId(null);
                        setActionError("");
                      }}
                      disabled={busyKey !== null}
                    />
                  </View>
                </View>
              ) : null}
            </View>
          );
        })}
      </View>
    );
  };

  const renderFeedRequest = (request: TripRequest) => {
    const list = matchesByRequest.get(request.request_id) ?? [];
    const compatible = list.filter((match) => match.compatible);
    const best = compatible[0] ?? list[0];
    const myOffers = offers
      .filter((offer) => offer.request_id === request.request_id && offer.driver_id === currentUserId)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    const eligibleRides = myActiveRides.filter((ride) => ride.seats_available >= request.seats);
    const openForm = offerRequestId === request.request_id;
    const pendingOffer = myOffers.find((offer) => offer.status === "pending");

    return (
      <View key={request.request_id} style={styles.card}>
        <View style={styles.cardTop}>
          <View style={styles.driverHead}>
            {request.passenger_public ? (
              <AvatarVerified profile={request.passenger_public} size={40} showTrips={false} />
            ) : null}
            <View style={styles.cardTopCopy}>
              <Text style={styles.routeTitle} numberOfLines={2}>
                {request.origin.name} → {request.destination.name}
              </Text>
              <Text style={styles.meta}>
                {formatDepartureDate(request.departure_at)} às {formatDepartureTime(request.departure_at)} ·{" "}
                {request.seats} {request.seats === 1 ? "lugar" : "lugares"}
              </Text>
            </View>
          </View>
          <StatusPill label={formatKz(request.offered_price_kz)} tone="green" />
        </View>

        <View style={styles.matchRow}>
          {matchesLoading && list.length === 0 ? (
            <Text style={styles.matchText}>A calcular compatibilidade...</Text>
          ) : best ? (
            <StatusPill
              label={`${best.compatible ? "Boleia compatível" : "Fora do limite"} · +${best.detour_min} min · ${best.detour_km} km`}
              tone={best.compatible ? "green" : "red"}
            />
          ) : (
            <Text style={styles.matchText}>Sem boleia tua compatível com este pedido.</Text>
          )}
          {best && best.compatible && best.max_detour_min ? (
            <Text style={styles.matchText}>Limite: {best.max_detour_min} min / {MAX_DETOUR_KM} km</Text>
          ) : null}
        </View>

        <Text style={styles.meta}>
          Zona aproximada: {request.origin.name} · desvio máx. pedido: {request.max_detour_min} min · limite {MAX_DETOUR_KM} km
        </Text>
        {request.notes ? <Text style={styles.notes}>“{request.notes}”</Text> : null}
        <Text style={styles.privacyNote}>
          O ponto exato de recolha só é revelado depois de a reserva ser confirmada.
        </Text>

        {myOffers.length > 0 ? (
          <View style={styles.myOffersBox}>
            {myOffers.map((offer) => (
              <View key={offer.offer_id} style={styles.myOfferRow}>
                <View style={styles.myOfferCopy}>
                  <Text style={styles.myOfferTitle}>
                    A tua oferta: {formatKz(offer.price_kz)} · {offer.pickup.name}
                  </Text>
                  <Text style={styles.meta}>
                    +{offer.detour_min} min · {offer.detour_km} km
                  </Text>
                </View>
                <StatusPill label={OFFER_STATUS_LABEL[offer.status]} tone={offerTone(offer.status)} />
                {offer.status === "pending" ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void runAction(`withdraw:${offer.offer_id}`, () => onWithdrawOffer(offer.offer_id))}
                    disabled={busyKey !== null}
                    style={({ pressed }) => [styles.linkButton, pressed && styles.pressed]}
                  >
                    <Text style={styles.dangerLinkText}>
                      {busyKey === `withdraw:${offer.offer_id}` ? "A retirar..." : "Retirar"}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ))}
          </View>
        ) : null}

        {!openForm ? (
          <PrimaryButton
            label={pendingOffer ? "Alterar oferta / contrapropor" : "Aceitar valor ou contrapropor"}
            small
            variant={pendingOffer ? "outline" : "primary"}
            onPress={() => startOffer(request)}
            disabled={busyKey !== null}
            style={styles.spacedButton}
          />
        ) : (
          <View style={styles.offerForm}>
            <Text style={styles.sectionLabel}>Boleia tua para este pedido</Text>
            {eligibleRides.length === 0 ? (
              <Text style={styles.errorInline}>
                Não tens boleias ativas com {request.seats} {request.seats === 1 ? "lugar livre" : "lugares livres"}.
                Publica uma boleia primeiro.
              </Text>
            ) : (
              eligibleRides.map((ride) => {
                const route = routesById.get(ride.route_id);
                const match = list.find((item) => item.ride_id === ride.ride_id);
                const active = offerRideId === ride.ride_id;
                return (
                  <Pressable
                    key={ride.ride_id}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: active, selected: active }}
                    onPress={() => setOfferRideId(ride.ride_id)}
                    disabled={busyKey !== null}
                    style={({ pressed }) => [styles.rideOption, active && styles.rideOptionActive, pressed && styles.pressed]}
                  >
                    <View style={styles.rideOptionCopy}>
                      <Text style={styles.rideOptionTitle} numberOfLines={1}>
                        {route ? `${route.origin.name} → ${route.destination.name}` : "Boleia"}
                      </Text>
                      <Text style={styles.meta}>
                        {formatDepartureDate(ride.departure_at)} às {formatDepartureTime(ride.departure_at)} ·{" "}
                        {ride.seats_available} livres
                      </Text>
                      {match ? (
                        <Text style={[styles.matchBadgeText, match.compatible ? styles.matchOk : styles.matchBad]}>
                          {match.compatible ? "Compatível" : "Fora do limite"} · +{match.detour_min} min ·{" "}
                          {match.detour_km} km
                        </Text>
                      ) : null}
                    </View>
                  </Pressable>
                );
              })
            )}
            <TextInputField
              label="Valor total (Kz)"
              value={offerPrice}
              onChangeText={setOfferPrice}
              placeholder={String(request.offered_price_kz)}
              keyboardType="number-pad"
              editable={busyKey === null}
              containerStyle={styles.formField}
              hint={`Mantém ${formatKz(request.offered_price_kz)} para aceitar o valor ou propõe outro múltiplo de ${PRICE_ROUNDING_STEP_KZ} Kz (mínimo ${MIN_RIDE_PRICE_KZ} Kz).`}
            />
            <TextInputField
              label="Ponto de recolha proposto (opcional)"
              value={offerPickup}
              onChangeText={setOfferPickup}
              placeholder={request.origin.name}
              autoCapitalize="words"
              editable={busyKey === null}
              containerStyle={styles.formField}
              hint="Podes indicar um ponto de encontro na zona aproximada. O passageiro confirma o ponto exato antes da reserva."
            />
            <View style={styles.actionRow}>
              <PrimaryButton
                label={busyKey === `offer:${request.request_id}` ? "A enviar..." : "Enviar oferta"}
                small
                onPress={() => submitOffer(request)}
                disabled={busyKey !== null || eligibleRides.length === 0}
                style={styles.flexButton}
              />
              <PrimaryButton
                label="Fechar"
                variant="outline"
                small
                onPress={() => {
                  setOfferRequestId(null);
                  setActionError("");
                }}
                disabled={busyKey !== null}
              />
            </View>
          </View>
        )}
      </View>
    );
  };

  return (
    <View style={styles.root}>
      <ScreenHeader
        title="Pedidos de viagem"
        subtitle="Passageiros procuram boleias · motoristas respondem"
        onBack={onBack}
        right={
          tab === "mine" ? (
            <PrimaryButton label="Novo pedido" small variant="soft" onPress={onOpenPublishRequest} />
          ) : (
            <PrimaryButton
              label={matchesLoading ? "A atualizar..." : "Atualizar"}
              small
              variant="soft"
              onPress={() => setMatchesVersion((value) => value + 1)}
              disabled={matchesLoading || !canDrive}
            />
          )
        }
      />
      <View style={styles.tabBar}>
        <Pressable
          accessibilityRole="tab"
          accessibilityState={{ selected: tab === "mine" }}
          onPress={() => {
            setTab("mine");
            setActionError("");
            setOfferRequestId(null);
          }}
          style={({ pressed }) => [styles.tabButton, tab === "mine" && styles.tabButtonActive, pressed && styles.pressed]}
        >
          <Text style={[styles.tabText, tab === "mine" && styles.tabTextActive]}>Os meus pedidos</Text>
        </Pressable>
        <Pressable
          accessibilityRole="tab"
          accessibilityState={{ selected: tab === "feed" }}
          onPress={() => {
            setTab("feed");
            setActionError("");
            setAcceptingOfferId(null);
          }}
          style={({ pressed }) => [styles.tabButton, tab === "feed" && styles.tabButtonActive, pressed && styles.pressed]}
        >
          <Text style={[styles.tabText, tab === "feed" && styles.tabTextActive]}>Pedidos de passageiros</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        {actionError ? <Text style={styles.errorBanner}>{actionError}</Text> : null}

        {tab === "mine" ? (
          <>
            {bookBlockReason ? (
              <View style={styles.blockCard}>
                <Text style={styles.blockTitle}>Ainda não podes publicar pedidos</Text>
                <Text style={styles.blockText}>{bookBlockReason}</Text>
                {bookBlockLabel && onResolveBookBlock ? (
                  <PrimaryButton
                    label={bookBlockLabel}
                    small
                    variant="outline"
                    onPress={onResolveBookBlock}
                    style={styles.blockButton}
                  />
                ) : null}
              </View>
            ) : (
              <View style={styles.infoBox}>
                <Text style={styles.infoIcon}>🔎</Text>
                <Text style={styles.infoText}>
                  Publica o teu pedido com a zona aproximada e o valor que ofereces. Os motoristas verificados podem
                  aceitar ou contrapropor; só tu vês e confirmas o ponto exato de recolha.
                </Text>
              </View>
            )}
            {myRequests.length === 0 ? (
              <EmptyState
                icon="＋"
                title="Ainda não publicaste pedidos"
                detail={
                  canBook
                    ? "Diz para onde vais, quando e quanto ofereces. Motoristas verificados com boleias compatíveis vão poder responder."
                    : "Quando tiveres verificação de passageiro aprovada, podes publicar pedidos de viagem."
                }
                actionLabel={canBook ? "Publicar pedido" : undefined}
                onAction={canBook ? onOpenPublishRequest : undefined}
              />
            ) : (
              myRequests.map(renderMyRequest)
            )}
          </>
        ) : !canDrive ? (
          <View style={styles.blockCard}>
            <EmptyState
              icon="🔒"
              title="Só motoristas verificados veem pedidos"
              detail="Precisas de verificação de motorista aprovada e um veículo registado para ver pedidos de passageiros, calcular desvios e enviar ofertas ou contrapropostas."
            />
          </View>
        ) : (
          <>
            <View style={styles.infoBox}>
              <Text style={styles.infoIcon}>🧭</Text>
              <Text style={styles.infoText}>
                Pedidos ordenados por compatibilidade com as tuas boleias. O desvio máximo é o menor entre a tua rota e o
                pedido do passageiro, e nunca mais de {MAX_DETOUR_KM} km.
              </Text>
            </View>
            {matchesError ? (
              <View style={styles.warningBox}>
                <Text style={styles.warningText}>Não foi possível calcular compatibilidades: {matchesError}</Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setMatchesVersion((value) => value + 1)}
                  style={({ pressed }) => [styles.linkButton, pressed && styles.pressed]}
                >
                  <Text style={styles.linkButtonText}>Tentar novamente</Text>
                </Pressable>
              </View>
            ) : null}
            {sortedFeedRequests.length === 0 ? (
              <EmptyState
                icon="⌕"
                title="Sem pedidos abertos"
                detail="Quando um passageiro publicar um pedido de viagem, aparece aqui. Podes atualizar a lista ou verificar mais tarde."
              />
            ) : (
              sortedFeedRequests.map(renderFeedRequest)
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.background },
  page: {
    padding: theme.spacing.xl,
    paddingBottom: theme.spacing.xxxl,
    width: "100%",
    maxWidth: theme.sizes.screenMaxWidth,
    alignSelf: "center",
  },
  tabBar: {
    flexDirection: "row",
    backgroundColor: theme.colors.card,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
    paddingHorizontal: theme.spacing.xl,
    paddingTop: theme.spacing.sm,
    gap: theme.spacing.sm,
  },
  tabButton: {
    flex: 1,
    alignItems: "center",
    paddingVertical: theme.spacing.md,
    borderBottomWidth: 3,
    borderBottomColor: "transparent",
  },
  tabButtonActive: { borderBottomColor: theme.colors.primary },
  tabText: { ...theme.typography.smallStrong, color: theme.colors.textMuted },
  tabTextActive: { color: theme.colors.primary },
  card: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.card,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.lg,
    ...theme.shadows.card,
  },
  cardTop: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: theme.spacing.md },
  cardTopCopy: { flex: 1 },
  driverHead: { flexDirection: "row", alignItems: "center", gap: theme.spacing.md, flex: 1 },
  routeTitle: { ...theme.typography.section, fontSize: 17 },
  meta: { ...theme.typography.small, fontSize: 12, marginTop: 3 },
  pill: { borderRadius: theme.radius.pill, paddingHorizontal: theme.spacing.sm, paddingVertical: 4 },
  pillGreen: { backgroundColor: theme.colors.primarySoft },
  pillYellow: { backgroundColor: theme.colors.accentSoft },
  pillRed: { backgroundColor: theme.colors.dangerSoft },
  pillMuted: { backgroundColor: theme.colors.background, borderWidth: 1, borderColor: theme.colors.border },
  pillText: { ...theme.typography.smallStrong, fontSize: 11, color: theme.colors.primaryDark },
  pillTextRed: { color: theme.colors.danger },
  pillTextMuted: { color: theme.colors.textMuted },
  factRow: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm, marginTop: theme.spacing.md },
  factBox: {
    flexGrow: 1,
    flexBasis: 130,
    backgroundColor: theme.colors.background,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
  },
  factLabel: { ...theme.typography.caption, fontSize: 10 },
  factValue: { ...theme.typography.smallStrong, marginTop: 2 },
  notes: {
    ...theme.typography.body,
    color: theme.colors.textMuted,
    fontSize: 13,
    marginTop: theme.spacing.md,
    backgroundColor: theme.colors.background,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
  },
  pickupBox: {
    marginTop: theme.spacing.md,
    backgroundColor: theme.colors.primarySoft,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
  },
  pickupLabel: { ...theme.typography.caption, fontSize: 10, color: theme.colors.primaryDark },
  pickupValue: { ...theme.typography.smallStrong, marginTop: 2 },
  inlineForm: { marginTop: theme.spacing.md },
  inlineField: { marginBottom: theme.spacing.sm },
  linkButton: { alignSelf: "flex-start", paddingVertical: theme.spacing.xs },
  linkButtonText: { ...theme.typography.smallStrong, color: theme.colors.primary, fontSize: 12 },
  dangerLinkText: { ...theme.typography.smallStrong, color: theme.colors.danger, fontSize: 12 },
  pressed: { opacity: 0.75 },
  spacedButton: { marginTop: theme.spacing.md },
  divider: { height: 1, backgroundColor: theme.colors.border, marginVertical: theme.spacing.lg },
  sectionLabel: { ...theme.typography.smallStrong, marginBottom: theme.spacing.sm },
  offerCard: {
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.sm,
    backgroundColor: theme.colors.background,
  },
  offerTop: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: theme.spacing.sm },
  offerDriver: { flexDirection: "row", alignItems: "flex-start", gap: theme.spacing.sm, flex: 1 },
  offerCopy: { flex: 1 },
  offerPrice: { ...theme.typography.subtitle, color: theme.colors.primaryDark },
  actionRow: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm, marginTop: theme.spacing.md, alignItems: "center" },
  flexButton: { flexGrow: 1, flexBasis: 130 },
  acceptPanel: {
    marginTop: theme.spacing.md,
    paddingTop: theme.spacing.md,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm, marginTop: theme.spacing.xs, marginBottom: theme.spacing.md },
  chip: {
    borderWidth: 1.5,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    backgroundColor: theme.colors.card,
  },
  chipActive: { borderColor: theme.colors.primary, backgroundColor: theme.colors.primarySoft },
  chipText: { ...theme.typography.smallStrong, fontSize: 12, color: theme.colors.text },
  chipTextActive: { color: theme.colors.primaryDark },
  matchRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: theme.spacing.sm, marginTop: theme.spacing.md },
  matchText: { ...theme.typography.small, fontSize: 12 },
  privacyNote: { ...theme.typography.small, fontSize: 11, marginTop: theme.spacing.sm, fontStyle: "italic" },
  myOffersBox: {
    marginTop: theme.spacing.md,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
    paddingTop: theme.spacing.sm,
  },
  myOfferRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: theme.spacing.sm, paddingVertical: theme.spacing.xs },
  myOfferCopy: { flexGrow: 1, flexBasis: 180 },
  myOfferTitle: { ...theme.typography.smallStrong, fontSize: 12 },
  offerForm: {
    marginTop: theme.spacing.md,
    paddingTop: theme.spacing.md,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
  rideOption: {
    borderWidth: 1.5,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.sm,
    backgroundColor: theme.colors.card,
  },
  rideOptionActive: { borderColor: theme.colors.primary, backgroundColor: theme.colors.primarySoft },
  rideOptionCopy: { flex: 1 },
  rideOptionTitle: { ...theme.typography.smallStrong, color: theme.colors.text },
  matchBadgeText: { ...theme.typography.smallStrong, fontSize: 11, marginTop: 2 },
  matchOk: { color: theme.colors.primary },
  matchBad: { color: theme.colors.danger },
  formField: { marginTop: theme.spacing.md, marginBottom: 0 },
  errorInline: { ...theme.typography.smallStrong, color: theme.colors.danger, fontSize: 12, marginBottom: theme.spacing.sm },
  errorBanner: {
    ...theme.typography.smallStrong,
    color: theme.colors.danger,
    backgroundColor: theme.colors.dangerSoft,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.lg,
    textAlign: "center",
  },
  infoBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: theme.spacing.md,
    backgroundColor: theme.colors.primarySoft,
    borderRadius: theme.radius.button,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.lg,
  },
  infoIcon: { fontSize: 16 },
  infoText: { ...theme.typography.small, color: theme.colors.primaryDark, flex: 1 },
  warningBox: {
    backgroundColor: theme.colors.accentSoft,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.lg,
  },
  warningText: { ...theme.typography.small, color: theme.colors.text },
  blockCard: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.card,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.lg,
    ...theme.shadows.card,
  },
  blockTitle: { ...theme.typography.section, fontSize: 17 },
  blockText: { ...theme.typography.small, marginTop: theme.spacing.xs },
  blockButton: { marginTop: theme.spacing.md },
});
