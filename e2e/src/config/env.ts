import path from 'node:path';
import { fileURLToPath } from 'node:url';

function stripTrailingSlashes(url: string): string {
  return url.replace(/\/+$/, '');
}

const currentDir =
  typeof import.meta.dirname === 'string'
    ? import.meta.dirname
    : path.dirname(fileURLToPath(import.meta.url));

const e2eRootDir = path.resolve(currentDir, '..', '..');
const defaultWorkspaceRoot = path.resolve(e2eRootDir, '..');

const workspaceRoot = process.env.XJOBS_WORKSPACE_ROOT
  ? path.resolve(process.env.XJOBS_WORKSPACE_ROOT)
  : defaultWorkspaceRoot;

const emailSinkDir = process.env.XJOBS_EMAIL_SINK_DIR
  ? path.resolve(process.env.XJOBS_EMAIL_SINK_DIR)
  : path.join(workspaceRoot, '.tmp-email-sink');

const parsedTimeout = Number(process.env.XJOBS_REQUEST_TIMEOUT_MS ?? 15_000);

export interface E2eEnv {
  readonly e2eRoot: string;
  readonly workspaceRoot: string;
  readonly apiUrl: string;
  readonly webUrl: string;
  readonly adminUrl: string;
  readonly mobileUrl: string;
  readonly paystackWebhookSecret: string;
  readonly flwVerifHash: string;
  readonly sandboxWebhookSecret: string;
  readonly emailSinkDir: string;
  readonly browserExecutable: string;
  readonly requestTimeoutMs: number;
}

export const env: E2eEnv = {
  e2eRoot: e2eRootDir,
  workspaceRoot,
  apiUrl: stripTrailingSlashes(process.env.XJOBS_API_URL || 'http://localhost:4000'),
  webUrl: stripTrailingSlashes(process.env.XJOBS_WEB_URL || 'http://localhost:3000'),
  adminUrl: stripTrailingSlashes(process.env.XJOBS_ADMIN_URL || 'http://localhost:3001'),
  mobileUrl: stripTrailingSlashes(process.env.XJOBS_MOBILE_URL || 'http://localhost:5173'),
  paystackWebhookSecret:
    process.env.XJOBS_PAYSTACK_WEBHOOK_SECRET ||
    process.env.XJOBS_PAYSTACK_SECRET ||
    'test_paystack_webhook_secret',
  flwVerifHash:
    process.env.XJOBS_FLW_VERIF_HASH ||
    process.env.XJOBS_FLUTTERWAVE_SECRET_HASH ||
    'test_flutterwave_verif_hash',
  sandboxWebhookSecret:
    process.env.XJOBS_SANDBOX_WEBHOOK_SECRET || 'test_sandbox_webhook_secret',
  emailSinkDir,
  browserExecutable:
    process.env.XJOBS_BROWSER_EXECUTABLE ||
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
    '',
  requestTimeoutMs:
    Number.isFinite(parsedTimeout) && parsedTimeout > 0 ? parsedTimeout : 15_000,
};

export function resolveWorkspacePath(...segments: string[]): string {
  return path.resolve(env.workspaceRoot, ...segments);
}

export function resolveE2ePath(...segments: string[]): string {
  return path.resolve(env.e2eRoot, ...segments);
}
