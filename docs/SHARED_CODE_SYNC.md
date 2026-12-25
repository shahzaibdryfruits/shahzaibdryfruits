# Share a code change across all three shops

Zahid, Sufyan and Shahzaib/Basheer Gull remain independent Git repositories and Firebase projects. A local synchronization command can carry a new shared-code edit from **any one** of these repositories to the other two. It does not run automatically.

After editing code in one shop, run these commands **in that shop's repository**:

```sh
npm run sync:shops                 # Preview the changes and detect conflicts
npm run sync:shops -- --apply       # Copy the shared changes to the other shops
```

Then run `npm test` and `npm run build` in each affected repository. For a WhatsApp backend change, also run its relevant tests. Review, commit and push each repository on its own branch as usual. Synchronizing local code does not publish a release or change live shop data. Dependency changes require `npm install` / `npm ci` in the affected shops before testing.

## What is shared

- Application screens, services, utilities, translations (except each shop's `appName`), tests and source assets.
- WhatsApp backend code and tests, excluding connection configuration and private state.
- Root dependencies, package lockfiles and the sync command itself. Package names stay local.
- Shared fonts in `public/fonts/`.

## What stays separate

- `src/shop.config.js`: public Firebase defaults and default store information. Environment overrides still work. Store information already saved in Firebase Settings continues to take precedence.
- `src/styles/palette.css`, public shop icons, `index.html`, `vite.config.js` and build/deployment configuration: shop-specific branding and installation identity.
- Firebase rules, `.firebaserc`, environment files, accounts, customer records, sales, stock, WhatsApp credentials, private service keys and connection profiles. The command never connects to Firebase.
- Shop-specific import scripts, documentation and existing code differences.

If you intentionally change something excluded here, apply that change to the relevant shop separately. The command never copies an entire repository over another one.

## Existing differences and conflicts

Setup records each shop's current code, including its existing local edits, as a starting baseline. It **does not** make previously different features identical. Subsequent changes are merged against that baseline with Git's three-way text merge. Existing variants and unrelated edits in a destination are retained. Unrelated destination edits remain pending, so they can later be shared by running the command from that shop.

If the same lines were changed differently, a file was independently added/deleted, a repository is on the wrong branch, or a path is a symlink, the command stops before writing anything. It lists the conflicting files. Compare and resolve the code in the repositories, then preview again. There is no force-overwrite option.

Successful runs save the exact previous destination files and a manifest under the configured `stateDirectory/backups/`. Keep that directory: it also contains the baselines used to distinguish new edits from pre-existing differences. Do not delete or reinitialize it to dismiss a conflict. A second initialization refuses to reset it. A failed write is rolled back; the command reports the backup location if manual recovery is needed.

## Set up another computer

1. Clone all three repositories and switch to their intended branches.
2. Copy `shop-sync.example.json` to `shop-sync.local.json` in **each** repository. Set the three absolute local repository paths and the **same absolute `stateDirectory` path** in all copies. Each entry also checks the expected branch and origin URL.
3. Run `npm run sync:shops:init` once from any shop. This establishes a baseline for all three without copying existing differences.
4. Use the preview/apply commands above from whichever shop you edit.

`shop-sync.local.json` and `.shop-sync/` are ignored by Git. Local paths and code snapshots are not uploaded. To use a different config location, pass `--config /path/to/config.json` after `--`. Moving clones or changing the configured branches requires a deliberately new setup; an existing baseline cannot silently attach itself to different repositories.
