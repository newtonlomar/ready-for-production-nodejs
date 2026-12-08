import {
  apiErrorSchema,
  gateResponseSchema,
  ticketRequestSchema,
  ticketResponseSchema,
} from '@rfp-park/shared';
import { z } from 'zod';

type JsonSchema = Record<string, unknown>;

function toSchema(schema: z.ZodType, io: 'input' | 'output'): JsonSchema {
  const { $schema, ...rest } = z.toJSONSchema(schema, { io }) as JsonSchema;
  void $schema;
  return rest;
}

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const json = (name: string) => ({ 'application/json': { schema: ref(name) } });
const errorResponse = (description: string) => ({ description, content: json('ApiError') });

/** OpenAPI 3.1 document generated from the shared zod contract (JSON Schema 2020-12 is native to 3.1). */
export function buildOpenApiDocument(): JsonSchema {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Ready for Production Park API',
      version: '1.0.0',
      description: 'Contract for the park attractions. Schemas come from @rfp-park/shared.',
    },
    paths: {
      '/health': {
        get: {
          summary: 'Liveness probe',
          responses: {
            '200': {
              description: 'The process is alive',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: { status: { const: 'ok' } },
                    required: ['status'],
                  },
                },
              },
            },
          },
        },
      },
      '/api/v1/gate': {
        get: {
          summary: 'Main Gate: protocol, TLS and the security headers this API sends',
          responses: { '200': { description: 'Gate report', content: json('GateResponse') } },
        },
      },
      '/api/v1/tickets': {
        post: {
          summary: 'Ticket Booth: issue a ticket',
          requestBody: { required: true, content: json('TicketRequest') },
          responses: {
            '201': { description: 'Ticket issued', content: json('TicketResponse') },
            '400': errorResponse('Validation failed'),
            '413': errorResponse('Body larger than 16 KB'),
          },
        },
      },
    },
    components: {
      schemas: {
        ApiError: toSchema(apiErrorSchema, 'output'),
        GateResponse: toSchema(gateResponseSchema, 'output'),
        TicketRequest: toSchema(ticketRequestSchema, 'input'),
        TicketResponse: toSchema(ticketResponseSchema, 'output'),
      },
    },
  };
}
