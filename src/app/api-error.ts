// The API's machine-readable error code, e.g. {"code":"DAILY_JOBS","message":"..."}.
// '' when an error has no code, such as a wrong origin or an unreachable server.
export async function errorCode(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as { code?: unknown } | null;
    return typeof data?.code === 'string' ? data.code : '';
  } catch {
    return '';
  }
}
