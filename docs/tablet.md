# Phone and tablet mode 🧪

> **Separated on 2026-12-29** from commit `ea17877`: this page is about IronGate Drive (DashCam). Everything Offroad is in [IronGate Overland](https://github.com/therevelator/offroad). [What went where](../README.md#separation-dashcam--overland).

The app picks the mode by itself, there is no setting. The short side of the window decides: from 600 dp up it is a tablet. Rotating keeps the mode; unfolding a Fold or shrinking the window (split screen) switches it on the spot, without losing the open page or trip.

| | Phone | Tablet |
|---|---|---|
| Text and icons | 1× | 1.1× to 1.3×, by screen size |
| Navigation | Bottom bar in Driving and OBD | On every screen: left in landscape, bottom in portrait |
| Camera screen | OBD values add lines next to the dials | The same, larger; the text stays next to the dials |
| Camera screen, text-only | 1× | Enlarged up to 1.35× |
| Driving | One column | Now and statistics on the left, the current trip on the right |
| OBD | One column of sections | Engine and gauges on the left, overlay choices on the right, charts 2 or 3 per row |
| Trips | List, then details | List on the left, the chosen trip on the right |
| Trip details | One column | Map and charts next to numbers and timeline, where they fit |
| Driver score | One column | Score on the left, trips on the right |
| Clips | One per row | Two per row in landscape |
| Settings | Two panes in landscape only | Two panes in both orientations |

Two columns need 880 dp of content (Settings: 740), so smaller tablets and an unfolded Fold keep one column in the other screens.


## In the code

- `src/lib/screenLayout.ts`: the rules, without React. Checked by `tools/layout/check_layout.mts` on 11 device sizes.
- `src/hooks/useScreenLayout.ts`: the hook. `src/components/scaled.tsx`: `Text`, `TextInput` and `Ionicons` that grow on tablets. Content screens import these, not the React Native ones.
- `src/components/NavFrame.tsx`: the navigation bar around the screens.
- `hudScale()` / `textScale()` in `src/components/hud/deck/skins.ts`: the HUD scale. Only the text-only mode is enlarged as a whole, so its text may look slightly soft on iPad.
