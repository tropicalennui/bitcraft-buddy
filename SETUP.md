# Contributor's Setup Guide

How to get the app running on your own computer, so you can change it. It takes about 15 minutes, mostly downloads.

**Start with the guide for your computer,** then come back here for step 2:

- [Windows](docs/Windows.md)
- [Ubuntu](docs/Ubuntu.md)

> We haven't tested it on a Mac or other kinds of Linux. If something doesn't work, please [open an issue](https://github.com/tropicalennui/bitcraft-buddy/issues/new/choose).

## 1. What you need first

| | What for | Notes |
| --- | --- | --- |
| [GitHub account](https://github.com/signup) | Your own copy of the code | Free |
| [Git](https://git-scm.com/downloads) | Downloading the code and sending changes | On Windows, this includes **Git Bash**. Use that for every command here |
| [Podman](https://podman.io/docs/installation) 5 or newer, or **6.2 or newer on Windows** | Runs the app in a container | On Windows and Mac, also run `podman machine init` once, then `podman machine start` after each restart |
| A text editor | Changing the code | Any will do |

You don't need Node, because it's inside the container.

**Why a container?** The app is built with packages written by other people. Inside the container they can't read the rest of your computer, and can only reach the few sites on our list.

**No Podman?** Install [Node](https://nodejs.org) 24 or newer and follow [Without Podman](#without-podman) instead. It's quicker, but packages then run directly on your computer.

## 2. Get the code

You can't change this repo directly, so you work on your own copy of it, called a **fork**.

1. Press **Fork** at the top of [the project's page](https://github.com/tropicalennui/bitcraft-buddy), then **Create fork**.
2. Download your fork, using your own GitHub username:

   ```sh
   git clone https://github.com/YOUR-USERNAME/bitcraft-buddy.git
   cd bitcraft-buddy
   ```
3. Tell Git where the original is, so you can get its updates later:

   ```sh
   git remote add upstream https://github.com/tropicalennui/bitcraft-buddy.git
   git config core.hooksPath .githooks
   ```

   The last line stops you pushing to `main` by accident.

If you've been given access to this repo, skip the fork and clone it directly.

## 3. Run it

```sh
scripts/dev.sh setup
scripts/dev.sh start
```

Open <http://localhost:8420>. It says **Dev Environment** at the top.

`setup` is only needed once. After that:

| Command | When |
| --- | --- |
| `scripts/dev.sh start` | After a restart, and again after changing code. Then reload the page |
| `scripts/dev.sh run npm test` | To run the tests |
| `scripts/dev.sh run npm run check` | To find mistakes the tests can miss |
| `scripts/dev.sh status` | To see if it's running, and if the filter blocked anything |
| `scripts/dev.sh stop` | When you're finished |
| `scripts/dev.sh remove` | To delete the containers. Your code stays |

If port 8420 is taken, choose another one: `PORT=8430 scripts/dev.sh setup`

Now you're ready to [change something](CONTRIBUTING.md).

## Without Podman

With Node 24 or newer:

```sh
npm ci
npm run build
npm start
```

Open <http://localhost:8420>. After changing code, run `npm run build` again and reload the page. Where the other guides say `scripts/dev.sh run`, leave that part out.

## If something goes wrong

- **`cannot connect to Podman`:** on Windows and Mac, run `podman machine start`.
- **A download fails inside the container:** `scripts/dev.sh status` lists what the filter blocked. Only the sites named in `scripts/dev.sh` are allowed.
- **The page looks out of date:** run `scripts/dev.sh start` again, then reload.
- **`package-lock.json` changed:** run `scripts/dev.sh run npm ci`.
