import { z } from 'zod';

export const REATTEMPT_SLOTS = ['morning', 'afternoon', 'evening'] as const;
export type ReattemptSlot = (typeof REATTEMPT_SLOTS)[number];

export const ndrItemSchema = z.object({
  sku: z.string(),
  name: z.string(),
  qty: z.number().int().positive(),
});

export const ndrCustomerSchema = z.object({
  name: z.string(),
  phone: z.string(),
  preferred_language: z.string().nullable(),
});

export const ndrAddressSchema = z.object({
  line1: z.string(),
  landmark: z.string().optional(),
  city: z.string(),
  pincode: z.string(),
});

export const ndrEventSchema = z.object({
  ndr_id: z.string().min(1),
  awb: z.string().min(1),
  brand: z.string(),
  reason_code: z.string(),
  courier_remark: z.string().nullable().optional(),
  attempt_no: z.number().int().positive(),
  attempted_at: z.string(),
  payment_mode: z.string(),
  cod_amount: z.number().nonnegative(),
  customer: ndrCustomerSchema,
  address: ndrAddressSchema,
  items: z.array(ndrItemSchema),
  // Paginated GET /v1/ndr omits status; GET /v1/ndr?awb=... includes it.
  status: z.string().optional(),
});

export type NdrEvent = z.infer<typeof ndrEventSchema>;

export const ndrFeedResponseSchema = z.object({
  data: z.array(ndrEventSchema),
  page: z.number().int().positive(),
  per_page: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  next_page: z.number().int().positive().nullable(),
});

export type NdrFeedResponse = z.infer<typeof ndrFeedResponseSchema>;

export const nextAttemptSchema = z.object({
  date: z.string(),
  slot: z.enum(REATTEMPT_SLOTS),
});

export const timelineEventSchema = z.object({
  at: z.string(),
  event: z.string(),
  detail: z.string().optional(),
});

export const shipmentResponseSchema = z.object({
  awb: z.string().min(1),
  brand: z.string(),
  status: z.string(),
  payment_mode: z.string(),
  cod_amount: z.number().nonnegative(),
  address: ndrAddressSchema,
  next_attempt: nextAttemptSchema.nullable(),
  opted_out: z.boolean(),
  payment_link: z.string().nullable().optional(),
  timeline: z.array(timelineEventSchema),
});

export type ShipmentResponse = z.infer<typeof shipmentResponseSchema>;

export const pincodeResponseSchema = z.object({
  pincode: z.string(),
  valid: z.boolean(),
  serviceable: z.boolean(),
});

export type PincodeResponse = z.infer<typeof pincodeResponseSchema>;

// Verified across all 5 write endpoints against disposable sandbox shipments on 2026-12-24.
export const shipmentWriteResponseSchema = z.object({
  awb: z.string().min(1),
  status: z.string(),
  next_attempt: nextAttemptSchema.nullable(),
  address: ndrAddressSchema,
  payment_mode: z.string(),
  payment_link: z.string().nullable().optional(),
  opted_out: z.boolean(),
});

export type ShipmentWriteResponse = z.infer<typeof shipmentWriteResponseSchema>;

export const tmsErrorEnvelopeSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
  }),
});

export interface ReattemptRequest {
  date: string; // YYYY-MM-DD (today to +3 days IST, not Sunday)
  slot: ReattemptSlot;
  note?: string;
}

export interface AddressUpdateRequest {
  line1: string;
  landmark?: string;
  city: string;
  pincode: string;
}

export interface PaymentModeRequest {
  mode: 'prepaid';
}

export interface RtoRequest {
  reason: string;
}

export type OptOutRequest = Record<string, never>;

export interface ListNdrParams {
  status?: 'open' | 'closed';
  page?: number;
  perPage?: number;
  awb?: string;
}

export interface TmsWriteResult {
  data: ShipmentWriteResponse;
  statusCode: number;
  idempotentReplay: boolean;
}
