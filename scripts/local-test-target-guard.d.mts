export interface LocalTestTargetEnvironment {
  NODE_ENV?: string;
  ALLOW_REMOTE_E2E_TARGETS?: string;
  [key: string]: string | undefined;
}

export function assertLocalTestTarget(
  rawUrl: string,
  label: string,
  env?: LocalTestTargetEnvironment,
): void;
