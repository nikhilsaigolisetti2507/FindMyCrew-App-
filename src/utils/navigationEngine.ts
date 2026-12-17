import { LatLngPoint, NavigationStep } from '../types';
import { haversineDistanceMeters } from '../services/map/placesAndDirectionsService';

export const OFF_ROUTE_THRESHOLD_METERS = 55;
export const ARRIVAL_THRESHOLD_METERS = 30;
export const MAX_ACCURACY_FOR_REROUTE_METERS = 45;
export const REROUTE_COOLDOWN_MS = 12000;
export const REQUIRED_CONSECUTIVE_OFF_ROUTE = 2;

export type NavigationIconKind =
  | 'straight'
  | 'turn-left'
  | 'turn-right'
  | 'slight-left'
  | 'slight-right'
  | 'sharp-left'
  | 'sharp-right'
  | 'uturn'
  | 'roundabout'
  | 'depart'
  | 'arrive';

export interface ActiveNavigationState {
  activeStepIndex: number;
  currentStep: NavigationStep | null;
  nextStep: NavigationStep | null;
  iconKind: NavigationIconKind;
  headlineInstruction: string;
  secondaryDetail: string | null;
  distanceToManeuverMeters: number;
  remainingDistanceMeters: number;
  remainingDurationSeconds: number;
  distanceFromRouteMeters: number;
  arrived: boolean;
  isOffRouteCandidate: boolean;
  estimatedHeadingDegrees: number | null;
}

export interface NavigationProgressInput {
  userLat: number;
  userLng: number;
  userHeading?: number | null;
  userSpeedMps?: number | null;
  gpsAccuracyMeters?: number | null;
  previousHeadingDegrees?: number | null;
  routeCoordinates: LatLngPoint[];
  totalDistanceMeters: number;
  totalDurationSeconds: number;
  steps?: NavigationStep[];
  previousStepIndex?: number;
}

export function formatNavDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return '--';
  if (meters < 1000) {
    const rounded = meters >= 100 ? Math.round(meters / 10) * 10 : Math.max(5, Math.round(meters / 5) * 5);
    return `${rounded} m`;
  }
  const km = meters / 1000;
  return `${km >= 10 ? km.toFixed(0) : km.toFixed(1)} km`;
}

