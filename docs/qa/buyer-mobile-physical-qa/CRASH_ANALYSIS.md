# Crash Analysis

Status: Partial

No native crash observed during launch with Metro. Soft exceptions observed: ReactHost onWindowFocusChange before context ready; "Unable to load script" when Metro unreachable (resolved by starting Metro). No FATAL/AndroidRuntime crash in sampled logcat.