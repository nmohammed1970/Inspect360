/**
 * OpenAI model ids from env so inspection/chat/whisper can be changed without code edits.
 * Empty env values fail clearly instead of calling an invalid blank model name.
 */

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
};

/** Patch Chat Completions and Responses so GPT-6 replacements keep working. */
export function wrapOpenAIClient<T extends OpenAICompatClient>(client: T): T {
  const chatCreate = client.chat.completions.create.bind(client.chat.completions);
  client.chat.completions.create = (params: any, options?: any) =>
    chatCreate(withChatModelCompat(params || {}), options);

  if (client.responses?.create) {
    const responsesCreate = client.responses.create.bind(client.responses);
    client.responses.create = (params: any, options?: any) =>
      responsesCreate(withResponsesModelCompat(params || {}), options);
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