export function formatNavEta(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '< 1 min';
  const mins = Math.max(1, Math.round(seconds / 60));
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs} hr ${rem} min` : `${hrs} hr`;
}

export function formatArrivalClock(remainingDurationSeconds: number, nowMs = Date.now()): string {
  const arrival = new Date(nowMs + Math.max(0, remainingDurationSeconds) * 1000);
  return arrival.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function resolveManeuverIcon(
  maneuverType?: string | null,
  maneuverModifier?: string | null
): NavigationIconKind {
  const t = (maneuverType || '').toLowerCase();
  const m = (maneuverModifier || '').toLowerCase();

  if (t === 'arrive') return 'arrive';
  if (t === 'depart') return 'depart';
  if (t.includes('roundabout') || t.includes('rotary')) return 'roundabout';
  if (m.includes('uturn') || m.includes('u-turn')) return 'uturn';
  if (m.includes('sharp left')) return 'sharp-left';
  if (m.includes('sharp right')) return 'sharp-right';
  if (m.includes('slight left') || m.includes('keep left')) return 'slight-left';
  if (m.includes('slight right') || m.includes('keep right')) return 'slight-right';
  if (m.includes('left')) return 'turn-left';
  if (m.includes('right')) return 'turn-right';
  return 'straight';
}

export function normalizeAngleDeltaDegrees(next: number, prev: number): number {
  let delta = ((next - prev) % 360 + 540) % 360 - 180;
  if (delta <= -180) delta += 360;
  return delta;
}

export function smoothHeadingDegrees(
  prevHeading: number | null | undefined,
  nextHeading: number | null | undefined,
  alpha = 0.38
): number | null {
  if (typeof nextHeading !== 'number' || !Number.isFinite(nextHeading)) {
    return typeof prevHeading === 'number' && Number.isFinite(prevHeading)
      ? ((prevHeading % 360) + 360) % 360
      : null;
  }
  const normalizedNext = ((nextHeading % 360) + 360) % 360;
  if (typeof prevHeading !== 'number' || !Number.isFinite(prevHeading)) {
    return normalizedNext;
  }
  const normalizedPrev = ((prevHeading % 360) + 360) % 360;
  const delta = normalizeAngleDeltaDegrees(normalizedNext, normalizedPrev);
  if (Math.abs(delta) < 4.0) {
    return normalizedPrev;
  }
  return (((normalizedPrev + delta * alpha) % 360) + 360) % 360;
}

export function computeLookAheadRouteBearing(
  coords: LatLngPoint[],
  segIdx: number,
  fraction: number,
  lookAheadMeters = 36
): number | null {
  if (coords.length < 2) return null;
  const i = Math.max(0, Math.min(coords.length - 2, segIdx));
  const a = coords[i];
  const b = coords[i + 1];
  const startPt: LatLngPoint = {
    latitude: a.latitude + (b.latitude - a.latitude) * fraction,
    longitude: a.longitude + (b.longitude - a.longitude) * fraction,
  };

  let remainingLookAhead = lookAheadMeters;
  let prev = startPt;
  let targetPt = b;
  let idx = i + 1;

  while (idx < coords.length) {
    const next = coords[idx];
    const segLen = haversineDistanceMeters(prev, next);
    if (segLen >= remainingLookAhead && segLen > 0.5) {
      const ratio = remainingLookAhead / segLen;
      targetPt = {
        latitude: prev.latitude + (next.latitude - prev.latitude) * ratio,
        longitude: prev.longitude + (next.longitude - prev.longitude) * ratio,
      };
      break;
    }
    remainingLookAhead -= segLen;
    targetPt = next;
    prev = next;
    idx += 1;
  }

  if (haversineDistanceMeters(startPt, targetPt) < 1.5) {
    if (i + 1 < coords.length) {
      return computeBearingDegrees(coords[i], coords[coords.length - 1]);
    }
    return null;
  }
  return computeBearingDegrees(startPt, targetPt);
}

export function computeBearingDegrees(a: LatLngPoint, b: LatLngPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  const brng = (Math.atan2(y, x) * 180) / Math.PI;
  return (brng + 360) % 360;
}

function pointToSegmentDistanceMeters(
  p: LatLngPoint,
  a: LatLngPoint,
  b: LatLngPoint
): { distanceMeters: number; fraction: number } {
  const rad = Math.PI / 180;
  const cosLat = Math.cos(p.latitude * rad);
  const kx = 111320 * Math.max(0.15, cosLat);
  const ky = 110540;

  const ax = (a.longitude - p.longitude) * kx;
  const ay = (a.latitude - p.latitude) * ky;
  const bx = (b.longitude - p.longitude) * kx;
  const by = (b.latitude - p.latitude) * ky;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-6) {
    return { distanceMeters: Math.hypot(ax, ay), fraction: 0 };
  }
  const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lenSq));
  const px = ax + t * dx;
  const py = ay + t * dy;
  return { distanceMeters: Math.hypot(px, py), fraction: t };
}

function buildFallbackStepsFromGeometry(coords: LatLngPoint[]): NavigationStep[] {
  if (coords.length < 2) return [];
  const start = coords[0];
  const end = coords[coords.length - 1];
  const total = haversineDistanceMeters(start, end);
  return [
    {
      instruction: 'Follow the highlighted road route',
      maneuverType: 'depart',
      maneuverModifier: 'straight',
      streetName: null,
      distanceMeters: total,
      durationSeconds: Math.max(10, total / 8.5),
      startLat: start.latitude,
      startLng: start.longitude,
      endLat: end.latitude,
      endLng: end.longitude,
    },
    {
      instruction: 'Arrive at destination',
      maneuverType: 'arrive',
      maneuverModifier: null,
      streetName: null,
      distanceMeters: 0,
      durationSeconds: 0,
      startLat: end.latitude,
      startLng: end.longitude,
      endLat: end.latitude,
      endLng: end.longitude,
    },
  ];
}

function lowerCaseLeadingAction(instruction: string): string {
  const trimmed = instruction.trim();
  if (!trimmed) return 'continue ahead';
  return trimmed.charAt(0).toLowerCase() + trimmed.slice(1);
}

export function formatHeadlineInstruction(
  step: NavigationStep | null,
  distanceMeters: number,
  arrived: boolean
): string {
  if (arrived) {
    return 'You have arrived at your destination';
  }
  if (!step) {
    return 'Follow highlighted route';
  }
  const clean = step.instruction.trim();
  if (step.maneuverType.toLowerCase() === 'arrive' && distanceMeters <= 25) {
    return clean;
  }
  if (distanceMeters <= 25) {
    return clean;
  }
  return `In ${formatNavDistance(distanceMeters)}, ${lowerCaseLeadingAction(clean)}`;
}

export function shouldTriggerOffRouteRecalculation(params: {
  distanceFromRouteMeters: number;
  accuracyMeters: number | null | undefined;
  consecutiveOffRouteCount: number;
  lastRecalculatedAt: number;
  nowMs?: number;
}): { nextConsecutiveCount: number; shouldRecalculate: boolean } {
  const nowMs = params.nowMs ?? Date.now();
  const poorAccuracy =
    typeof params.accuracyMeters === 'number' &&
    params.accuracyMeters > MAX_ACCURACY_FOR_REROUTE_METERS;

  if (poorAccuracy || params.distanceFromRouteMeters <= OFF_ROUTE_THRESHOLD_METERS) {
    return {
      nextConsecutiveCount: 0,
      shouldRecalculate: false,
    };
  }

  const nextCount = params.consecutiveOffRouteCount + 1;
  const cooledDown = nowMs - params.lastRecalculatedAt >= REROUTE_COOLDOWN_MS;
  const shouldRecalc = nextCount >= REQUIRED_CONSECUTIVE_OFF_ROUTE && cooledDown;
  return {
    nextConsecutiveCount: shouldRecalc ? 0 : nextCount,
    shouldRecalculate: shouldRecalc,
  };
}

export function evaluateNavigationProgress(
  input: NavigationProgressInput
): ActiveNavigationState {
  const {
    userLat,
    userLng,
    userHeading,
    userSpeedMps,
    gpsAccuracyMeters,
    previousHeadingDegrees,
    routeCoordinates,
    totalDistanceMeters,
    totalDurationSeconds,
    steps,
    previousStepIndex = 0,
  } = input;

  const userPoint: LatLngPoint = { latitude: userLat, longitude: userLng };
  const destPoint =
    routeCoordinates.length > 0
      ? routeCoordinates[routeCoordinates.length - 1]
      : userPoint;
  const directDistToDest = haversineDistanceMeters(userPoint, destPoint);

  let bestSegIdx = 0;
  let bestFraction = 0;
  let minRouteDist = Infinity;

  if (routeCoordinates.length >= 2) {
    for (let i = 0; i < routeCoordinates.length - 1; i += 1) {
      const seg = pointToSegmentDistanceMeters(
        userPoint,
        routeCoordinates[i],
        routeCoordinates[i + 1]
      );
      if (seg.distanceMeters < minRouteDist) {
        minRouteDist = seg.distanceMeters;
        bestSegIdx = i;
        bestFraction = seg.fraction;
      }
    }
  } else {
    minRouteDist = directDistToDest;
  }

  let remainingAlongRoute = 0;
  if (routeCoordinates.length >= 2) {
    const a = routeCoordinates[bestSegIdx];
    const b = routeCoordinates[bestSegIdx + 1];
    remainingAlongRoute += haversineDistanceMeters(a, b) * (1 - bestFraction);
    for (let i = bestSegIdx + 1; i < routeCoordinates.length - 1; i += 1) {
      remainingAlongRoute += haversineDistanceMeters(
        routeCoordinates[i],
        routeCoordinates[i + 1]
      );
    }
  } else {
    remainingAlongRoute = directDistToDest;
  }

  const normalizedRemainingDistance = Math.max(0, remainingAlongRoute);
  const ratio =
    totalDistanceMeters > 1
      ? Math.min(1, normalizedRemainingDistance / totalDistanceMeters)
      : 0;
  const remainingDurationSeconds = Math.max(0, totalDurationSeconds * ratio);
  const arrived =
    directDistToDest <= ARRIVAL_THRESHOLD_METERS &&
    normalizedRemainingDistance <= 60;

  const effectiveSteps =
    steps && steps.length > 0
      ? steps
      : buildFallbackStepsFromGeometry(routeCoordinates);

  let activeStepIdx = Math.max(
    0,
    Math.min(previousStepIndex, Math.max(0, effectiveSteps.length - 1))
  );

  if (arrived && effectiveSteps.length > 0) {
    activeStepIdx = effectiveSteps.length - 1;
  } else if (effectiveSteps.length > 1) {
    // Advance past completed steps whose end point is closer/behind current remaining distance
    let cumulativeEndDistFromDest = totalDistanceMeters;
    for (let idx = 0; idx < effectiveSteps.length - 1; idx += 1) {
      cumulativeEndDistFromDest = Math.max(
        0,
        cumulativeEndDistFromDest - effectiveSteps[idx].distanceMeters
      );
      if (idx < activeStepIdx) continue;
      const stepEndDist = haversineDistanceMeters(userPoint, {
        latitude: effectiveSteps[idx].endLat,
        longitude: effectiveSteps[idx].endLng,
      });
      if (
        stepEndDist <= 22 ||
        normalizedRemainingDistance < cumulativeEndDistFromDest - 15
      ) {
        activeStepIdx = Math.min(effectiveSteps.length - 1, idx + 1);
      } else {
        break;
      }
    }
  }

  const currentLeg = effectiveSteps[activeStepIdx] ?? null;
  const usesOsrmUpcomingTurn =
    effectiveSteps.length >= 2 &&
    effectiveSteps[0].maneuverType.toLowerCase() === 'depart' &&
    activeStepIdx < effectiveSteps.length - 1;

  const displayedStep = usesOsrmUpcomingTurn
    ? effectiveSteps[activeStepIdx + 1]
    : currentLeg;
  const nextStep = usesOsrmUpcomingTurn
    ? activeStepIdx + 2 < effectiveSteps.length
      ? effectiveSteps[activeStepIdx + 2]
      : null
    : activeStepIdx + 1 < effectiveSteps.length
    ? effectiveSteps[activeStepIdx + 1]
    : null;

  const distanceToManeuver = displayedStep
    ? displayedStep.maneuverType.toLowerCase() === 'arrive'
      ? normalizedRemainingDistance
      : usesOsrmUpcomingTurn
      ? Math.max(
          0,
          haversineDistanceMeters(userPoint, {
            latitude: displayedStep.startLat,
            longitude: displayedStep.startLng,
          })
        )
      : Math.max(
          0,
          haversineDistanceMeters(userPoint, {
            latitude: displayedStep.endLat,
            longitude: displayedStep.endLng,
          })
        )
    : normalizedRemainingDistance;

  const iconKind = arrived
    ? 'arrive'
    : resolveManeuverIcon(displayedStep?.maneuverType, displayedStep?.maneuverModifier);

  const headlineInstruction = formatHeadlineInstruction(
    displayedStep,
    distanceToManeuver,
    arrived
  );

  const secondaryDetail = arrived
    ? 'You reached the shared meetup point'
    : displayedStep?.streetName?.trim()
    ? displayedStep.streetName.trim()
    : nextStep
    ? `Then: ${nextStep.instruction}`
    : null;

  const hasSpeed = typeof userSpeedMps === 'number' && Number.isFinite(userSpeedMps);
  const accuracyAcceptable =
    gpsAccuracyMeters == null ||
    !Number.isFinite(gpsAccuracyMeters) ||
    gpsAccuracyMeters <= 35;
  const canTrustGpsHeading =
    typeof userHeading === 'number' &&
    Number.isFinite(userHeading) &&
    userHeading >= 0 &&
    accuracyAcceptable &&
    (!hasSpeed || userSpeedMps >= 1.2);

  const routeBearingAhead = computeLookAheadRouteBearing(
    routeCoordinates,
    bestSegIdx,
    bestFraction,
    36
  );
  const rawHeading = canTrustGpsHeading ? userHeading! : routeBearingAhead;
  const estimatedHeadingDegrees = smoothHeadingDegrees(
    previousHeadingDegrees,
    rawHeading,
    0.38
  );

  return {
    activeStepIndex: activeStepIdx,
    currentStep: displayedStep,
    nextStep,
    iconKind,
    headlineInstruction,
    secondaryDetail,
    distanceToManeuverMeters: distanceToManeuver,
    remainingDistanceMeters: normalizedRemainingDistance,
    remainingDurationSeconds,
    distanceFromRouteMeters: minRouteDist,
    arrived,
    isOffRouteCandidate: minRouteDist > OFF_ROUTE_THRESHOLD_METERS,
    estimatedHeadingDegrees,
  };
}
