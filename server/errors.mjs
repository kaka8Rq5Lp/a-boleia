/** Error type with an HTTP status code and optional machine-readable code. */
export class AppError extends Error {
  constructor(status, message, code = undefined) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
  }
}

export const badRequest = (message, code = "bad_request") => new AppError(400, message, code);
export const unauthorized = (message = "Sessão inválida ou expirada. Inicia sessão novamente.", code = "unauthorized") =>
  new AppError(401, message, code);
export const forbidden = (message, code = "forbidden") => new AppError(403, message, code);
export const notFound = (message = "Recurso não encontrado.", code = "not_found") => new AppError(404, message, code);
export const conflict = (message, code = "conflict") => new AppError(409, message, code);
export const unprocessable = (message, code = "unprocessable") => new AppError(422, message, code);
export const tooManyRequests = (message, code = "rate_limited") => new AppError(429, message, code);
export const upstreamError = (message, code = "upstream_error") => new AppError(502, message, code);
export const payloadTooLarge = (message = "Pedido demasiado grande.", code = "payload_too_large") =>
  new AppError(413, message, code);
