import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { hasZodFastifySchemaValidationErrors } from "fastify-type-provider-zod";
import { DomainError } from "../lib/errors.js";

interface ErrorBody {
  code: string;
  message: string;
  details?: { path: string; message: string }[];
}

const GENERIC_CLIENT_ERROR: ErrorBody = { code: "BAD_REQUEST", message: "Requisição inválida." };

// Fixed messages: Fastify/Node error messages can echo parts of the request body.
const NATIVE_CLIENT_ERRORS: Record<number, ErrorBody> = {
  413: { code: "PAYLOAD_TOO_LARGE", message: "Corpo da requisição grande demais." },
  415: { code: "UNSUPPORTED_MEDIA_TYPE", message: "Tipo de conteúdo não suportado." },
};

const INTERNAL_ERROR: ErrorBody = {
  code: "INTERNAL_ERROR",
  message: "Erro interno do servidor. Tente novamente mais tarde.",
};

function clientStatusOf(error: Error): number | undefined {
  const status = (error as FastifyError).statusCode;
  return typeof status === "number" && status >= 400 && status < 500 ? status : undefined;
}

function validationBody(error: Error & { validation: { instancePath: string; keyword: string; message?: string }[] }): ErrorBody {
  const details = error.validation.map((issue) => ({
    path: issue.instancePath.replace(/^\//, "").replaceAll("/", "."),
    // zod's unrecognized_keys message echoes the received key names.
    message: issue.keyword === "unrecognized_keys" ? "Campo não reconhecido." : (issue.message ?? "Valor inválido."),
  }));
  return { code: "VALIDATION_ERROR", message: "Dados inválidos.", details };
}

function handleError(error: Error, request: FastifyRequest, reply: FastifyReply) {
  if (hasZodFastifySchemaValidationErrors(error)) {
    return reply.status(400).send(validationBody(error));
  }
  if (error instanceof DomainError) {
    return reply.status(error.statusCode).send({ code: error.code, message: error.message });
  }
  const status = clientStatusOf(error);
  if (status !== undefined) {
    return reply.status(status).send(NATIVE_CLIENT_ERRORS[status] ?? GENERIC_CLIENT_ERROR);
  }
  request.log.error({ err: error, event: "unhandled_error" }, "unhandled error");
  return reply.status(500).send(INTERNAL_ERROR);
}

// Errors raised before routing (e.g. FST_ERR_BAD_URL) skip the error handler and would echo the URL.
export function handleFrameworkError(_error: FastifyError, request: FastifyRequest, reply: FastifyReply) {
  return reply.header("x-request-id", request.id).status(400).send(GENERIC_CLIENT_ERROR);
}

export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler(handleError);
  app.setNotFoundHandler((_request, reply) =>
    reply.status(404).send({ code: "NOT_FOUND", message: "Recurso não encontrado." }),
  );
}
