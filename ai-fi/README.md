# AI-FI

The site keeps edits in browser `localStorage` so ratings can be changed without a backend. Those local values are not part of the Git repository until they are exported and applied.

*Stories of Your Life and Others* by Ted Chiang has a slider for each of its eight stories in the local editor. Story scores start unrated and can be saved as a draft. Once at least three stories are rated, the book’s score is the average of the three highest scores, rounded to one decimal place. The top three are highlighted in the editor. Individual story scores are included in browser storage, JSON backups and **Save to repository**. On the published site, click the collection in any view to see its stories ranked by score, with the top three highlighted. **By date** includes finished books without a recorded finish date after the dated books, marked **Date unknown**.

On reload, saved repository scores fill gaps in older browser snapshots. Local scores take precedence, and explicitly cleared ratings stay cleared.

Story collections use one **Book finish date** for the whole book, shown above the story sliders in the local editor. Set or revise it there; it is saved with the story ratings, included in exports, and used to place the book in **By date**.

Click the **AI-FI / SCI-FI** logo or press **T** to toggle collections while keeping the current view. SCI-FI includes every AI-FI book plus the wider science-fiction shelf: **The Ender Quintet**, **The Shadow Quintet**, **Red Rising**, **Mars Trilogy**, **The Hainish Cycle** and the standalones **A Scanner Darkly**, **Flowers for Algernon**, **Dark Matter**, **The Time Machine**, **The War of the Worlds** and **The War in the Air**. **Revelation Space**, **Imperial Radch Trilogy**, **Hyperion Cantos** and **The Culture Series** appear in both collections. In **By series**, click an unread book to add a finish date and rating. The selected collection stays in the URL across reloads; ratings and exports always cover both collections.

The six new series add 38 unread books in book publication order. Revelation Space includes its eight novels and two story collections, with *The Prefect* also known as *Aurora Rising*. Hainish includes the seven novels and *Four Ways to Forgiveness*; the Culture includes its nine novels and *The State of the Art*. Imperial Radch and Mars contain their three trilogy volumes, and Hyperion contains all four novels.

Red Rising adds the six published novels from *Red Rising* through *Light Bringer*. The Shadow Quintet adds *Ender’s Shadow*, *Shadow of the Hegemon*, *Shadow Puppets*, *Shadow of the Giant* and *Shadows in Flight*. All eleven start unread and follow publication order.

## Save and commit ratings

1. Start the local development server from this `ai-fi` directory:

   ```sh
   node scripts/dev-server.mjs
   ```

2. Open <http://localhost:8765>, make rating changes, then choose **About → Save to repository**. The button applies the browser's ratings and finish dates directly to `app.js`.

Browser storage belongs to the exact host and port. If the existing ratings were entered at, for example, `http://localhost:8000`, stop the old server and run `node scripts/dev-server.mjs 8000`, then open that same URL.

3. Review the changes:

   ```sh
   git diff -- app.js
   ```

4. Commit and push normally.

Removing a book's rating also clears its finish date and marks it unread. The importer replaces `DEFAULT_RATINGS` with the exported ranking and updates every book's canonical `readDate`, so both parts of that removal are committed.

If the site is running through a different static server, the button downloads a JSON file instead. Apply it manually with:

```sh
node scripts/import-reading-data.mjs ~/Downloads/ai-fi-reading-data-YYYY-MM-DD.json
```
