# Privacy & Security

## 100% Local Processing
- **Blur**: Face and plate detection (YOLOv8n) runs on LiteRT (Android) / Core ML (iOS).
- **TSR**: Traffic sign recognition runs locally.
- **No Cloud**: No frames are ever uploaded to a central server.

## Evidence Pack Integrity
- Each segment generates a SHA-256 hash.
- `lant_amprente.jsonl` contains a hash chain where $H_n = Hash(H_{n-1} + Content_n)$.
- Verification script provided in `tools/verify_chain.py`.

## Blur Fallbacks
- Legacy Devices (Android < 10, iPhone < XS): Live blur is disabled to preserve recording stability. Export-time blur is available but slower.
