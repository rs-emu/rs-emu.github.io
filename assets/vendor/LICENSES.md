# Third-party components

| Component | Files | Version / source | Licence |
|---|---|---|---|
| Three.js / OrbitControls | `assets/vendor/three/` | r187, local Studio distribution; OrbitControls import uses a relative module path | MIT, `assets/vendor/three/LICENSE` |
| D3 | `assets/vendor/d3/d3.min.js` | d3 7.9.0 (npm registry tarball) | ISC, `assets/vendor/d3/LICENSE` |
| Inter | `assets/fonts/InterVariable.woff2` | Inter 4.1, same file as the RS-Emu Studio ships (github.com/rsms/inter) | SIL OFL 1.1, `assets/fonts/LICENSE-Inter-OFL.txt` |
| JetBrains Mono | `assets/fonts/JetBrainsMono-Regular.woff2` | JetBrains Mono 2.304, same file as the RS-Emu Studio ships (github.com/JetBrains/JetBrainsMono) | SIL OFL 1.1, `assets/fonts/LICENSE-JetBrainsMono-OFL.txt` |
| Source Serif 4 | `assets/fonts/SourceSerif4Variable-Roman.ttf.woff2` | unmodified release file, github.com/adobe-fonts/source-serif (`release` branch, `WOFF2/VAR/`) | SIL OFL 1.1 with Reserved Font Name "Source", `assets/fonts/LICENSE-SourceSerif4-OFL.md` |
| OpenMANIPULATOR-X | `assets/playground/models/omx.json`, `assets/playground/models/meshes/omx-*.bin` | ROBOTIS OpenMANIPULATOR 5.1.4 official model and meshes; converted to indexed triangles in meters | Apache 2.0, `assets/playground/models/LICENSE-Apache-2.0.txt`; attribution and conversion notice in `assets/playground/models/NOTICE.txt` |
| TurtleBot3 Burger | `assets/playground/models/nav2.json`, `assets/playground/models/meshes/tb3-*.bin` | ROBOTIS MuJoCo Menagerie `robotis_tb3` official meshes, with the recorded world's SDF visual transforms; converted to indexed triangles in meters | Apache 2.0, `assets/playground/models/LICENSE-Apache-2.0.txt`; attribution and conversion notice in `assets/playground/models/NOTICE.txt` |

## Design references

Layout patterns (hairline-ruled section labels, mono figure captions, divided metric strip, framed demo panels,
provenance footer) were adapted from the public sources of open-source project sites; no code was copied:
ghostty.org (ghostty-org/website, MIT), htmx.org (bigskysoftware/htmx `www/`, 0BSD), servo.org (servo/servo.org, MPL-2.0),
lf-lang.org (lf-lang/website-lingua-franca, BSD-3-Clause / CC-BY-4.0), bevy.org (bevyengine/bevy-website, MIT),
tauri.app (tauri-apps/tauri-docs, MIT). The colour tokens and type follow the RS-Emu Studio.
