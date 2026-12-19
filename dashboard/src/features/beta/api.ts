// Programme bêta (amovible) — voir README.md de ce dossier.
export type BetaStatus = {
  enabled: boolean;
  decided: boolean;
  active: boolean;
  endsAt: string | null;
  feedbackDue: boolean;
};

export const BETA_STATUS_PATH = '/api/v1/beta/status';
export const BETA_PAGE_PATH = '/bienvenue';
