# Scoring and Machine Learning

## Driver Score (Local)
Weights:
- Speed vs Limit: 30%
- Braking (≥0.3g): 20%
- Acceleration (≥0.3g): 10%
- Lateral G (≥0.4g): 10%
- Impact/Harsh: 10%
- Stop/Yield: 10%
- Fatigue/Night: 10%

## Vehicle Axis Learning
- Filter: EWMA on GPS delta-V vs IMU.
- Re-learn: Triggered if static gravity vector shifts > 12°.

## Pothole Detection
- Input: Vertical Z-axis peak (high-pass filtered).
- Threshold: Dynamic based on current speed (ignored < 15 km/h).
- False Positive: Correlated with steering input (lateral G) to filter out manholes/curves.
