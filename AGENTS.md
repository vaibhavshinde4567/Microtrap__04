<!-- LOVABLE:BEGIN -->

> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

<!-- LOVABLE:END -->

- Keep the shared SimulationProvider in the root shell so readings and controls persist during page navigation.
- Load the 3D demo scene lazily on the client-only demo route and keep WebGL failure isolated from simulation controls.
- Use TanStack file routes for every navigation destination; never maintain a separate page switcher.
- Keep procedural device modules under components/three and drive them through shared mutable FX, stepped by Dynamics before render callbacks; this preserves the global simulation contract without per-frame React updates.
- The scene exposes data-scene-ready after drawing and a dev-only window.__device report for FPS, draw calls and live FX; use these for repeatable render and control checks.
