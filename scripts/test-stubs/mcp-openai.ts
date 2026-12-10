// Stub de lib/openai.ts para las pruebas del MCP: no llama a OpenAI.
// Guarda lo que se le pide y devuelve un vector fijo y la respuesta que fije la prueba.
export type ChatMessage = { role: "system" | "user" | "assistant" | "tool"; content: string | null };
export type ToolDefinition = { type: "function"; function: { name: string; description: string; parameters: Record<string, unknown> } };

export const chatCalls: { model: string; messages: ChatMessage[] }[] = [];
export const embeddingCalls: { input: string; model: string }[] = [];
let reply: string | null = "Respuesta de prueba";

export function setReply(content: string | null): void {
  reply = content;
}

export function reset(): void {
  chatCalls.length = 0;
  embeddingCalls.length = 0;
  reply = "Respuesta de prueba";
}

export async function chatCompletion(model: string, messages: ChatMessage[]): Promise<ChatMessage> {
  chatCalls.push({ model, messages });
  return { role: "assistant", content: reply };
}

export async function createEmbedding(input: string, model: string): Promise<number[]> {
  embeddingCalls.push({ input, model });
  return [0.1, 0.2, 0.3];
}
