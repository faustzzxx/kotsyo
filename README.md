# Courtside NBA — GitHub Pages

This is the static, no-account version of Courtside NBA. The public website uses HTML, CSS, and browser JavaScript; there is no PHP, database, login, or sign-in page. A GitHub Actions workflow fetches ESPN's public NBA feed and packages same-origin JSON snapshots with the site, so the browser does not need an API proxy.

## Publish with GitHub Pages

1. Copy the contents of this folder into the root of a GitHub repository (including the hidden `.github` folder; make sure `index.html` stays at the repository root).
2. In GitHub, open **Settings → Pages**.
3. Under **Build and deployment**, select **GitHub Actions** as the source.
4. Push the files to the repository's default branch. The **Publish Courtside NBA** workflow fetches the data and deploys the site. You can also start it from the repository's **Actions** tab.
5. Open the Pages URL GitHub provides.

The workflow refreshes its data snapshots every six hours and deploys a new static site. Relative asset paths and hash-based navigation make it work both at a custom domain and under a project URL such as `https://username.github.io/repository/`.

For free GitHub Pages hosting, use a public repository. Opening the files locally shows the site shell, but NBA data snapshots are created by the GitHub Actions workflow.

## Data notes

NBA scores, teams, rosters, standings, and injury data are sourced from ESPN's public NBA feed. The feed can be delayed, incomplete, rate-limited, or unavailable; live data is not guaranteed. Because this is a static public website, it has no private admin editor or user database. GitHub Actions must be enabled for scheduled data refreshes.
