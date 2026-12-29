/**
 * OpenAI model ids from env so inspection/chat/whisper can be changed without code edits.
 * Empty env values fail clearly instead of calling an invalid blank model name.
 */

import OpenAI from "openai";
import { BillingError } from "./billing/billingErrors";

function readModel(envName: string, fallback: string): string {
  const raw = process.env[envName];
  if (raw === undefined || raw === null) return fallback;
  const value = String(raw).trim();
  if (!value) {
    throw new Error(
      `${envName} is set but empty. Set a valid model id (e.g. gpt-6-luna) or remove the variable to use the default (${fallback}).`,
    );
  }
  return value;
}

/** GPT-5/6 chat models reject GPT-4-era token and sampling params unless reasoning is off. */
export function isGpt5Or6Model(model: string): boolean {
  return /^(gpt-5|gpt-6(\.|-|$))/i.test(String(model || "").trim());
}

/** Some GPT-6 variants reject reasoning effort `none`; use the lowest supported value instead. */
export function defaultReasoningEffort(model: string): string | null {
  const id = String(model || "").trim().toLowerCase();
  if (!isGpt5Or6Model(id)) return null;
  if (
    id.startsWith("gpt-6.3") ||
    id.startsWith("gpt-6.2") ||
    id === "gpt-6.1-sol" ||
    id.startsWith("gpt-6.1-sol-")
  ) {
    return "low";
  }
  return "none";
}

export function isLegacyWhisperModel(model: string): boolean {
  return /^whisper-1$/i.test(String(model || "").trim());
}

export function isLegacyDalleModel(model: string): boolean {
  return /^dall-e-/i.test(String(model || "").trim());
}

type ChatCompatParams = {
  model?: string;
  max_tokens?: number;
  max_completion_tokens?: number;
  temperature?: number;
  reasoning_effort?: string;
  [key: string]: unknown;
};

/** Adapt Chat Completions params for GPT-5/6 without changing older-model requests. */
export function withChatModelCompat<T extends ChatCompatParams>(params: T): T {
  const model = String(params.model || "");
  if (!isGpt5Or6Model(model)) return params;

  const next: ChatCompatParams = { ...params };
  if (next.max_tokens != null && next.max_completion_tokens == null) {
    next.max_completion_tokens = next.max_tokens;
  }
  delete next.max_tokens;
  if (next.reasoning_effort == null) {
    next.reasoning_effort = defaultReasoningEffort(model) || undefined;
  }
  if (next.reasoning_effort && next.reasoning_effort !== "none") {
    delete next.temperature;
  }
  return next as T;
}

type ResponsesCompatParams = {
  model?: string;
  temperature?: number;
  reasoning?: { effort?: string; [key: string]: unknown };
  [key: string]: unknown;
};

/** Adapt Responses API params for GPT-5/6 so short token budgets still return text. */
export function withResponsesModelCompat<T extends ResponsesCompatParams>(params: T): T {
  const model = String(params.model || "");
  const effort = defaultReasoningEffort(model);
  if (!effort) return params;

  const next: ResponsesCompatParams = { ...params };
  if (!next.reasoning) {
    next.reasoning = { effort };
  } else if (next.reasoning.effort == null) {
    next.reasoning = { ...next.reasoning, effort };
  }
  if (next.reasoning?.effort && next.reasoning.effort !== "none") {
    delete next.temperature;
  }
  return next as T;
}

type OpenAICompatClient = {
  chat: { completions: { create: (...args: any[]) => any } };
  responses?: { create: (...args: any[]) => any };
  images?: { generate: (...args: any[]) => any };
  audio?: { transcriptions: { create: (...args: any[]) => any } };
};

/** How long one AI request may take before it is cancelled. */
export const AI_TIMEOUT_MS = { chat: 30_000, work: 90_000, image: 120_000 };
/** Used only where a request names no limit of its own. */
export const AI_DEFAULT_MAX_OUTPUT_TOKENS = 8_000;
/** The library's own default: a client still on it has not chosen a time limit. */
const LIBRARY_TIMEOUT_MS = 600_000;

export class AiTimeoutError extends BillingError {
  constructor() {
    super(504, "The AI took too long to answer. Please try again.", "AI_TIMEOUT");
  }
}

/** A short text answer, as in the chat assistants: no pictures and a small reply. */
function isChatAnswer(params: ChatCompatParams): boolean {
  const cap = Number(params.max_completion_tokens ?? params.max_tokens);
  const messages = Array.isArray(params.messages) ? (params.messages as any[]) : [];
  return cap > 0 && cap <= 600 && messages.every((message) => typeof message?.content === "string");
}

/**
 * One try per request, cancelled at the time limit: the library would otherwise wait ten minutes and
 * quietly try twice more, each try paid for but counted once. A caller's own choices win.
 */
