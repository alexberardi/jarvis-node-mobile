import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import { getCommandCenterUrl } from '../config/serviceConfig';
import type { Area } from '../screens/Devices/porchAreas';
import apiClient from './apiClient';

/** A household's facial recognition (jarvis-server docs/cc/faces.md). */
export interface FacesState {
  enabled: boolean;
  /** People you may know: strangers' faces are kept for review. */
  strangers: boolean;
  unreviewed_days: number;
  /** The warning's acceptance (D4); null before anyone accepted it. */
  accepted: { by: number; at: string; region: string } | null;
  models_installed: boolean;
  guests: FaceGuest[];
  /** How many faces the signed-in member has enrolled. */
  my_faces: number;
  /** Of those, the groups someone else saved to the member; absent on older servers. */
  added_faces?: AddedFaces[];
}

/** Faces someone else saved to the member, by the stranger's group they came from. */
export interface AddedFaces {
  id: string;
  by: number;
  by_name: string;
  at: string;
  faces: number;
}

export interface FaceGuest {
  id: string;
  name: string;
  faces: number;
  /** Their newest face, for its picture; 0 with none. */
  face_id: number;
}

export interface Stranger {
  id: string;
  faces: number;
  visits: number;
  first_seen: string;
  last_seen: string;
  face_id: number;
}

export interface FacesUpdate {
  enabled: boolean;
  strangers: boolean;
  unreviewed_days: number;
  accept_warning?: boolean;
  region?: string;
}

export interface EnrolResult {
  added: number;
  /** Each unusable photo's problem by its number (1-based). */
  problems: Record<string, string>;
}

/** A camera's porch feed and "Recognise faces" (docs/cc/porch-feed.md, faces.md). */
export interface PorchConfig {
  enabled: boolean;
  areas: Area[];
  faces?: boolean;
}

const base = (hh: string) => `${getCommandCenterUrl()}/api/v0/households/${encodeURIComponent(hh)}/faces`;

export const getFaces = async (hh: string): Promise<FacesState> => (await apiClient.get<FacesState>(base(hh))).data;

export const putFaces = async (hh: string, u: FacesUpdate): Promise<FacesState> =>
  (await apiClient.put<FacesState>(base(hh), u)).data;

export const listStrangers = async (hh: string): Promise<Stranger[]> =>
  (await apiClient.get<{ strangers: Stranger[] }>(`${base(hh)}/strangers`)).data.strangers;

export const saveStranger = async (hh: string, group: string, name: string): Promise<string> =>
  (await apiClient.post<{ guest_id: string }>(`${base(hh)}/strangers/${encodeURIComponent(group)}/guest`, { name })).data.guest_id;

export const ignoreStranger = async (hh: string, group: string): Promise<void> => {
  await apiClient.delete(`${base(hh)}/strangers/${encodeURIComponent(group)}`);
};

/** claimStranger saves a stranger to the caller ("That's me"), or (household admins) to the member userId. */
export const claimStranger = async (hh: string, group: string, userId?: number): Promise<void> => {
  const url = `${base(hh)}/strangers/${encodeURIComponent(group)}/claim`;
  await (userId === undefined ? apiClient.post(url) : apiClient.post(url, { user_id: userId }));
};

/** removeAddedFaces deletes faces someone else saved to the caller; their own stay. */
export const removeAddedFaces = async (hh: string, group: string): Promise<void> => {
  await apiClient.delete(`${base(hh)}/me/added/${encodeURIComponent(group)}`);
};

export const removeGuest = async (hh: string, id: string): Promise<void> => {
  await apiClient.delete(`${base(hh)}/guests/${encodeURIComponent(id)}`);
};

export const forgetMe = async (hh: string): Promise<void> => {
  await apiClient.delete(`${base(hh)}/me`);
};

/** facePictureUrl is a guest's or stranger's face crop; the request needs the session's token. */
export const facePictureUrl = (hh: string, faceId: number): string => `${base(hh)}/pictures/${faceId}`;

// Photos are shrunk before upload: the server describes faces at up to 1600 px anyway.
const PHOTO_EDGE = 1280;

async function shrink(uri: string): Promise<string> {
  const ctx = ImageManipulator.manipulate(uri);
  const probe = await ctx.renderAsync();
  const wide = probe.width >= probe.height;
  if (Math.max(probe.width, probe.height) > PHOTO_EDGE) {
    ctx.resize(wide ? { width: PHOTO_EDGE } : { height: PHOTO_EDGE });
  }
  const saved = await (await ctx.renderAsync()).saveAsync({ compress: 0.85, format: SaveFormat.JPEG });
  return saved.uri;
}

async function photoForm(uris: string[], name?: string): Promise<FormData> {
  const form = new FormData();
  if (name !== undefined) form.append('name', name);
  for (const [i, uri] of (await Promise.all(uris.map(shrink))).entries()) {
    form.append('photo', { uri, type: 'image/jpeg', name: `face-${i + 1}.jpg` } as unknown as Blob);
  }
  return form;
}

const upload = { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 60000 };

export const enrolMe = async (hh: string, uris: string[]): Promise<EnrolResult> =>
  (await apiClient.post<EnrolResult>(`${base(hh)}/me`, await photoForm(uris), upload)).data;

export const addGuest = async (hh: string, name: string, uris: string[]): Promise<EnrolResult> =>
  (await apiClient.post<EnrolResult>(`${base(hh)}/guests`, await photoForm(uris, name), upload)).data;

/** The server's reasons a photo couldn't be used (jarvis-server porch_faces.go, faces/quality.go), said plainly. */
const PROBLEMS: Record<string, string> = {
  'no face': 'No face found',
  'more than one face': 'More than one face: use a photo of just this person',
  'too small': 'Face too small: move closer or crop the photo',
  'turned away': 'Turned too far: face the camera a bit more',
  'too blurred': 'Too blurry: hold still in good light',
};

/** problemsOf lists each unusable photo's problem in order ("Photo 2: Too blurry: …"), from a result or a 422. */
export function problemsOf(r: unknown): string[] {
  const p =
    (r as EnrolResult)?.problems ??
    (r as { response?: { data?: { problems?: Record<string, string> } } })?.response?.data?.problems;
  if (!p) return [];
  return Object.entries(p)
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([n, why]) => `Photo ${n}: ${PROBLEMS[why] ?? why}`);
}

const porchUrl = (hh: string, device: string) =>
  `${getCommandCenterUrl()}/api/v0/households/${encodeURIComponent(hh)}/cameras/${encodeURIComponent(device)}/porch`;

export const getPorch = async (hh: string, device: string): Promise<PorchConfig> =>
  (await apiClient.get<PorchConfig>(porchUrl(hh, device))).data;

export const putPorch = async (hh: string, device: string, cfg: PorchConfig): Promise<PorchConfig> =>
  (await apiClient.put<PorchConfig>(porchUrl(hh, device), cfg)).data;
