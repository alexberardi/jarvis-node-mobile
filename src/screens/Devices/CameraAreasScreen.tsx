import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useEffect, useRef, useState } from 'react';
import { type GestureResponderEvent, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, HelperText, IconButton, List, Text, useTheme } from 'react-native-paper';
import Menu from '../../components/Menu';
import Svg, { Circle, Polygon, Text as SvgText } from 'react-native-svg';
import { RTCView } from 'react-native-webrtc';

import { getPorch, type PorchConfig, putPorch } from '../../api/facesApi';
import { settingErrorMessage } from '../../api/householdSettingsApi';
import { useAuth } from '../../auth/AuthContext';
import type { DevicesStackParamList } from '../../navigation/types';
import { events, openCameraSession } from '../../services/cameraWebRTC';
import {
  AREA_KINDS,
  type Area,
  areaAt,
  areaProblem,
  kindLabel,
  MAX_AREAS,
  MAX_POINTS,
  MIN_POINTS,
  nearestPoint,
  newAreaId,
  toPicture,
} from './porchAreas';

type Props = NativeStackScreenProps<DevicesStackParamList, 'CameraAreas'>;

const KIND_COLORS: Record<string, string> = {
  porch: '#f59e0b',
  path: '#10b981',
  driveway: '#3b82f6',
  curb: '#a855f7',
  street: '#ef4444',
  bin: '#14b8a6',
};
const colorOf = (kind: string) => KIND_COLORS[kind] ?? '#9ca3af';
const TOUCH_RADIUS = 24;
/** How long the live picture may take to connect before the plain frame stays (the live view's limit). */
const CONNECT_LIMIT_MS = 6000;

/**
 * CameraAreasScreen draws a camera's areas on its picture (jarvis-server docs/cc/porch-feed.md
 * assumption 3): household admins add, reshape and delete them and save the whole set; members
 * see them. Anything outside every area is ignored by the porch feed.
 */
