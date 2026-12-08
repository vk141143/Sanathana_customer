export interface AccountDeletionResult {
  deleted: true;
  recoveryPending: boolean;
}

export function parseAccountDeletionResult(data: unknown): AccountDeletionResult {
  if (!data || typeof data !== 'object'
    || !('deleted' in data) || data.deleted !== true
    || !('recoveryPending' in data) || typeof data.recoveryPending !== 'boolean') {
    const message = data && typeof data === 'object'
      && 'error' in data && typeof data.error === 'string'
      ? data.error
      : 'The account deletion service returned an invalid response.';
    throw new Error(message);
  }
  return { deleted: true, recoveryPending: data.recoveryPending };
}

export function accountDeletionErrorMessage(
  status: number,
  payload: unknown,
  fallback: string,
): string {
  const serverMessage = payload && typeof payload === 'object'
    && 'error' in payload && typeof payload.error === 'string'
    ? payload.error
    : null;
  const errorCode = payload && typeof payload === 'object'
    && 'code' in payload && typeof payload.code === 'string'
    ? payload.code
    : null;

  if (status >= 500) {
    if (serverMessage && (
      errorCode === 'data_cleanup_failed'
      || errorCode === 'deletion_recovery_pending'
    )) {
      return serverMessage;
    }
    return 'The deletion result could not be confirmed. Contact support before trying again.';
  }
  return serverMessage ?? fallback;
}
