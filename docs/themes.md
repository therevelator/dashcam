# Themes

*Settings → Display*. Orientation: auto (default), portrait or landscape; clips follow the screen orientation.

| Theme | Description |
|---|---|
| **Drive** (default) | Dark palette (`colors` in `src/components/ui.tsx`), big numbers, cards, *Driving / Telemetry* tabs with bottom navigation, g-g circle |
| **Glass** | Translucent panels over the camera image |
| **Cluster** | Instrument-cluster look |
| **HUD** | Minimal head-up display |

In Drive and Glass the status line sits on a dark pill so it stays readable against a bright sky.

## Responsive layout 🧪 on iPhone

`src/components/hud/layout.tsx`: each theme reports its fixed blocks (`useSlot('top' | 'bottom')`), and `HudLayer` computes the free band per column. The left stack (Parking / Alerts, compass, limit, OBD left/top, g-force) and the right stack (OBD right, exposure, zoom) live in that band. `FitBox` scales a block down only when it does not fit. Nothing is cut off or overlaps, in any orientation. OBD widget position (top / left / right) works in every theme.

Rules for new UI:

- Every `Modal` uses `ALL_ORIENTATIONS` (`src/lib/orientations.ts`); a portrait-only modal crashes iOS when the app is locked in landscape.
- iPhone orientation comes from the native `DashcamStorage.interfaceOrientation` (scene geometry), not from the device sensor.
