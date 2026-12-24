import { z } from 'zod';
import type {
  AddressUpdateRequest,
  OptOutRequest,
  PaymentModeRequest,
  ReattemptRequest,
  ReattemptSlot,
  RtoRequest,
} from '../tms/types';

export const SUPPORTED_LANGUAGES = ['en', 'hi', 'hinglish', 'ta'] as const;
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

export const WORKFLOW_STATES = [
  'initiated',
  'awaiting_customer',
  'collecting_details',
  'awaiting_confirmation',
  'executing_action',
  'human_takeover',
  'resolved',
  'escalated',
  'opted_out',
  'closed',
] as const;
export type WorkflowState = (typeof WORKFLOW_STATES)[number];

export const HIGH_LEVEL_CONVERSATION_STATUSES = [
  'active',
  'awaiting_confirmation',
  'human_takeover',
  'resolved',
  'opted_out',
  'escalated',
  'closed',
] as const;
export type HighLevelConversationStatus = (typeof HIGH_LEVEL_CONVERSATION_STATUSES)[number];

export const CUSTOMER_INTENTS = [
  'reattempt_scheduling',
  'address_correction',
  'landmark_update',
  'cod_to_prepaid',
  'delivery_refusal',
  'order_not_recognized',
  'rto_confirmation',
  'opt_out',
  'abusive',
  'off_topic',
  'refund_or_discount',
  'confirmation',
  'rejection',
  'human_assistance',
  'unclear',
] as const;
export type CustomerIntent = (typeof CUSTOMER_INTENTS)[number];

export const extractedDetailsSchema = z.object({
  dayOffset: z.number().int().min(-7).max(30).nullable().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  slot: z.enum(['morning', 'afternoon', 'evening']).nullable().optional(),
  line1: z.string().nullable().optional(),
  landmark: z.string().nullable().optional(),
  city: z.string().nullable().optional(),
  pincode: z.string().nullable().optional(),
  rtoReason: z.string().nullable().optional(),
});

export type ExtractedDetails = z.infer<typeof extractedDetailsSchema>;

export const llmAgentDecisionSchema = z.object({
  language: z.enum(SUPPORTED_LANGUAGES),
  intent: z.enum(CUSTOMER_INTENTS),
  confidence: z.number().min(0).max(1),
  extracted: extractedDetailsSchema.default({}),
  reply: z.string().min(1).max(600),
});

export type LlmAgentDecision = z.infer<typeof llmAgentDecisionSchema>;

export type PendingActionType =
  | 'reattempt'
  | 'address_update'
  | 'payment_mode'
  | 'rto'
  | 'opt_out';

export interface PendingConfirmation {
  actionType: PendingActionType;
  summary: string;
  payload: ReattemptRequest | AddressUpdateRequest | PaymentModeRequest | RtoRequest | OptOutRequest;
  boundAt: string;
}

export interface DraftDetails {
  date?: string;
  dayOffset?: number;
  slot?: ReattemptSlot;
  line1?: string;
  landmark?: string;
  city?: string;
  pincode?: string;
  rtoReason?: string;
}

export interface ConversationStateData {
  language: SupportedLanguage;
  turnCount: number;
  refusalClarified?: boolean;
  reminderCount: number;
  optOutAckSent?: boolean;
  draft: DraftDetails;
  pendingConfirmation: PendingConfirmation | null;
  lastIntent?: CustomerIntent;
  lastPaymentLink?: string | null;
}

export function mapWorkflowStateToStatus(state: WorkflowState): HighLevelConversationStatus {
  switch (state) {
    case 'awaiting_confirmation':
      return 'awaiting_confirmation';
    case 'human_takeover':
      return 'human_takeover';
    case 'resolved':
      return 'resolved';
    case 'opted_out':
      return 'opted_out';
    case 'escalated':
      return 'escalated';
    case 'closed':
      return 'closed';
    default:
      return 'active';
  }
}

export interface OutgoingMessage {
  text: string;
}

export interface TurnResponse {
  conversation_id: string;
  workflow_state: WorkflowState;
  language: SupportedLanguage;
  messages: OutgoingMessage[];
}
