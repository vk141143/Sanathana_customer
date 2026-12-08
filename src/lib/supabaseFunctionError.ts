interface FunctionError {
  message: string;
  context?: unknown;
}

export async function toFunctionError(error: FunctionError): Promise<Error> {
  if (error.context instanceof Response) {
    const body: unknown = await error.context.clone().json().catch(() => null);
    if (body && typeof body === 'object' && 'error' in body && typeof body.error === 'string') {
      return new Error(body.error);
    }
  }
  return new Error(error.message);
}
