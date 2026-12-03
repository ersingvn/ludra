/** `ludra help`, and docs/reference/cli.md (generated from it). */
export const HELP = `ludra: the game engine built for AI agents

Usage
  ludra new <folder> [--template <name>]       Create a game project (templates: platformer, topdown, breakout,
                                               physics, 3d, shmup, puzzle, cards, racing)
  ludra check [folder] [--json]                Validate every scene; every problem comes with a fix
  ludra play [folder] [options]                Simulate the game headlessly; follows world.goto into the next scene
      --scene scenes/level-2.scene.json        Scene to play (default: the entry scene in ludra.json)
      --carry '{"items":{"oil":1}}'            Start with what the scene before left: score, deaths, lives, items, flags
      --inputs "right:1s, jump:0.4s"           Scripted input. Actions: left right up down jump action wait
      --duration 3s                            Run length (default: inputs + 1s)
      --watch player,enemy                     Entities in the timeline, with script state when it changes
                                               (default: the players; 3D adds the heading, yaw°)
      --events dead,win                        List only these events (types or custom names), all of them
      --every 0.25s                            Timeline sampling interval
      --ascii                                  Print the final frame as a text map
      --columns 120                            Width of the text map (default: 80)
      --screenshot 1s,2.5s,end                 Save real rendered frames as PNGs (needs Chrome, Edge or Chromium)
      --sheet 0.5s                             One PNG of the whole run: a frame every 0.5s and the last, each
                                               labelled with its time and the events since the one before
      --from 3s                                Start the --sheet here instead of at the beginning
      --camera map                             3D: draw the frames as a map, the whole level from above with
                                               each entity's id; or 0,20,12@0,0,0 from a point at a point,
                                               or 0,20,12@player from a point at an entity
      --debug                                  Draw colliders, sensors, joints and ids over the screenshots
      --out screenshots                        Folder for screenshots, relative to the project (default: screenshots)
      --json                                   Machine-readable output
  ludra diff <before> <after> [options]        What changed between two screenshots, or two folders of them by
                                               file name: share of pixels, regions and where, an image of each
      --out screenshots/diff                   Folder for the diff images (default: screenshots/diff)
      --threshold 24                           How much a colour channel must move to count (0-255)
      --json                                   Machine-readable output
  ludra test [folder] [--json]               Run tests/*.test.json (a test can pick its "scene")
  ludra solve [folder] [options]               Search the inputs for a way to win; exit 1 when none is found. Plays
                                               rhythm charts note by note; says so for games it can't play
                                               (pointer, flight, turn-based with ai) and what to do instead
      --scene scenes/level-2.scene.json        Scene to solve (default: the entry scene)
      --goal "player.x > 900"                  What counts as done, as a test assertion (default: won == true)
      --time 30s                               How long to search (default: 30s; 2m for minutes)
      --budget 2000000                         Most frames to simulate
      --allow-deaths                           Accept routes that cost a life
      --seed 1                                 Seed for the search's own choices
      --json                                   Machine-readable output
  ludra fuzz [folder] [options]                Play random sessions to find crashes, softlocks, death loops and where
                                               players die (keys, the pointer, a plane or a rhythm chart);
                                               exit 1 on crashes, softlocks, death loops or a level that can't be won
      --scene scenes/level-2.scene.json        Scene to play (default: the entry scene)
      --sessions 200                           How many sessions
      --seconds 60                             Longest session
      --time 60s                               How long to play in all (2m for minutes)
      --seed 1                                 Seed for the random inputs
      --no-softlocks                           Skip the softlock checks (faster)
      --json                                   Machine-readable output
  ludra review [folder] [--json] [--strict]    Find what makes a game feel unfinished: untested mechanics,
                                               frame-perfect jumps, crashes and softlocks found by random play,
                                               silent events, default HUD, flat looks (--strict: exit 1 on issues)
      --fast                                   Skip the random play and the frames (a few seconds per scene)
  ludra components [name] [--json]             Reference for every component and field
  ludra inspect <file> [--json]                What a .glb/.gltf model holds (size in metres, triangles, animations,
                                               bones), or an image's size or a WAV's duration
  ludra blocks [--json]                        Catalog of ready-made gameplay blocks
  ludra add <block> [folder] --at x,y          Add a block: entities, scripts, art and effects
      --id name                                Id prefix for its entities (default: the block name)
      --force                                  Replace files you changed that the block also ships
  ludra dev [folder] [--port 5173]             Play the game in the browser with live reload. Records each session
                                               in recordings/, and 1 2 3 4 N mark how a moment felt
      --no-record                              Don't record
      --studio                                 What Ludra Studio needs: /__ludra/project, /events, /run, and
                                               ?studio=1 pages that hot-reload in place (docs/studio.md)
  ludra studio [folder] [--port 5173]          Open the game in Ludra Studio, the desktop app: watch it live while an
                                               agent edits it, with entities, an inspector, diffs and check/test/review
                                               (needs @ludra/studio installed)
  ludra feedback [folder] [--json]             What players felt: marks, deaths and where they stopped, by scene
  ludra build [folder] [--out build] [--json]  The game as one HTML file, and a zip of it for itch.io
  ludra replay <recording|folder> [options]    Play a recording again and show each take; exit 1 when one no longer
                                               plays out the same. A folder means its newest recording
      --take 2                                 Only this take (numbered from 1)
      --mark 1                                 Draw the moments around this mark of the take, as a contact sheet
      --test                                   Turn takes into tests in tests/recordings.test.json
      --sheet, --screenshot, --debug, --out    As in ludra play, for one take
      --json                                   Machine-readable output

Folder defaults to the current directory.`;
