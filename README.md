# Sarcoidosis Fieldnotes

[Read the publication](https://stevemurr.github.io/sarcoidosis-fieldnotes/).

Fieldnotes links treatment studies to timestamped patient accounts from the [Sarc Fighter archive](https://stevemurr.github.io/sarc-fighter/). Posts cover individual medications, combinations, connections across accounts, and research hypotheses. The [methods](https://stevemurr.github.io/sarcoidosis-fieldnotes/methods/) describe selection, counting, interpretation, and image credits.

## Editing and publishing

Edit the articles in `content/`. Keep each article's slug stable for readers who have saved its URL. Each paragraph can carry its own study or episode links. The patient account records supply the expandable evidence lists on treatment pages.

The interactive [patient story explorer](https://stevemurr.github.io/sarcoidosis-fieldnotes/charts/patient-stories/) is generated from `content/patient-stories.json`. Preserve patient slugs, medication IDs and the order of existing diagnostic findings so shared links still open the same passage. Medication entries record the trial, response, harms and decision separately. Each observation cites an archive episode ID and a time in seconds.

Each record in `content/patient-connections.json` links two specific findings and cites the episode passages supporting the comparison. The builder checks the patient, finding, episode and related post, then adds the comparison to both charts. Keep comparison IDs stable for shared links.

Each record in `content/patient-patterns.json` groups at least three patients around one question. Give each member a chart step, a brief account and timestamped episode references. The same patient can join multiple groups. The build generates a searchable directory, a shareable page for each group, and links on the relevant charts and posts. Keep group IDs stable. The explorer fetches a group the first time a reader opens it.

Build with Python 3 and no third-party dependencies.

```sh
python3 scripts/build.py
python3 -m http.server 8000 --directory docs
```

Open `http://localhost:8000/` to preview. GitHub Pages serves the committed `docs/` directory on `main`. Rebuild and commit generated files when changing an article. The three standalone chart pages and chart images are checked in under `docs/charts/` and `docs/assets/`.

## Image and fonts

The lung micrograph by Nephron is used under CC BY-SA 3.0. The resized WebP and display crop use the same license. [Original photograph](https://commons.wikimedia.org/wiki/File:Sarcoidosis_-_lung_FNA_--_intermed_mag.jpg) · [License](https://creativecommons.org/licenses/by-sa/3.0/).

DM Sans and Instrument Serif are distributed under the SIL Open Font License. Their licenses are included in `docs/assets/`.
