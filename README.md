# condo-configure

Drag-and-drop furniture planner that works on your own floor plan, drawn to scale in inches.

- **Your floor plan**: upload a PNG or JPG, click both ends of a length you know and type it. The image stays in your browser. Walls, windows and counters are picked up from the drawing automatically. This works best on a clean, straight plan with dark walls.
- **Inventory tray**: every piece you've entered, with optional photo, size, status (in condo / moving in / considering) and an "estimated" flag. Add pieces by hand or start from a catalog of common sizes.
- **Plan**: drag cards onto the plan; pieces snap to a 3" grid and to walls/other furniture and stop at walls (hold Alt to move freely, through walls). Press R or use the handle to rotate. Red = overlapping another piece or leaving the plan; amber = front clearance blocked.
- **Stone layout**: photograph a slab, tap its four corners and type its size to straighten it to scale. Add pieces, place them on the veining by hand or let the app find free spots, with a saw gap and edge margin checked. Shows stone used and left over, and exports a client approval sheet (print or PDF), a cut list (CSV) and a DXF. A phone photo is for layout and approval; confirm sizes with a tape before cutting. **Mock cut** takes the placed pieces out of the slab photo, each keeping its own patch of stone, so they can be moved and rotated into a kitchen arrangement to judge veins and seams (mirror previews a book-matched slab). Glue back undoes it. **3D** (top right of the plan) is a turnable preview of the cut pieces with their real veining: a backsplash folds up, and a waterfall drops, along the counter edge it touches in the 2D arrangement. 2D stays the editor. Sink cutouts and flaw zones are not handled yet.
- **Layouts**: keep several named layouts of the same inventory. Undo/redo, tape measure, PNG export, JSON backup/restore.

## Saving

- Every change saves to this browser's localStorage; the app asks the browser to keep it from being evicted. The top-bar chip shows whether you've backed up since your last change.
- **Menu → Saving & sync** downloads/restores a JSON backup (photos included).
- **GitHub sync**: paste a fine-grained token with only *Account permissions → Gists: Read and write*. The app keeps everything in a private gist (`condo-configure.json`), pushes ~2 s after each change, re-reads on load/tab focus, and asks which copy to keep if two devices diverge. The token stays in that browser.

## Hosting

`.github/workflows/deploy.yml` publishes the [user guide](https://jacobk233811.github.io/condo-configure/) in `docs/` to GitHub Pages on every push to `main`. The app itself is no longer served there: Free and Pro run on AWS and are deployed from the `server/` scripts on the `free-and-pro` branch.

## Develop

```bash
npm install
npm run dev     # http://localhost:5173
npm run build   # static site in dist/
npm run lint
```

## License

Source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE). Noncommercial use is free, as that license defines it.

**Commercial licensing:** contractors, designers and other businesses need a paid license. To ask for one, [open a GitHub issue](https://github.com/JacobK233811/condo-configure/issues/new).

The license does not cover third-party packages (which keep their own licenses) or floor plans and photos that users add, or images in earlier versions of this repository.
