import { FlutterwaveAdapter } from "./adapters/flutterwave.js";
import { PaystackAdapter } from "./adapters/paystack.js";
import { SandboxPaymentAdapter, type SandboxVerifyStatus } from "./adapters/sandbox.js";
import { PaymentConfigError } from "./errors.js";
import type { FetchLike, PaymentAdapterConfig, PaymentGatewayAdapter } from "./types.js";

export interface CreatePaymentAdapterOptions {
  checkoutBaseUrl?: string;
  defaultVerifyStatus?: SandboxVerifyStatus;
  paystackBaseUrl?: string;
  flutterwaveBaseUrl?: string;
  fetchImpl?: FetchLike;
}

export function createPaymentAdapter(
  config: PaymentAdapterConfig,
  options: CreatePaymentAdapterOptions = {},
): PaymentGatewayAdapter {
  const nodeEnv = config.NODE_ENV ?? "development";
  const provider = config.PAYMENT_PROVIDER ?? "sandbox";

  if (nodeEnv === "production" && provider === "sandbox") {
    throw new PaymentConfigError(
      "Sandbox payment provider cannot be used when NODE_ENV is production",
    );
  }

  switch (provider) {
    case "sandbox":
      return new SandboxPaymentAdapter({
        webhookSecret: config.SANDBOX_WEBHOOK_SECRET,
        checkoutBaseUrl: options.checkoutBaseUrl,
        defaultVerifyStatus: options.defaultVerifyStatus,
      });

    case "paystack": {
      if (!config.PAYSTACK_SECRET_KEY?.trim()) {
        throw new PaymentConfigError("PAYSTACK_SECRET_KEY is required when provider is paystack");
      }
      if (nodeEnv === "production" && !config.PAYSTACK_WEBHOOK_SECRET?.trim()) {
        throw new PaymentConfigError(
          "PAYSTACK_WEBHOOK_SECRET is required when provider is paystack in production",
        );
      }
      return new PaystackAdapter({
        secretKey: config.PAYSTACK_SECRET_KEY,
        webhookSecret: config.PAYSTACK_WEBHOOK_SECRET,
        baseUrl: options.paystackBaseUrl,
        fetchImpl: options.fetchImpl,
      });
    }

    case "flutterwave": {
      if (!config.FLUTTERWAVE_SECRET_KEY?.trim()) {
        throw new PaymentConfigError(
          "FLUTTERWAVE_SECRET_KEY is required when provider is flutterwave",
        );
      }
      if (!config.FLUTTERWAVE_WEBHOOK_HASH?.trim()) {
        throw new PaymentConfigError(
          "FLUTTERWAVE_WEBHOOK_HASH is required when provider is flutterwave",
        );
      }
      return new FlutterwaveAdapter({
        secretKey: config.FLUTTERWAVE_SECRET_KEY,
        webhookHash: config.FLUTTERWAVE_WEBHOOK_HASH,
        baseUrl: options.flutterwaveBaseUrl,
        fetchImpl: options.fetchImpl,
      });
    }

    default: {
      const exhaustiveCheck: never = provider;
      throw new PaymentConfigError(`Unsupported payment provider: ${String(exhaustiveCheck)}`);
    }
  }
}