const CameraAreasScreen = ({ navigation, route }: Props) => {
  const { deviceId, householdId, deviceName } = route.params;
  const theme = useTheme();
  const { state: auth } = useAuth();
  const isAdmin = auth.households.find((h) => h.id === householdId)?.role === 'admin';

  const [cfg, setCfg] = useState<PorchConfig | null>(null);
  const [areas, setAreas] = useState<Area[]>([]);
  const [dirty, setDirty] = useState(false);
  const [selected, setSelected] = useState(-1);
  const [point, setPoint] = useState(-1);
  const [placing, setPlacing] = useState(false);
  const [kindMenu, setKindMenu] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const dragging = useRef(-1);
  const [touching, setTouching] = useState(false); // the list doesn't scroll while drawing

  useEffect(() => {
    getPorch(householdId, deviceId)
      .then((p) => {
        setCfg(p);
        setAreas(p.areas ?? []);
      })
      .catch((err) => setError(settingErrorMessage(err, 'Could not load the camera’s areas.')));
  }, [householdId, deviceId]);

  const edit = (next: Area[]) => {
    setAreas(next);
    setDirty(true);
  };
  const setPoints = (i: number, points: Area['points']) =>
    edit(areas.map((a, j) => (j === i ? { ...a, points } : a)));

  const addArea = (kind: string) => {
    setKindMenu(false);
    const next = [...areas, { id: newAreaId(kind, areas), kind, points: [] }];
    edit(next);
    setSelected(next.length - 1);
    setPoint(-1);
    setPlacing(true);
  };

  const deleteArea = (i: number) => {
    edit(areas.filter((_, j) => j !== i));
    setSelected(-1);
    setPoint(-1);
    setPlacing(false);
  };

  const onTouch = (e: GestureResponderEvent) => {
    const { locationX: px, locationY: py } = e.nativeEvent;
    const { w, h } = size;
    const area = areas[selected];
    if (area) {
      const near = nearestPoint(area.points, px, py, w, h, TOUCH_RADIUS);
      if (near >= 0) {
        dragging.current = near;
        setPoint(near);
        return;
      }
      if (placing) {
        if (area.points.length < MAX_POINTS) {
          setPoints(selected, [...area.points, toPicture(px, py, w, h)]);
          setPoint(area.points.length);
        }
        return;
      }
    }
    const [x, y] = toPicture(px, py, w, h);
    setSelected(areaAt(areas, x, y));
    setPoint(-1);
  };

  const endTouch = () => {
    dragging.current = -1;
    setTouching(false);
  };

  const onMove = (e: GestureResponderEvent) => {
    const i = dragging.current;
    if (i < 0 || !areas[selected]) return;
    const { locationX, locationY } = e.nativeEvent;
    const points = [...areas[selected].points];
    points[i] = toPicture(locationX, locationY, size.w, size.h);
    setPoints(selected, points);
  };

  const save = async () => {
    if (!cfg) return;
    setSaving(true);
    setError(null);
    try {
      // The whole document goes back; faces as read, so saving areas never changes it.
      const saved = await putPorch(householdId, deviceId, { ...cfg, areas });
      setCfg(saved);
      setAreas(saved.areas ?? []);
      setDirty(false);
      setPlacing(false);
    } catch (err) {
      setError(settingErrorMessage(err, 'Could not save the areas.'));
    } finally {
      setSaving(false);
    }
  };

  const problem = areaProblem(areas);
  const area = areas[selected];
  const muted = { color: theme.colors.onSurfaceVariant };

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <Appbar.Header>
        <Appbar.BackAction onPress={() => navigation.goBack()} />
        <Appbar.Content title={`${deviceName} areas`} />
        {isAdmin && (
          <Appbar.Action icon="content-save" accessibilityLabel="Save areas" testID="areas-save"
            disabled={!cfg || !dirty || !!problem || saving} onPress={() => void save()} />
        )}
      </Appbar.Header>
      <ScrollView contentContainerStyle={styles.content} scrollEnabled={!touching}>
        <View
          testID="areas-picture"
          style={styles.picture}
          onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
          onStartShouldSetResponder={() => isAdmin && !!cfg}
          onResponderTerminationRequest={() => false}
          onResponderGrant={(e) => { setTouching(true); onTouch(e); }}
          onResponderMove={onMove}
          onResponderRelease={endTouch}
          onResponderTerminate={endTouch}
        >
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            <LivePicture householdId={householdId} deviceId={deviceId} />
            {size.w > 0 && (
              <Svg width={size.w} height={size.h} style={StyleSheet.absoluteFill}>
                {areas.map((a, i) => {
                  const pts = a.points.map(([x, y]) => [x * size.w, y * size.h]);
                  const c = colorOf(a.kind);
                  const cx = pts.reduce((s, p) => s + p[0], 0) / (pts.length || 1);
                  const cy = pts.reduce((s, p) => s + p[1], 0) / (pts.length || 1);
                  return (
                    <React.Fragment key={a.id}>
                      {pts.length >= 2 && (
                        <Polygon points={pts.map((p) => p.join(',')).join(' ')} fill={c}
                          fillOpacity={i === selected ? 0.35 : 0.2} stroke={c} strokeWidth={i === selected ? 3 : 2} />
                      )}
                      {pts.length > 0 && (
                        <SvgText x={cx} y={cy} fill="#fff" stroke="#000" strokeWidth={0.5} fontSize={14}
                          fontWeight="bold" textAnchor="middle">{kindLabel(a.kind)}</SvgText>
                      )}
                      {i === selected && isAdmin && pts.map(([x, y], j) => (
                        <Circle key={j} cx={x} cy={y} r={j === point ? 10 : 7} fill={j === point ? '#fff' : c}
                          stroke={j === point ? c : '#fff'} strokeWidth={2} />
                      ))}
                    </React.Fragment>
                  );
                })}
              </Svg>
            )}
          </View>
        </View>

        <Text variant="bodyMedium" style={styles.gap}>
          Jarvis only counts people and vehicles inside an area: anything outside every area is ignored.
          Draw where people stand and where wheels touch the ground.
        </Text>

        {!cfg && !error && <ActivityIndicator style={styles.gap} />}

        {cfg && isAdmin && placing && area && (
          <View style={styles.gap}>
            <Text variant="bodyMedium" style={muted} testID="areas-placing">
              Tap the picture to place the corners of {kindLabel(area.kind)} ({area.points.length} placed, at least {MIN_POINTS}).
              Drag a corner to move it.
            </Text>
            <View style={styles.row}>
              <Button mode="contained" disabled={area.points.length < MIN_POINTS} onPress={() => setPlacing(false)}
                testID="areas-done">Done</Button>
              <Button onPress={() => setPoints(selected, area.points.slice(0, -1))} disabled={!area.points.length}>
                Undo corner
              </Button>
            </View>
          </View>
        )}

        {cfg && isAdmin && !placing && area && (
          <View style={styles.gap}>
            <Text variant="bodyMedium" style={muted}>Drag a corner to move it, or tap one to pick it.</Text>
            <View style={styles.row}>
              <Button onPress={() => setPlacing(true)} disabled={area.points.length >= MAX_POINTS}>Add corners</Button>
              <Button testID="areas-delete-point" disabled={point < 0}
                onPress={() => { setPoints(selected, area.points.filter((_, j) => j !== point)); setPoint(-1); }}>
                Delete corner
              </Button>
            </View>
          </View>
        )}

        {cfg && isAdmin && !placing && (
          <Menu
            visible={kindMenu}
            onDismiss={() => setKindMenu(false)}
            anchor={
              <Button mode="outlined" icon="plus" onPress={() => setKindMenu(true)} disabled={areas.length >= MAX_AREAS}
                testID="areas-add" style={styles.gap}>
                Add area
              </Button>
            }
          >
            {AREA_KINDS.map((k) => (
              <Menu.Item key={k.kind} title={k.label} onPress={() => addArea(k.kind)} testID={`areas-kind-${k.kind}`} />
            ))}
          </Menu>
        )}

        {cfg && areas.length === 0 && (
          <Text variant="bodyMedium" style={[muted, styles.gap]}>
            {isAdmin ? 'No areas yet.' : 'No areas yet. A household admin can draw them.'}
          </Text>
        )}
        {areas.map((a, i) => (
          // The highlight sits on a plain View: List.Item's own background stays painted on Android once set.
          <View key={a.id} style={{ backgroundColor: i === selected ? theme.colors.secondaryContainer : 'transparent' }}>
            <List.Item
              testID={`areas-item-${a.id}`}
              accessibilityState={{ selected: i === selected }}
              title={kindLabel(a.kind)}
              description={`${a.points.length} corners`}
              onPress={() => { setSelected(i); setPoint(-1); setPlacing(false); }}
              left={(p) => <List.Icon {...p} icon="vector-polygon" color={colorOf(a.kind)} />}
              right={() => isAdmin
                ? <IconButton icon="delete-outline" accessibilityLabel={`Delete ${kindLabel(a.kind)}`}
                    onPress={() => deleteArea(i)} testID={`areas-delete-${a.id}`} />
                : null}
            />
          </View>
        ))}

        {isAdmin && problem && dirty && <HelperText type="info" visible>{problem}</HelperText>}
        {error && <HelperText type="error" visible>{error}</HelperText>}
        {isAdmin && dirty && !problem && (
          <Button mode="contained" onPress={() => void save()} loading={saving} disabled={saving} style={styles.gap}>
            Save areas
          </Button>
        )}
      </ScrollView>
    </View>
  );
};

