---
tags: [manhunt, index]
---
# Manhunt

A real-world hide-and-seek game for phones. Seekers follow a live compass (or a street map) to each hider; hiders see what the host allows about the seekers. It's a web app, installable to the Home Screen, served from Fly.io at `https://manhunt.fly.dev` (before 2026-11-21, from a Raspberry Pi through a Cloudflare tunnel). See [[Deployment]].

Repository: `That-Coder-Guy/ManhuntApp` on GitHub. Work goes straight to `main`.

## Start here
- [[Session handoff]]: where things stand, and how to pick the work up
- [[Open questions]]: what still needs a real phone, a decision, or a fix
- [[Timeline]]: every version and what it changed

## The project
- [[Architecture]]: the pieces and how they talk
- [[Deployment]]: the Pi, the tunnel, Fly.io, updating
- [[iOS app]]: the native iPhone shell, sideloaded with xtool
- [[Android app]]: the native Android shell, built to an APK
- [[Testing]]: unit tests, browser tests, audits
- [[Simulator]]: up to four phones in one window, in a game that starts itself
- [[Conventions]]: how work is done here (commits, design, checks)
- [[Decisions]]: choices made, and why

## Features
- [[New design]]
- [[Game settings]]
- [[Coming back]]
- [[Random seekers]]
- [[Found mechanic]]
- [[Match replay]]
- [[Hider seeker info]]
- [[Jamming]]
- [[Hider position blur]]
- [[Hider map]]
- [[Chat]]
- [[Tracking map]]
- [[Steady hider positions]]
- [[Notifications]]
- [[Permissions]]
- [[Install offer]]
- [[App updates and version]]
- [[Shake to undo fix]]
