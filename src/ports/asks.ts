export type AskRequest = {
  id: string;
  gate: string;
  subject: string;
  action: string;
  expiresAt: string;
};

export type AskAnswer = 'yes' | 'no';

export type AskChannel = {
  listening: () => boolean;
  listen: (pid: number) => void;
  post: (request: AskRequest) => void;
  pending: () => AskRequest[];
  answer: (id: string, answer: AskAnswer) => void;
  answerOf: (id: string) => AskAnswer | undefined;
  withdraw: (id: string) => void;
};
