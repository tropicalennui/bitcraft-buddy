# Setting up on Ubuntu

What's different on Ubuntu. Do this first, then carry on from [step 2 of the setup guide](../SETUP.md#2-get-the-code).

## Install Podman and Git

```sh
sudo apt install podman git
podman --version
```

You need Podman 5 or newer. There's no Podman machine to create, because containers run directly on Linux.

Run everything as your normal user, without `sudo`. This should say `true`:

```sh
podman info --format '{{.Host.Security.Rootless}}'
```

Now [get the code](../SETUP.md#2-get-the-code).

## If something goes wrong

- **`rootless netns: kill network process: permission denied` when stopping:** Ubuntu's AppArmor causes this. It was harmless when we checked: the containers start again normally, and the network filter still works.
- **Firefox can't use a temporary profile:** this only matters if you test the screens with an automated browser. Ubuntu's Firefox is a snap, so the profile has to be inside `~/snap/firefox/common/`.

Tested with Podman 5.7.0.
