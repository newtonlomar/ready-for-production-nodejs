import type { ApiError } from '@rfp-park/shared';
import type { Response } from 'express';

/** The one error envelope every route uses: `{ error: { code, message, details? } }`. */
export function sendError(response: Response, status: number, error: ApiError['error']): void {
  response.status(status).json({ error } satisfies ApiError);
}
