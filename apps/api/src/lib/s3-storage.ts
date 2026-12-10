import { createHash, createHmac } from "node:crypto";
import { ApiHttpError } from "./errors.js";

export interface S3StorageConfig {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  fetchImpl?: typeof fetch;
}

function sha256HexBuf(data: Buffer | string): string {
  return createHash("sha256").update(data).digest("hex");
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return createHmac("sha256", key).update(data).digest();
}

function encodeS3Path(key: string): string {
  return key
    .split("/")
    .filter((segment) => segment.length > 0)
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

function formatAmzDate(now: Date): { amzDate: string; dateStamp: string } {
  const iso = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
}

export function buildSigV4Headers(params: {
  method: "GET" | "PUT" | "DELETE";
  url: URL;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  payload: Buffer;
  contentType?: string;
  now?: Date;
}): Record<string, string> {
  const { amzDate, dateStamp } = formatAmzDate(params.now ?? new Date());
  const payloadHash = sha256HexBuf(params.payload);

  const canonicalHeadersList: Array<[string, string]> = [
    ["host", params.url.host],
    ["x-amz-content-sha256", payloadHash],
    ["x-amz-date", amzDate],
  ];
  if (params.contentType) {
    canonicalHeadersList.push(["content-type", params.contentType]);
  }
  canonicalHeadersList.sort((a, b) => a[0].localeCompare(b[0]));

  const canonicalHeaders = canonicalHeadersList.map(([k, v]) => `${k}:${v}\n`).join("");
  const signedHeaders = canonicalHeadersList.map(([k]) => k).join(";");

  const canonicalRequest = [
    params.method,
    params.url.pathname,
    params.url.search ? params.url.search.slice(1) : "",
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const credentialScope = `${dateStamp}/${params.region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256HexBuf(canonicalRequest),
  ].join("\n");

  const kDate = hmacSha256(`AWS4${params.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, params.region);
  const kService = hmacSha256(kRegion, "s3");
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = createHmac("sha256", kSigning).update(stringToSign).digest("hex");

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return {
    Authorization: authorization,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
    ...(params.contentType ? { "content-type": params.contentType } : {}),
  };
}

export class S3CompatibleObjectStore {
  private readonly baseUrl: URL;
  private readonly region: string;
  private readonly bucket: string;
  private readonly accessKeyId: string;
  private readonly secretAccessKey: string;
  private readonly fetchImpl: typeof fetch;

  constructor(config: S3StorageConfig) {
    this.baseUrl = new URL(config.endpoint.replace(/\/+$/, ""));
    this.region = config.region || "auto";
    this.bucket = config.bucket;
    this.accessKeyId = config.accessKeyId;
    this.secretAccessKey = config.secretAccessKey;
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  private buildObjectUrl(storageKey: string): URL {
    const cleanKey = encodeS3Path(storageKey);
    if (!cleanKey || storageKey.includes("..")) {
      throw new ApiHttpError(400, "INVALID_STORAGE_KEY", "Invalid object storage key");
    }
    const basePath = this.baseUrl.pathname.replace(/\/+$/, "");
    const url = new URL(this.baseUrl.toString());
    url.pathname = `${basePath}/${encodeURIComponent(this.bucket)}/${cleanKey}`;
    return url;
  }

  async putObject(storageKey: string, body: Buffer, contentType: string): Promise<void> {
    const url = this.buildObjectUrl(storageKey);
    const headers = buildSigV4Headers({
      method: "PUT",
      url,
      region: this.region,
      accessKeyId: this.accessKeyId,
      secretAccessKey: this.secretAccessKey,
      payload: body,
      contentType,
    });
    const res = await this.fetchImpl(url, {
      method: "PUT",
      headers,
      body: new Uint8Array(body),
    });
    if (!res.ok) {
      throw new ApiHttpError(
        502,
        "OBJECT_STORAGE_WRITE_FAILED",
        `Object storage write failed with status ${res.status}`,
      );
    }
  }

  async getObject(storageKey: string): Promise<Buffer> {
    const url = this.buildObjectUrl(storageKey);
    const headers = buildSigV4Headers({
      method: "GET",
      url,
      region: this.region,
      accessKeyId: this.accessKeyId,
      secretAccessKey: this.secretAccessKey,
      payload: Buffer.alloc(0),
    });
    const res = await this.fetchImpl(url, {
      method: "GET",
      headers,
    });
    if (res.status === 404) {
      throw new ApiHttpError(404, "CV_FILE_NOT_FOUND", "Stored CV file was not found");
    }
    if (!res.ok) {
      throw new ApiHttpError(
        502,
        "OBJECT_STORAGE_READ_FAILED",
        `Object storage read failed with status ${res.status}`,
      );
    }
    const arr = await res.arrayBuffer();
    return Buffer.from(arr);
  }

  async deleteObjectQuietly(storageKey: string): Promise<void> {
    try {
      const url = this.buildObjectUrl(storageKey);
      const headers = buildSigV4Headers({
        method: "DELETE",
        url,
        region: this.region,
        accessKeyId: this.accessKeyId,
        secretAccessKey: this.secretAccessKey,
        payload: Buffer.alloc(0),
      });
      await this.fetchImpl(url, { method: "DELETE", headers });
    } catch {
      // Ignore deletion errors during NDPA cleanup
    }
  }
}
