import type { IncomingMessage, ServerResponse } from 'node:http';

export function extractSessionToken(req: IncomingMessage): string | null;

export function authenticateRequest(
  sql: any,
  req: IncomingMessage
): Promise<{ id: string; email: string; name: string } | null>;

export function handleApiRequest(
  req: IncomingMessage,
  res: ServerResponse,
  dbUrl: string,
  branch?: string
): Promise<boolean>;
