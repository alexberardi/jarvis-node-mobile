/**
 * Tasks (server docs/autonomy/ALWAYS-ON.md G3): what Jarvis is doing for the member — errands,
 * draft plans, scheduled errands, watches and goals (G4). A household admin can ask for everyone's.
 */
import { getCommandCenterUrl } from '../config/serviceConfig';
import apiClient from './apiClient';

export type TaskKind = 'errand' | 'plan' | 'schedule' | 'watch' | 'goal';

/** The kinds the Errands screen lists; Jobs (TasksScreen) lists the rest. */
export const ERRAND_KINDS: TaskKind[] = ['errand', 'plan'];
export type TaskStatus = 'active' | 'waiting' | 'scheduled' | 'paused' | 'done';
export type TaskScope = 'mine' | 'household';

export interface Task {
  id: string;
  kind: TaskKind;
  title: string;
  status: TaskStatus;
  detail: string;
  next_at: string | null;
  updated_at: string;
  user_id: number | null;
  /** Set in the household view only. */
  owner: string;
  can_stop: boolean;
  /** The chat message Edit starts with; absent when the task can't be changed by asking. */
  edit_prompt?: string;
  /** The goal that started this errand, plan or watch; Tasks lists it under that goal. */
  goal_id?: string;
  /** A goal's log, newest first. */
  timeline?: TimelineEntry[];
  /** A scheduled errand approved once that runs on its own (a standing task). */
  standing?: boolean;
  /** An errand open in Jarvis's own browser: it has a live view. */
  live?: boolean;
  /** The household admins watching its live view now (the member sees who). */
  watched_by?: string[];
  /** What the errand waits on its member to do in its live view ("example.com wants you to sign in"). */
  hand_off?: string;
}

/** One line of a goal's log: what Jarvis noted, asked, told, started or heard, and what the member said. */
export interface TimelineEntry {
  at: string;
  kind: string;
  text: string;
}

export interface TaskList {
  tasks: Task[];
  can_see_household: boolean;
}

const root = (householdId: string) =>
  `${getCommandCenterUrl()}/api/v0/mobile/household/${encodeURIComponent(householdId)}/tasks`;

export const listTasks = async (householdId: string, scope: TaskScope): Promise<TaskList> =>
  (await apiClient.get<TaskList>(root(householdId), { params: { scope } })).data;

export const stopTask = async (
  householdId: string,
  kind: TaskKind,
  id: string,
): Promise<{ message: string }> =>
  (
    await apiClient.post<{ message: string }>(
      `${root(householdId)}/${encodeURIComponent(kind)}/${encodeURIComponent(id)}/stop`,
    )
  ).data;
