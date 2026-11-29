# POI symbols and names on the cycling map

A rider should see a supermarket, church or drinking-water symbol whenever its anchor is in the visible map and its block has admitted the feature. Two neighbouring businesses each get an anchor. Distinct features at exactly the same screen pixel may visually overlap. Native navigation overlays retain precedence.

## Route generation

Read typed landmarks before name normalization, name spacing and text admission. Reuse the existing 300 m block corridor. Preserve source identity where available and remove only proven duplicates. Admit an icon independently of whether the feature is named. Carry a useful proper name through the existing text selection. Omit generic text already conveyed by the icon. Keep ordinary streets, water-body names and green-area names under their existing rules.

Prefer a compact anchor-only optional entry using a nonzero style with low nibble zero and an explicit symbol subtype. Check every encoder, validator, decoder and supported renderer before selecting the wire value. Older firmware's styled bucket lookup skips this class. Verify the complete legacy path with a fixture. Compare its bytes and decoded entries with extending existing label records. A label-only change cannot represent a symbol whose name was excluded before serialization.

## Drawing

Reuse the symbol pass and existing drawing primitives for three distinguishable shapes. Clip symbols at viewport edges. Keep the text pass bounded at 24 boxes. Try the proper name on the right of the symbol, then the left, using the same deterministic order in Pages and firmware. Allow horizontal edge clipping. A failed text placement leaves the symbol visible. Check symbol occlusion by other names in the replay before adding device-side collision state.

## Admission and verification

Preserve all production map and timing limits. Under pressure remove optional symbols before degrading nearby road detail or guidance. Use stable source ordering for optional admission across overlapping blocks. Replay a stationary point on the approach street of the commuting route while varying heading, then cross a block boundary and approach the finish of that route. Count source landmarks, encoded icons, visible anchors, painted icons and accepted names independently. Include adjacent named shops, an unnamed water point, a full name budget, disabled text and older route files. Identify synthetic fixtures separately from observed route data.

Measure encoded and decoded block deltas, stack, firmware image size and replay draw cost. Record results before deciding whether the change fits the device. If it fails admission or compatibility, retain existing production generation and drawing. The offline design requires no device access.
