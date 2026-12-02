# Unfiltered

## Why I built this

I wanted a place to write down what I actually think, even when the words are messy. I also wanted to get better at written English without feeling like every entry needed to be polished.

Unfiltered is the journal I wanted to use. It runs on my computer, encrypts my entries, and keeps my original words exactly as I saved them. If I want writing feedback, I choose which thought to send to Gemini. Its suggestions sit beside my original.
Unfiltered is a local journal for saving original thoughts and optionally using Gemini as an English writing tutor. Once you save a thought permanently, you can read it, copy it, and append reflections.

<!-- Place this image directly below the existing # Unfiltered heading. -->

![Unfiltered wordmark and u. monogram on a charcoal and slate-blue background](docs/images/unfiltered-cover.png)

<!-- If you already have a Why I built this section, keep your version. -->

## Why I built this

I wanted a place to write down what I actually think, even when the words are messy. I also wanted to improve my written English while choosing when to ask for feedback.

Unfiltered runs on my computer and encrypts my journal. Once I save an original, I can read it, copy it, and add reflections. When I choose to send a thought to Gemini, the writing feedback sits alongside the original.

<!-- Put this section before the existing Windows installation instructions. -->

## A look inside

### Writing a thought

Write with an optional title and let the vault save your draft as you type.

![New thought editor showing a short sample, word count, draft status, and permanent-save button](docs/images/journal-editor.png)

### Reviewing a thought

The original, refined text, and grammar explanations each have their own place. The screenshot uses a fictional entry and sample feedback.

![A sample journal entry with its original text, refined version, and explained grammar corrections](docs/images/writing-feedback.png)


## Install on Windows

