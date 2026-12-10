export type AskRequest = {
  id: string;
  gate: string;
  subject: string;
  action: string;
  // The waiting gate's process: a request whose gate is gone is no longer asked.
  pid: number;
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
