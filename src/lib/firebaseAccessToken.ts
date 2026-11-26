/** @deprecated Firebase auth removed. This module is kept only for test compatibility. */
export function createFirebaseAccessToken(getAuth: () => Promise<{
  authStateReady(): Promise<void>;
  currentUser: { uid: string; getIdToken(forceRefresh?: boolean): Promise<string> } | null;
}>) {
  return async () => {
    const auth = await getAuth();
    await auth.authStateReady();
    const user = auth.currentUser;
    if (!user) return null;
    const token = await user.getIdToken();
    if (auth.currentUser !== user) throw new Error('Account changed. Please retry.');
    return token;
  };
}
