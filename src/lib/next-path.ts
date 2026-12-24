/** Only paths inside Meet, so a link can't send someone elsewhere after signing in */
export const safeNext = (n: string | undefined | null) => (n && /^\/(?![/\\])/.test(n) ? n : '/dashboard');
