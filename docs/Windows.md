# Setting up on Windows

What's different on Windows 11. Do these steps first, then carry on from [step 2 of the setup guide](../SETUP.md#2-get-the-code).

## 1. Install WSL

Podman needs WSL, which runs Linux inside Windows. Open **PowerShell as administrator** and run:

```powershell
wsl --install --no-distribution
```

Then **restart your computer**. You don't need to install Ubuntu or any other Linux yourself, because Podman brings its own.

## 2. Install Podman 6.2 or newer

Open a normal PowerShell window and run:

```powershell
winget install --id Podman.CLI --exact
```

**Older versions don't work.** They can't limit how much memory a container uses on Windows, so setup stops with an error about `memory.max`. In winget, `RedHat.Podman` is the older version 5.

## 3. Create the Podman machine

This is the small Linux system that containers run in. Open a **new** window, so it can find Podman, and run:

```sh
podman machine init
podman machine start
```

`init` is only needed once. It's a large download, and takes a few minutes. Run `podman machine start` again after each restart.

## 4. Use Git Bash

[Git for Windows](https://git-scm.com/downloads) includes **Git Bash**. Use it for every other command in our guides, because the scripts don't run in PowerShell.

Now [get the code](../SETUP.md#2-get-the-code).

## If something goes wrong

- **`virtualisation is not enabled`:** restart first, if you haven't since installing WSL. If it still says so, turn on virtualization in your computer's BIOS settings.
- **An error about `memory.max`:** your Podman machine was made by a version older than 6.2. Updating Podman doesn't change a machine you already have, so it has to be made again. `podman machine rm` deletes it, **along with every container and volume in it**, so save anything you need first. Then repeat step 3.
- **`cannot connect to Podman`:** run `podman machine start`.
- **A path like `/workspace` turns into `C:/Program Files/Git/workspace`:** Git Bash changes paths in commands you type yourself. Run `export MSYS_NO_PATHCONV=1` first. `scripts/dev.sh` already does this.

Tested on Windows 11 with WSL 3.0.5 and Podman 6.2.1.
