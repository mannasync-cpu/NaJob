export class PaymentError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode: number, code: string) {
    super(message);
    this.name = new.target.name;
    this.statusCode = statusCode;
    this.code = code;
  }
}

export class PaymentValidationError extends PaymentError {
  constructor(message: string) {
    super(message, 400, "PAYMENT_VALIDATION_ERROR");
  }
}

export class WebhookSignatureError extends PaymentError {
  constructor(message = "Invalid webhook signature") {
    super(message, 401, "WEBHOOK_SIGNATURE_ERROR");
  }
}

export class PaymentForbiddenError extends PaymentError {
  constructor(message = "Forbidden payment operation") {
    super(message, 403, "PAYMENT_FORBIDDEN");
  }
}

export class PaymentNotFoundError extends PaymentError {
  constructor(message = "Payment resource not found") {
    super(message, 404, "PAYMENT_NOT_FOUND");
  }
}

export class PaymentConflictError extends PaymentError {
  constructor(message: string) {
    super(message, 409, "PAYMENT_CONFLICT");
  }
}

export class PaymentConfigError extends PaymentError {
  constructor(message: string) {
    super(message, 500, "PAYMENT_CONFIG_ERROR");
  }
}

export class PaymentGatewayError extends PaymentError {
  constructor(message: string) {
    super(message, 502, "PAYMENT_GATEWAY_ERROR");
  }
}