1. Install [Node.js LTS](https://nodejs.org/en/download) if needed. Unfiltered supports Node.js 26.14.0 and newer 26.x releases, as well as Node.js 24.14.0 and newer 24.x releases. The standard Windows installer includes npm. Reopen any Command Prompt windows after installing.
2. Right-click the Unfiltered ZIP and choose **Extract All**. Open the extracted **Unfiltered** folder.
3. Double-click **start.bat**. On the first launch, it installs only the dependencies needed to run the included production build. This step needs internet access. Keep the window open.
4. When setup finishes, Unfiltered opens Brave if it finds a standard Windows installation. Otherwise it opens your default browser at [http://127.0.0.1:3000](http://127.0.0.1:3000). If it does not, open that address manually.
5. Create a master password of at least 12 characters. Store the recovery key offline, then confirm that you saved it. Losing both credentials makes the vault inaccessible.

On later days, run **start.bat** and unlock with your master password. Use **Lock** before leaving the computer. Press **Ctrl+C** in the server window to stop the app. It locks after 15 minutes of inactivity and whenever the server restarts.

If a script says the port is busy, close the earlier Unfiltered server window or use the browser tab it already opened. You can also run **setup.bat** directly to install the server. If the production build is missing, setup installs the development tools and builds from source. If setup fails, read the error in the same window. If Node.js is installed but Windows cannot find it, sign out and back in or open the extracted folder in the Node.js command prompt and run `start.bat` there. For a Windows smoke test, complete steps 1–5, save a synthetic thought, close the server, reopen it, and check that the thought is still present after unlocking.

## Upgrade an existing installation

Stop the old server with **Ctrl+C**. Extract the new ZIP into a separate folder and launch its **start.bat**. The app reopens your existing vault, settings and backups in the same data folder. The default is `%LOCALAPPDATA%\Unfiltered`. If you set a custom `UNFILTERED_DATA_DIR`, use the same setting when you launch the new version. The Windows setup creates an **Unfiltered** desktop shortcut with the app icon. Keep the extracted folder in place so the shortcut can open it.

### Start writing after trying sample entries

If the existing vault contains only sample entries, stop the server and run **start-fresh.bat** once. Confirm the prompt. The personal Archive starts empty, with the existing master password, recovery key and Gemini settings. Open [http://127.0.0.1:3030](http://127.0.0.1:3030) and look for **Personal vault**. An old browser tab or launcher at port 3000 can still show the previous archive. The old vault and backups stay in the original data folder. This works by opening a new personal vault in the `personal` subfolder, so the old entries remain recoverable and protected.

Afterward, launch normally from the new folder with **start.bat** or the new desktop shortcut. By default, the new launcher uses port 3030 whenever the personal vault exists. To update a pinned taskbar shortcut, unpin the old one and pin the new desktop shortcut. Keep the new extracted app folder in place.

## Write your first thought

Open **New thought**, enter your writing, and wait for **Draft saved**. The title is optional. Select **Save permanently**, review the confirmation, and select **Save original**. If you leave the title blank, the entry uses the save date. A later Gemini review can supply its display title. If you enter your own title before saving, Gemini skips title generation.

Search the archive by title or original text. Open a thought to copy its original writing or append a reflection. Journal text, search, reflections, and backups work offline after setup. If you have the editor open in two tabs and see a draft conflict, copy unsaved text before reloading so you can reconcile it with the saved draft.

## Optional free Gemini assistance

1. Open [Google AI Studio API keys](https://aistudio.google.com/api-keys). Use the copy icon beside a key for a **Free Tier** project with billing disabled. This copies the full key, including the `AQ.` prefix on newer keys.
2. In Unfiltered, open **Settings**, paste the key under **Gemini writing assistance**, and select **Save Gemini settings**.
3. Leave the model as `gemini-3.1-flash-lite` unless you have verified the replacement model is available for your free project. [Google’s pricing page](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.1-flash-lite) lists a free standard tier for the default model. Access and limits depend on your account and region.
4. Open a saved thought, select **Review with Gemini**, and choose **Send to Gemini** only if you are comfortable sharing its original text. Google may use unpaid API submissions to improve its products. Keep sensitive personal writing offline. [Google’s Gemini API terms](https://ai.google.dev/gemini-api/terms)

Unfiltered requests refined writing and grammar corrections with explanations. It requests a title only when the original has no manual title. It reuses the saved result when available. It never changes the original. If an attempt fails, you can retry manually. A request interrupted after Google received it can consume quota even if Unfiltered never receives the result. Reviews support up to 18,000 characters per thought. The journal editor supports 100,000.

## Data and backups

| Item | Default Windows location |
| --- | --- |
| Main database | `%LOCALAPPDATA%\Unfiltered\journal.sqlite` |
| Latest automatic backup | `%LOCALAPPDATA%\Unfiltered\backups\latest.unfiltered` |
| Personal vault, if started | `%LOCALAPPDATA%\Unfiltered\personal\journal.sqlite` |
| Personal automatic backup | `%LOCALAPPDATA%\Unfiltered\personal\backups\latest.unfiltered` |
| Restored vaults | `%LOCALAPPDATA%\Unfiltered\restores\` |

Type `%LOCALAPPDATA%\Unfiltered` into File Explorer’s address bar to open the data folder. Clearing browser data or replacing the extracted app files leaves this folder intact. SQLite may create `journal.sqlite-wal` and `journal.sqlite-shm` while the app is open.

Unfiltered refreshes the latest encrypted backup after a permanent write, reflection, successful review, or credential/settings change. An explicit export includes the latest saved draft. For a second copy, choose **Settings → Export encrypted backup**, then copy the downloaded `.unfiltered` file to another drive. Keep the backup and its credentials separately. Keep dated exports if you need older snapshots. A backup contains the credential wrappers and saved settings from its export date, including any configured Gemini key in encrypted form. Old backup files still accept their original password or recovery key.

To inspect a backup, unlock a vault. On a fresh installation you can create a new main vault first. In **Settings → Restore as separate vault**, choose the `.unfiltered` file and enter the password or recovery key that belonged to it. A restored vault has its own folder and keeps the snapshot’s credentials. It does not merge history. Restore accepts files up to 128 MiB.

After a successful restore, copy the launch command shown in Settings. Close the running server, open the extracted Unfiltered folder in File Explorer, type `cmd` in the address bar, and press Enter. Paste and run the copied command. Unlock the copy with the backup’s password, or use **Use recovery key** at the login screen to reset that copy’s password. Run **start.bat** without arguments to return to the main vault.

## Security and limits

Unfiltered encrypts journal content and Gemini settings using AES-256-GCM and a random data key. The master password protects a wrapped copy of that key using Node’s built-in scrypt (N=131072, r=8, p=1), chosen to avoid native add-on builds on Windows. The randomly generated recovery key protects an independent wrapped copy. Backups are authenticated encrypted snapshots read inside a consistent SQLite transaction. The restore code verifies the snapshot, decrypts each record for validation, and reconstructs the database in a new folder.

Disk files expose some operational metadata, including the number of rows, record sizes, and entry/reflection timestamps. Journal text is visible to the browser while unlocked, and copied text can persist in the system clipboard. Malware, privileged local access, direct file changes, or drive failure can defeat local protections. Keep independent backups. Keep this HTTP service on loopback. Failed-login throttling resets on server restart.

## Development

For source changes, use `npm ci --include=dev`, then `npm test` and `npm run build`. The standard Windows install uses the prebuilt frontend and skips development dependencies. Use `npm start` to serve the production build or `npm run dev` for Vite middleware on the same loopback server. No environment file is required. For isolated work, set `UNFILTERED_DATA_DIR` to a separate folder and optionally `UNFILTERED_PORT` to an unused port. Do not point development at your real vault.

The [implementation and testing report](TESTING.md) records observed coverage and remaining limitations. Geist is bundled with its license in `src/fonts`.