function requestOptions(client: { timeout?: number }, fallbackMs: number, options?: any) {
  const chosen = client.timeout && client.timeout !== LIBRARY_TIMEOUT_MS ? client.timeout : fallbackMs;
  return { timeout: chosen, maxRetries: 0, ...(options || {}) };
}

const timedOut = (error: any) => error instanceof OpenAI.APIConnectionTimeoutError;
/** The provider was busy or unreachable for a moment: worth one more try. */
const passingFault = (error: any) =>
  !timedOut(error) &&
  (error instanceof OpenAI.APIConnectionError || error?.status === 429 || Number(error?.status) >= 500);

/**
 * Sends one counted request. A passing fault gets a single second try, counted like any other;
 * running out of time gets none, so nothing is paid for twice.
 */
async function send<T>(weight: number | undefined, request: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    await countRequest(weight);
    try {
      return await request();
    } catch (error: any) {
      if (timedOut(error)) throw new AiTimeoutError();
      if (attempt > 1 || !passingFault(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
  }
}

/** One generated picture costs about as much as ten ordinary requests. */
const IMAGE_WEIGHT = 10;

/** Loaded on first use so reading a model name never needs the database. */
async function countRequest(weight?: number) {
  const { countAiRequest } = await import("./billing/aiLimits");
  await countAiRequest(weight);
}

/**
 * Every AI client must go through here. It counts each request against the daily limits, which stop
 * it before any cost is made, and adapts older parameters so GPT-6 replacements keep working.
 */
export function wrapOpenAIClient<T extends OpenAICompatClient>(client: T): T {
  const chatCreate = client.chat.completions.create.bind(client.chat.completions);
  client.chat.completions.create = async (params: any, options?: any) => {
    const sent = { ...(params || {}) };
    if (sent.max_tokens == null && sent.max_completion_tokens == null) {
      sent.max_completion_tokens = AI_DEFAULT_MAX_OUTPUT_TOKENS;
    }
    const limit = isChatAnswer(sent) ? AI_TIMEOUT_MS.chat : AI_TIMEOUT_MS.work;
    return send(undefined, () => chatCreate(withChatModelCompat(sent), requestOptions(client as any, limit, options)));
  };

  if (client.responses?.create) {
    const responsesCreate = client.responses.create.bind(client.responses);
    client.responses.create = async (params: any, options?: any) => {
      const sent = { max_output_tokens: AI_DEFAULT_MAX_OUTPUT_TOKENS, ...(params || {}) };
      return send(undefined, () =>
        responsesCreate(withResponsesModelCompat(sent), requestOptions(client as any, AI_TIMEOUT_MS.work, options)),
      );
    };
  }

  if (client.images?.generate) {
    const generate = client.images.generate.bind(client.images);
    client.images.generate = async (params: any, options?: any) => {
      return send(IMAGE_WEIGHT, () => generate(params, requestOptions(client as any, AI_TIMEOUT_MS.image, options)));
    };
  }

  if (client.audio?.transcriptions?.create) {
    const transcribe = client.audio.transcriptions.create.bind(client.audio.transcriptions);
    client.audio.transcriptions.create = async (params: any, options?: any) => {
      return send(undefined, () => transcribe(params, requestOptions(client as any, AI_TIMEOUT_MS.work, options)));
    };
  }

  return client;
}

/** Vision / inspection write-up / photo analyse. Override with AI_INSPECTION_MODEL. */
export function getInspectionModel(): string {
  return readModel("AI_INSPECTION_MODEL", "gpt-6.1-terra");
}

/**
 * Floor-plan room/dimension vision. Defaults to gpt-6.1-terra.
 * Override with AI_FLOOR_PLAN_MODEL.
 */
export function getFloorPlanModel(): string {
  return readModel("AI_FLOOR_PLAN_MODEL", "gpt-6.1-terra");
}

/** Chat, Ivy, maintenance analyse, certificates, comparison notes. Override with AI_CHAT_MODEL. */
export function getChatModel(): string {
  return readModel("AI_CHAT_MODEL", "gpt-6-luna");
}

/** Lightweight chat titles etc. Override with AI_CHAT_MINI_MODEL. */
export function getChatMiniModel(): string {
  return readModel("AI_CHAT_MINI_MODEL", "gpt-6-luna");
}

/** Speech-to-text. Override with AI_WHISPER_MODEL. */
export function getWhisperModel(): string {
  return readModel("AI_WHISPER_MODEL", "gpt-transcribe");
}

/** Image generation e.g. community banners. Override with AI_IMAGE_MODEL. */
export function getImageModel(): string {
  return readModel("AI_IMAGE_MODEL", "gpt-image-2.6-sunburst");
}

export function getHmoExtractionModel(): string {
  return readModel("HMO_EXTRACTION_MODEL", getChatModel());
}

export function getHmoVisionModel(): string {
  return readModel("HMO_VISION_MODEL", getHmoExtractionModel());
}
