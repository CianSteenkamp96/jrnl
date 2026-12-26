// What the app needs from the outside world. src/platform holds the real versions, tests use stand-ins.

export interface Clock {
  now(): number;
}

/** Keeps values on this device. A value that was set has been written once the promise resolves. */
export interface Storage {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
}

export interface DriveFile {
  id: string;
  name: string;
  /** Labels that only JRNL can see; this is how it finds its files after they were moved or renamed. */
  props: Record<string, string>;
  createdTime: string;
}
/** The files that JRNL made in somebody's Google Drive. It cannot see any others. */
export interface DriveFiles {
  list(): Promise<DriveFile[]>;
  read(id: string): Promise<string>;
  createFolder(name: string, props: Record<string, string>): Promise<string>;
  create(file: {
    name: string;
    parent: string;
    props: Record<string, string>;
    type: string;
    body: string;
  }): Promise<string>;
  update(
    id: string,
    file: { name: string; props: Record<string, string>; type: string; body: string },
  ): Promise<void>;
  trash(id: string): Promise<void>;
}

/** 'tap': Google wants the person to confirm, which may only open from a tap. */
export type SyncProblem = 'tap' | 'offline' | 'failed';
export class DriveError extends Error {
  readonly problem: SyncProblem;
  constructor(problem: SyncProblem, message: string) {
    super(message);
    this.problem = problem;
  }
}

/** Why the AI gave no answer. 'signin': the person has to connect again. 'limit': the plan has no room left for now. */
export type ModelProblem = 'signin' | 'limit' | 'offline' | 'failed';
export class ModelError extends Error {
  readonly problem: ModelProblem;
  constructor(problem: ModelProblem, message: string) {
    super(message);
    this.problem = problem;
  }
}
/** An AI model that answers in pieces. */
export interface ChatModel {
  /** Resolves when the answer is complete. Rejects with a ModelError, or an AbortError after `signal`. */
  answer(
    request: {
      instructions: string;
      messages: { role: 'user' | 'assistant'; content: string }[];
      signal: AbortSignal;
    },
    onText: (text: string) => void,
  ): Promise<void>;
}