/**
 * LivePicture is the camera's live view, muted, behind the areas; a plain frame when it can't
 * connect in time (no camera, away from home without TURN).
 * shortcut: assumes the picture is 4:3 (the frame's shape); a wider stream is letterboxed and its
 * areas would sit off the picture. Read the track's size once react-native-webrtc reports it.
 */
function LivePicture({ householdId, deviceId }: { householdId: string; deviceId: string }) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let close: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    openCameraSession(householdId, deviceId, () => cancelled)
      .then((s) => {
        close = s.close;
        const onState = () => {
          if (s.pc.connectionState === 'connected') {
            clearTimeout(timer);
            s.stream.getAudioTracks().forEach((t) => { t.enabled = false; });
            setUrl(s.stream.toURL());
          } else if (s.pc.connectionState === 'failed') {
            setUrl(null);
          }
        };
        events(s.pc).addEventListener('connectionstatechange', onState);
        timer = setTimeout(() => { if (s.pc.connectionState !== 'connected') s.close(); }, CONNECT_LIMIT_MS);
        onState();
      })
      .catch(() => {}); // the plain frame stays
    return () => {
      cancelled = true;
      clearTimeout(timer);
      close?.();
    };
  }, [householdId, deviceId]);

  if (url) return <RTCView streamURL={url} objectFit="contain" style={StyleSheet.absoluteFill} testID="areas-live" />;
  return (
    <View style={[StyleSheet.absoluteFill, styles.placeholder]} testID="areas-placeholder">
      <Text variant="bodySmall" style={styles.placeholderText}>No picture from the camera</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, paddingBottom: 48 },
  picture: { width: '100%', aspectRatio: 4 / 3, backgroundColor: '#000', borderRadius: 8, overflow: 'hidden' },
  placeholder: { backgroundColor: '#374151', justifyContent: 'flex-start', alignItems: 'center', padding: 8 },
  placeholderText: { color: '#d1d5db' },
  gap: { marginTop: 12 },
  row: { flexDirection: 'row', gap: 8, marginTop: 4, flexWrap: 'wrap' },
});

export default CameraAreasScreen;
