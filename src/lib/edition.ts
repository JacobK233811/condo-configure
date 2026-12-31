// One codebase, two apps. `npm run build` is the free one: today's local-first app, no account.
// `npm run build:pro` is Pro: sign-in, and a workspace on AWS that follows the account.
// The free app's passcode is not here: its server checks it (server/free).

export const PRO = import.meta.env.VITE_EDITION === 'pro';

/** Both apps can share one web address, so Pro keeps its browser copy under its own names. */
export const storageKey = (free: string) => (PRO ? free.replace('condo-configure:', 'condo-configure:pro:') : free);
