// The map (Stage 2 Task 7a), opened with M: the explored area around the
// player, north up. Drag to move it, scroll to zoom; a click places a
// marker with an optional label, and the list removes them. Each player
// sees only their own markers, at most 100 per world, and their own death
// crates, listed until they are empty (Stage 3 Task 8, #146). The form of a
// new marker can ping the spot for the team instead (Task 9, #252). The world
// view opens and closes the map (M, Esc) and frees the mouse while it is open.

import {
  type FormEvent,
  type PointerEvent,
  type WheelEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Box,
  Button,
  IconButton,
  List,
  ListItem,
  ListItemText,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import {
  MAX_MARKERS,
  type MapMarker,
  isMarkerLabel,
} from "@learn-sdn-hub/automata-core";

import { codeText, t } from "../i18n/t";
import type { AnswerCode } from "../net/GameConnection";
import {
  type MapView,
  type TileSource,
  toWorld,
} from "../render/map/MapCanvas";
import type { MapState } from "../world/mapState";
import type { PingState } from "../world/pings";
import { mapContent, useMapPainting } from "./useMapPainting";

const MIN_MPP = 0.5; // metres per screen pixel, zoomed in
const MAX_MPP = 64;
const DEFAULT_MPP = 4;
const ZOOM_STEP = 1.25;
const CLICK_SLOP_PX = 4; // a press that moves further is a drag
const UNITS = 256; // marker positions are 1/256 m

interface MapOverlayProps {
  state: MapState;
  tiles: TileSource | null;
  onClose: () => void;
  // x and z in metres; resolve with the server's answer
  onAddMarker: (x: number, z: number, label: string) => Promise<AnswerCode>;
  onRemoveMarker: (markerId: number) => Promise<AnswerCode>;
  pings: PingState;
  onPing: (x: number, z: number) => Promise<AnswerCode>;
  mapKey?: string; // the bound key's name (Task 7b)
}

interface Placing {
  x: number; // metres
  z: number;
}

export default function MapOverlay({
  state,
  tiles,
  onClose,
  onAddMarker,
  onRemoveMarker,
  pings,
  onPing,
  mapKey = "M",
}: MapOverlayProps): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const markers = useSyncExternalStore(
    useCallback((listener: () => void) => state.subscribe(listener), [state]),
    () => state.markers,
  );
  const { crates } = state; // these change with the markers

  // the view follows the player until the map is dragged
  const viewRef = useRef({
    following: true,
    centreX: state.pose.x,
    centreZ: state.pose.z,
    metresPerPixel: DEFAULT_MPP,
  });
  const press = useRef<{ sx: number; sy: number; moved: boolean } | null>(null);
  const [placing, setPlacing] = useState<Placing | null>(null);
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<AnswerCode | null>(null);

  const view = useCallback(
    (width: number, height: number): MapView => {
      const v = viewRef.current;
      if (v.following) {
        v.centreX = state.pose.x;
        v.centreZ = state.pose.z;
      }
      return {
        width,
        height,
        centreX: v.centreX,
        centreZ: v.centreZ,
        metresPerPixel: v.metresPerPixel,
      };
    },
    [state],
  );
  const content = useCallback(
    () => mapContent(state, tiles, pings),
    [state, tiles, pings],
  );
  useMapPainting(canvasRef, true, view, content);

  const currentView = (): MapView => {
    const canvas = canvasRef.current;
    return view(canvas?.clientWidth ?? 0, canvas?.clientHeight ?? 0);
  };
  const local = (event: { clientX: number; clientY: number }) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    return {
      sx: event.clientX - (rect?.left ?? 0),
      sy: event.clientY - (rect?.top ?? 0),
    };
  };

  const pointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    const { sx, sy } = local(event);
    press.current = { sx, sy, moved: false };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const pointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    const down = press.current;
    if (!down) return;
    const { sx, sy } = local(event);
    if (!down.moved && Math.hypot(sx - down.sx, sy - down.sy) < CLICK_SLOP_PX) {
      return;
    }
    const v = viewRef.current;
    v.following = false;
    v.centreX -= (sx - down.sx) * v.metresPerPixel;
    v.centreZ -= (sy - down.sy) * v.metresPerPixel;
    press.current = { sx, sy, moved: true };
  };
  const pointerUp = (event: PointerEvent<HTMLCanvasElement>) => {
    const down = press.current;
    press.current = null;
    if (!down || down.moved) return;
    const { sx, sy } = local(event);
    const at = toWorld(currentView(), sx, sy);
    setPlacing({ x: at.x, z: at.z });
    setLabel("");
    setNote(null);
  };
  const wheel = (event: WheelEvent<HTMLCanvasElement>) => {
    zoom(event.deltaY > 0 ? ZOOM_STEP : 1 / ZOOM_STEP, local(event));
  };
  // keeps the point under the cursor in place
  const zoom = (factor: number, around?: { sx: number; sy: number }) => {
    const before = currentView();
    const v = viewRef.current;
    const next = Math.min(
      MAX_MPP,
      Math.max(MIN_MPP, v.metresPerPixel * factor),
    );
    if (around && !v.following) {
      const at = toWorld(before, around.sx, around.sy);
      v.centreX = at.x - (around.sx - before.width / 2) * next;
      v.centreZ = at.z - (around.sy - before.height / 2) * next;
    }
    v.metresPerPixel = next;
  };
  const centre = () => {
    viewRef.current.following = true;
  };

  const labelValid = isMarkerLabel(label);
  const send = (answer: Promise<AnswerCode>) => {
    setBusy(true);
    void answer.then((code) => {
      setBusy(false);
      if (code === "ok") setPlacing(null);
      else setNote(code);
    });
  };
  const add = (event: FormEvent) => {
    event.preventDefault();
    if (!placing || !labelValid || busy) return;
    send(onAddMarker(placing.x, placing.z, label));
  };
  const remove = (marker: MapMarker) => {
    setNote(null);
    void onRemoveMarker(marker.id).then((code) => {
      if (code !== "ok") setNote(code);
    });
  };

  // Esc while typing a label closes only the form
  useEffect(() => {
    if (!placing) return;
    const keyDown = (event: KeyboardEvent) => {
      if (event.code === "Escape") {
        event.stopPropagation();
        setPlacing(null);
      }
    };
    window.addEventListener("keydown", keyDown, true);
    return () => window.removeEventListener("keydown", keyDown, true);
  }, [placing]);

  return (
    <Box
      role="dialog"
      aria-label={t("world.map.title")}
      sx={{ position: "absolute", inset: 0, bgcolor: "#20252b" }}
    >
      <canvas
        ref={canvasRef}
        data-testid="map-canvas"
        style={{
          display: "block",
          width: "100%",
          height: "100%",
          cursor: "crosshair",
          touchAction: "none",
        }}
        onPointerDown={pointerDown}
        onPointerMove={pointerMove}
        onPointerUp={pointerUp}
        onWheel={wheel}
      />

      <Paper
        sx={{
          position: "absolute",
          top: 12,
          left: 12,
          p: 1.5,
          width: 280,
          maxHeight: "calc(100% - 24px)",
          overflow: "auto",
        }}
      >
        <Stack direction="row" alignItems="center" spacing={1}>
          <Typography variant="h6" sx={{ flexGrow: 1 }}>
            {t("world.map.title")}
          </Typography>
          <IconButton aria-label={t("world.map.close")} onClick={onClose}>
            <CloseIcon />
          </IconButton>
        </Stack>
        <Typography variant="body2" sx={{ mb: 1 }}>
          {t("world.map.help", { key: mapKey })}
        </Typography>
        <Stack direction="row" spacing={1} sx={{ mb: 1 }}>
          <Button size="small" variant="outlined" onClick={centre}>
            {t("world.map.centre")}
          </Button>
          <Button
            size="small"
            variant="outlined"
            aria-label={t("world.map.zoomIn")}
            onClick={() => zoom(1 / ZOOM_STEP)}
          >
            +
          </Button>
          <Button
            size="small"
            variant="outlined"
            aria-label={t("world.map.zoomOut")}
            onClick={() => zoom(ZOOM_STEP)}
          >
            −
          </Button>
        </Stack>

        {placing && (
          <Box component="form" onSubmit={add} sx={{ mb: 1 }}>
            <TextField
              autoFocus
              fullWidth
              size="small"
              label={t("world.map.markerLabel")}
              value={label}
              error={!labelValid}
              onChange={(event) => setLabel(event.target.value)}
            />
            <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
              <Button
                type="submit"
                variant="contained"
                disabled={!labelValid || busy}
              >
                {t("world.map.addMarker")}
              </Button>
              <Button
                variant="outlined"
                disabled={busy}
                onClick={() => send(onPing(placing.x, placing.z))}
              >
                {t("world.map.ping")}
              </Button>
              <Button onClick={() => setPlacing(null)}>
                {t("world.map.cancel")}
              </Button>
            </Stack>
          </Box>
        )}
        {note && (
          <Typography role="alert" color="error" variant="body2">
            {codeText(note)}
          </Typography>
        )}

        <Typography variant="body2" color="text.secondary">
          {t("world.map.markers", {
            count: markers.length,
            max: MAX_MARKERS,
          })}
        </Typography>
        <List dense disablePadding>
          {crates.map((crate) => (
            <ListItem key={`crate-${crate.entityId}`} disableGutters>
              <ListItemText
                primary={t("building.deathCrate")}
                secondary={`${Math.floor(crate.x / UNITS)}, ${Math.floor(crate.z / UNITS)}`}
              />
            </ListItem>
          ))}
          {markers.map((marker) => (
            <ListItem
              key={marker.id}
              disableGutters
              secondaryAction={
                <IconButton
                  edge="end"
                  size="small"
                  aria-label={t("world.map.removeMarker")}
                  onClick={() => remove(marker)}
                >
                  <CloseIcon fontSize="small" />
                </IconButton>
              }
            >
              <ListItemText
                primary={marker.label || t("world.map.unnamedMarker")}
                secondary={`${Math.round(marker.x / UNITS)}, ${Math.round(marker.z / UNITS)}`}
              />
            </ListItem>
          ))}
        </List>
      </Paper>
    </Box>
  );
}
