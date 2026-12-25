import { ORDER_STAGE_OFFSETS_SECONDS, type OrderStatus } from "@twiggy/shared";

export interface OrderSchedule {
  placedAt: Date;
  acceptedAt: Date;
  preparingAt: Date;
  outForDeliveryAt: Date;
  deliveredAt: Date;
  demoSpeed: number;
}

export function buildOrderSchedule(
  placedAt: Date = new Date(),
  demoSpeed = 1
): OrderSchedule {
  const safeSpeed = Number.isFinite(demoSpeed) && demoSpeed > 0 ? demoSpeed : 1;
  const offsetMs = (seconds: number) => Math.round((seconds * 1000) / safeSpeed);

  return {
    placedAt,
    acceptedAt: new Date(placedAt.getTime() + offsetMs(ORDER_STAGE_OFFSETS_SECONDS.ACCEPTED)),
    preparingAt: new Date(placedAt.getTime() + offsetMs(ORDER_STAGE_OFFSETS_SECONDS.PREPARING)),
    outForDeliveryAt: new Date(
      placedAt.getTime() + offsetMs(ORDER_STAGE_OFFSETS_SECONDS.OUT_FOR_DELIVERY)
    ),
    deliveredAt: new Date(placedAt.getTime() + offsetMs(ORDER_STAGE_OFFSETS_SECONDS.DELIVERED)),
    demoSpeed: safeSpeed
  };
}

/**
 * Derives order status strictly from persisted timestamps and the current clock.
 * Restarts never lose order progress.
 */
export function deriveOrderStatus(
  order: {
    placedAt: Date;
    acceptedAt: Date;
    preparingAt: Date;
    outForDeliveryAt: Date;
    deliveredAt: Date;
    cancelledAt: Date | null;
  },
  now: Date = new Date()
): OrderStatus {
  if (order.cancelledAt) return "CANCELLED";
  const t = now.getTime();
  if (t >= order.deliveredAt.getTime()) return "DELIVERED";
  if (t >= order.outForDeliveryAt.getTime()) return "OUT_FOR_DELIVERY";
  if (t >= order.preparingAt.getTime()) return "PREPARING";
  if (t >= order.acceptedAt.getTime()) return "ACCEPTED";
  return "PLACED";
}

/**
 * Orders may only be cancelled BEFORE PREPARING (i.e. PLACED or ACCEPTED).
 */
export function canCancelOrder(
  order: {
    placedAt: Date;
    acceptedAt: Date;
    preparingAt: Date;
    outForDeliveryAt: Date;
    deliveredAt: Date;
    cancelledAt: Date | null;
  },
  now: Date = new Date()
): boolean {
  const status = deriveOrderStatus(order, now);
  return status === "PLACED" || status === "ACCEPTED";
}
