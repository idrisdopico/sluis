export type StoredApproval = {
  gate: string;
  subject: string;
  approvedAt: string;
};

export type ApprovalStore = {
  find: (gate: string, subject: string) => StoredApproval | undefined;
  save: (approval: StoredApproval) => void;
  remove: (gate: string, subject: string) => void;
};
